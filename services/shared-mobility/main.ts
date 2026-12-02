import {randomUUID} from 'node:crypto';
import {z} from 'zod';
import {id,points} from '../../packages/contracts/index.js';
import {assertOwner,call,endpoint,ensure,makeService,reject,role} from '../../packages/platform/http.js';
import {iso,Store,type StoreView} from '../../packages/platform/store.js';
import {runBus} from '../../packages/platform/broker.js';
import {registrationEndpoints} from './registration.js';

const db=new Store('shared-mobility');
const citizen=['citizen'] as const;
const provider=['provider'] as const;
type Vehicle={id:string;name:string;mode:'scooter'|'bicycle';org:string;station:string;battery:number|null;state:string;reservation?:string;damage?:boolean;deviceId?:string;registeredAt?:string;verifiedAt?:string};
type Reservation={id:string;vehicleId:string;tripId:string;owner:string;state:string;expiresAt:string;createdAt:string;leg?:string;price?:number;destination?:string;
  command?:string;commandAt?:string;action?:'LOCK'|'UNLOCK';startedAt?:string;endedAt?:string;fault?:boolean};
type DeviceResult={ref:string;device:string;result:string;locked:boolean};
const fleet:Vehicle[]=[
  {id:'SC-314',name:'Scooter 314',mode:'scooter',org:'velo-ciudad',station:'plaza',battery:92,state:'AVAILABLE'},
  {id:'SC-327',name:'Scooter 327',mode:'scooter',org:'velo-ciudad',station:'plaza',battery:68,state:'AVAILABLE'},
  {id:'SC-341',name:'Scooter 341',mode:'scooter',org:'velo-ciudad',station:'plaza',battery:84,state:'AVAILABLE'},
  {id:'BC-208',name:'Bicicleta 208',mode:'bicycle',org:'bici-sierra',station:'central',battery:100,state:'AVAILABLE'},
];
const vehicle=(tx:StoreView,id:string)=>tx.get<Vehicle>('vehicles',id).then(v=>ensure(v,'Vehículo no disponible.'));
const reservation=(tx:StoreView,id:string)=>tx.get<Reservation>('reservations',id).then(r=>ensure(r,'Reserva no disponible.'));
const position=(v:Vehicle)=>points.find(p=>p.id===v.station);
const publicVehicle=(v:Vehicle)=>({id:v.id,name:v.name,mode:v.mode,station:v.station,battery:v.battery,state:v.state,
  organization:v.org,stationName:position(v)?.name,lat:position(v)?.lat,lon:position(v)?.lon});
const listing=async()=> (await db.list<Vehicle>('vehicles')).filter(v=>v.state!=='PENDING_VERIFICATION').map(publicVehicle);
async function cleanup(tx:StoreView,v:Vehicle,r:Reservation,reason:string) {
  const next={...r,state:reason,endedAt:iso()};
  const current={...v,state:v.damage?'MAINTENANCE':'AVAILABLE',reservation:undefined};
  await tx.put('vehicles',v.id,current);
  await tx.put('reservations',r.id,next);
  await tx.emit('ReservationExpired',v.id,{entityId:v.id,tripId:r.tripId,permit:r.id,recipient:r.owner,result:reason});
  return next;
}
async function deviceAction(v:Vehicle,r:Reservation,scenario:'normal'|'timeout'|'reject',check=false) {
  let result:DeviceResult|undefined;
  try {
    result=await call<DeviceResult>('emulator','/device',{ref:r.command,device:v.id,command:check?'STATUS':r.action,scenario});
  } catch { /* Reconciliation checks the physical state after a timeout. */ }
  return db.transaction(async tx=>{
    await tx.lock('vehicle:'+v.id);
    const latest=await reservation(tx,r.id);
    const item=await vehicle(tx,v.id);
    if(!['UNLOCK_PENDING','LOCK_PENDING','UNKNOWN'].includes(latest.state)||latest.command!==r.command) return latest;
    if(!result||result.ref!==r.command||result.device!==v.id) {
      const next={...latest,state:'UNKNOWN'};
      await tx.put('reservations',r.id,next);
      await tx.put('vehicles',item.id,{...item,state:'UNKNOWN'});
      return next;
    }
    const action=latest.action;
    if(action==='UNLOCK'&&!result.locked) {
      const next={...latest,state:'IN_USE',startedAt:latest.startedAt??iso()};
      await tx.put('reservations',r.id,next);
      await tx.put('vehicles',item.id,{...item,state:'IN_USE'});
      await tx.emit('SharedVehicleUnlocked',v.id,{tripId:r.tripId,entityId:v.id,permit:r.id,leg:r.leg,recipient:r.owner,mode:v.mode});
      return next;
    }
    if(action==='LOCK'&&result.locked) {
      const next={...latest,state:'RETURNED',endedAt:iso()};
      await tx.put('reservations',r.id,next);
      const available={...item,state:item.damage?'MAINTENANCE':'AVAILABLE',station:r.destination??item.station,reservation:undefined};
      await tx.put('vehicles',v.id,available);
      await tx.emit('SharedVehicleReturned',v.id,{tripId:r.tripId,entityId:v.id,permit:r.id,leg:r.leg,recipient:r.owner,mode:v.mode,price:r.price,
        durationSeconds:Math.max(0,Math.round((Date.parse(next.endedAt)-Date.parse(latest.startedAt??latest.createdAt))/1000))});
      return next;
    }
    if(action==='UNLOCK'&&Date.parse(r.expiresAt)<Date.now()) return cleanup(tx,item,latest,'EXPIRED');
    const state=action==='LOCK'?'IN_USE':'RESERVED';
    const next={...latest,state,fault:true};
    await tx.put('reservations',r.id,next);
    await tx.put('vehicles',v.id,{...item,state});
    return next;
  });
}
await db.init();
for(const v of fleet) await db.seed('vehicles',v.id,v);
await runBus('shared-mobility',db);
let busy=false;
setInterval(async()=>{
  if(busy) return;
  busy=true;
  try {
    for(const v of (await db.list<Vehicle>('vehicles')).filter(v=>v.reservation)) {
      const r=await reservation(db,v.reservation!);
      if((r.state==='RESERVED'&&Date.parse(r.expiresAt)<=Date.now())||(r.state==='RESERVE_PENDING'&&Date.now()-Date.parse(r.createdAt)>30000)) {
        await db.transaction(async tx=>{
          await tx.lock('vehicle:'+v.id);
          const latest=await reservation(tx,r.id);
          const vehicleLatest=await vehicle(tx,v.id);
          if(vehicleLatest.reservation===r.id&&latest.state===r.state) await cleanup(tx,vehicleLatest,latest,'EXPIRED');
        });
      }
      if(r.command&&['UNKNOWN','LOCK_PENDING','UNLOCK_PENDING'].includes(r.state)&&Date.now()-Date.parse(r.commandAt??r.createdAt)>10000) {
        await deviceAction(v,r,'normal',true);
      }
    }
  } catch(error) {console.error('reservation expiry',error instanceof Error?error.name:'Error');}
  finally {busy=false;}
},2000).unref();

await makeService('shared-mobility',[
  endpoint('GET','/availability','internal',undefined,async()=>({vehicles:await listing()})),
  endpoint('GET','/fleet',citizen,undefined,async(_,ctx)=>({
    vehicles:await listing(),
    reservations:(await db.list<Reservation>('reservations')).filter(r=>r.owner===role(ctx).id).map(({owner,...r})=>r),
  })),
  endpoint('GET','/provider-fleet',provider,undefined,async(_,ctx)=>{
    const vehicles=(await db.list<Vehicle>('vehicles')).filter(v=>v.org===role(ctx).org);
    const incidents=(await db.list<{vehicleId:string}>('damage')).filter(r=>vehicles.some(v=>v.id===r.vehicleId));
    const usage=(await db.list<Reservation>('reservations')).filter(r=>vehicles.some(v=>v.id===r.vehicleId)).map(({owner,tripId,...entry})=>entry);
    return {vehicles,incidents,usage};
  }),
  endpoint('POST','/reserve',citizen,z.strictObject({vehicleId:id,tripId:id}),async(data,ctx)=>{
    const initial=await db.transaction(async tx=>{
      const operation=role(ctx).id+':'+ctx.key;
      await tx.lock('vehicle:'+data.vehicleId);
      await tx.lock('reservation-operation:'+operation);
      const prior=await tx.get<{id:string}>('reservation-operations',operation);
      if(prior) return reservation(tx,prior.id);
      const v=await vehicle(tx,data.vehicleId);
      if(v.state!=='AVAILABLE'||v.damage||v.battery===null||v.battery<15) reject(409,'VEHICLE_UNAVAILABLE','Ese vehículo ya no está disponible. Elige otro.');
      const item:Reservation={id:randomUUID(),...data,owner:role(ctx).id,state:'RESERVE_PENDING',createdAt:iso(),expiresAt:new Date(Date.now()+8*60000).toISOString()};
      await tx.put('reservation-operations',operation,{id:item.id});
      await tx.put('reservations',item.id,item);
      await tx.put('vehicles',v.id,{...v,state:'RESERVE_PENDING',reservation:item.id});
      return item;
    });
    if(initial.state!=='RESERVE_PENDING') return initial;
    const v=await vehicle(db,initial.vehicleId);
    let permit:{leg:string;destination:string;price:number};
    try {
      permit=await call('routing','/shared-permit',{tripId:initial.tripId,owner:initial.owner,permit:initial.id,mode:v.mode,station:v.station});
    } catch(error) {
      if(error&&typeof error==='object'&&'status' in error&&error.status!==503) await db.transaction(async tx=>{
        await tx.lock('vehicle:'+v.id);
        const row=await reservation(tx,initial.id);
        const latest=await vehicle(tx,v.id);
        if(row.state==='RESERVE_PENDING'&&latest.reservation===row.id) await cleanup(tx,latest,row,'CANCELLED');
      });
      throw error;
    }
    return db.transaction(async tx=>{
      await tx.lock('vehicle:'+v.id);
      const row=await reservation(tx,initial.id);
      if(row.state!=='RESERVE_PENDING') return row;
      const confirmed={...row,...permit,state:'RESERVED'};
      await tx.put('reservations',row.id,confirmed);
      await tx.put('vehicles',v.id,{...v,state:'RESERVED'});
      await tx.emit('SharedVehicleReserved',v.id,{entityId:v.id,tripId:row.tripId,permit:row.id,recipient:row.owner,until:row.expiresAt});
      return confirmed;
    });
  }),
  endpoint('POST','/cancel',citizen,z.strictObject({reservationId:id}),async(data,ctx)=>db.transaction(async tx=>{
    const first=await reservation(tx,data.reservationId);
    await tx.lock('vehicle:'+first.vehicleId);
    const latest=await reservation(tx,data.reservationId);
    assertOwner(latest.owner===role(ctx).id);
    if(['CANCELLED','EXPIRED'].includes(latest.state)) return latest;
    if(!['RESERVED','RESERVE_PENDING'].includes(latest.state)) reject(409,'UNSAFE_STATE','La cancelación requiere una reserva que aún no esté en uso.');
    return cleanup(tx,await vehicle(tx,latest.vehicleId),latest,'CANCELLED');
  })),
  endpoint('POST','/use',citizen,z.strictObject({reservationId:id,action:z.enum(['LOCK','UNLOCK','CHECK']),station:id.optional()}),async(data,ctx)=>{
    const first=await reservation(db,data.reservationId);
    assertOwner(first.owner===role(ctx).id);
    const compound=await db.transaction(async tx=>{
      await tx.lock('vehicle:'+first.vehicleId);
      const r=await reservation(tx,first.id);
      const v=await vehicle(tx,first.vehicleId);
      if(data.action==='CHECK'||['RETURNED','UNKNOWN','LOCK_PENDING','UNLOCK_PENDING'].includes(r.state)) return {v,r,send:false};
      const unlock=data.action==='UNLOCK';
      if(unlock&&r.state==='IN_USE') return {v,r,send:false};
      if(unlock&&(r.state!=='RESERVED'||Date.now()>=Date.parse(r.expiresAt)||v.damage)) reject(409,'RESERVATION_EXPIRED','La reserva no permite desbloquear ese dispositivo.');
      if(!unlock&&r.state!=='IN_USE') reject(409,'DEVICE_STATE','El dispositivo no está en uso.');
      if(!unlock&&data.station!==r.destination) reject(422,'RETURN_STATION','Selecciona la estación de devolución indicada en tu reserva.');
      const op=await tx.get<{id:string}>('command-keys',r.id+':'+ctx.key);
      if(op) return {v,r,send:false};
      const next:Reservation={...r,command:randomUUID(),commandAt:iso(),action:unlock?'UNLOCK':'LOCK',state:unlock?'UNLOCK_PENDING':'LOCK_PENDING',fault:false};
      await tx.put('reservations',r.id,next);
      await tx.put('vehicles',v.id,{...v,state:next.state});
      await tx.put('command-keys',r.id+':'+ctx.key,{id:next.command!});
      return {v,r:next,send:true};
    });
    const {v,r,send}=compound;
    if(send) {
      const lab=await db.get<{scenario:'normal'|'timeout'|'reject'}>('lab-device',v.id);
      return deviceAction(v,r,lab?.scenario??'normal');
    }
    if(['UNKNOWN','LOCK_PENDING','UNLOCK_PENDING'].includes(r.state)&&data.action==='CHECK') return deviceAction(v,r,'normal',true);
    return r;
  }),
  endpoint('POST','/lab-device','internal',z.strictObject({vehicleId:id,scenario:z.enum(['normal','timeout','reject'])}),async data=>{
    await db.put('lab-device',data.vehicleId,{scenario:data.scenario});
  }),
  endpoint('POST','/damage',['provider','citizen'],z.strictObject({vehicleId:id,type:z.enum(['brake','wheel','battery','body','other']),detail:z.string().trim().min(8).max(300),unsafe:z.boolean(),evidence:z.string().max(88000).regex(/^data:image\/(png|jpeg);base64,[A-Za-z0-9+/=]+$/).optional()}),async(data,ctx)=>db.transaction(async tx=>{
    await tx.lock('vehicle:'+data.vehicleId);
    const v=await vehicle(tx,data.vehicleId);
    const a=role(ctx);
    if(a.role==='provider') assertOwner(v.org===a.org);
    else assertOwner((await tx.list<Reservation>('reservations')).some(row=>row.owner===a.id&&row.vehicleId===v.id&&['IN_USE','RETURNED','UNKNOWN'].includes(row.state)));
    if(data.evidence) {
      const image=Buffer.from(data.evidence.split(',')[1],'base64');
      const png=image.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10]));
      const jpeg=image[0]===255&&image[1]===216&&image[2]===255;
      if(image.length>65536||!(data.evidence.startsWith('data:image/png;')?png:jpeg)) reject(422,'INVALID_EVIDENCE','La evidencia debe ser una imagen PNG o JPEG de hasta 64 KB.');
    }
    const issueId=a.id+':'+ctx.key;
    const prior=await tx.get('damage',issueId);
    if(prior) return prior;
    const issue={...data,id:issueId,at:iso(),actor:a.role,open:true};
    await tx.put('damage',issueId,issue);
    const affected=v.reservation&&data.unsafe&&['IN_USE','LOCK_PENDING','UNKNOWN'].includes(v.state)?await reservation(tx,v.reservation):null;
    if(data.unsafe) {
      if(v.reservation&&['RESERVED','RESERVE_PENDING'].includes(v.state)) await cleanup(tx,{...v,damage:true},await reservation(tx,v.reservation),'CANCELLED_DAMAGE');
      else await tx.put('vehicles',v.id,{...v,damage:true,state:v.state==='AVAILABLE'?'MAINTENANCE':v.state});
    }
    await tx.emit('SharedVehicleDamageReported',v.id,{entityId:v.id,type:data.type,unsafe:data.unsafe,result:'REPORTED',recipient:affected?.owner??null,tripId:affected?.tripId??null});
    return issue;
  })),
  endpoint('POST','/maintenance',provider,z.strictObject({vehicleId:id,action:z.enum(['repair','retire','recover']),reason:z.string().trim().min(8).max(250)}),async(data,ctx)=>db.transaction(async tx=>{
    await tx.lock('vehicle:'+data.vehicleId);
    const v=await vehicle(tx,data.vehicleId);
    assertOwner(v.org===role(ctx).org);
    if(v.reservation) reject(409,'VEHICLE_IN_USE','El vehículo tiene una operación en curso.');
    const target=data.action==='recover'&&v.state==='OUT_OF_SERVICE'?'MAINTENANCE':
      data.action==='repair'&&v.state==='MAINTENANCE'?'AVAILABLE':data.action==='retire'&&v.state==='MAINTENANCE'?'OUT_OF_SERVICE':null;
    if(!target) reject(409,'VEHICLE_STATE','La transición de mantenimiento no está disponible.');
    if(target==='AVAILABLE') {
      const hardware=await call<DeviceResult>('emulator','/device',{ref:randomUUID(),device:v.id,command:'STATUS'});
      if(!hardware.locked||hardware.result!=='CONFIRMED') reject(409,'DEVICE_STATE','Confirma el bloqueo del dispositivo antes de habilitarlo.');
    }
    const next={...v,state:target,damage:target!=='AVAILABLE'};
    if(target==='AVAILABLE') {
      const damage=await tx.sql.query<{id:string;value:Record<string,unknown>}>("SELECT id,value FROM records WHERE collection='damage' AND value->>'vehicleId'=$1 AND value->>'open'='true'",[v.id]);
      for(const issue of damage) await tx.put('damage',issue.id,{...issue.value,open:false,resolvedAt:iso(),resolvedBy:role(ctx).id});
    }
    await tx.put('vehicles',v.id,next);
    await tx.emit('SharedVehicleStatusChanged',v.id,{entityId:v.id,before:v.state,after:target,reason:data.reason,actorId:role(ctx).id});
    return next;
  })),
  ...registrationEndpoints(db),
]);
