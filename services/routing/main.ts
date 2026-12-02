import {randomUUID,randomBytes,createHash} from 'node:crypto';
import {z} from 'zod';
import {endpoint,makeService,assertOwner,call,ensure,reject,role,type Context} from '../../packages/platform/http.js';
import {legPrice,id,instant,location,modes,labVehicles,points,type Fare,type RouteOption,type Leg,type Mode} from '../../packages/contracts/index.js';
import {Store,iso,type StoreView} from '../../packages/platform/store.js';
import {runBus} from '../../packages/platform/broker.js';
import {network,paths,quote,seedGraph} from './graph.js';

const db=new Store('routing');
const citizen=['citizen'] as const;
const driver=['driver'] as const;
type ServiceRun={id:string;vehicleId:string;mode:string;driverId:string;state:'SCHEDULED'|'ACTIVE'|'COMPLETED';version:number;path:Leg[];scheduledAt:string;startedAt?:string;endedAt?:string;decision?:string;lastRerouteAt?:string};
type Quote=RouteOption & {quoteId:string;fare:Fare;expiresAt:string;departureAt:string;criteria:string;reservation:number};
type Trip={id:string;owner:string;status:string;fareVersion:number;currency:'BOB';locationAllowed:boolean;version:number;
  option?:Quote; verified:{leg:string;mode:string;channel:string;price:number;at:string}[];startedAt:string;closedAt?:string;
  estimated:number;actual:number;funds:string;receipt?:string;sharedPermit?:string;startKey:string;scenario?:'normal'|'uncertain';pendingCancel?:boolean};
type AlertCommand={decisionId:string;corridor:string;detectedAt:string;cause:string;modelVersion:string;correlationId:string;eventId:string};
const byTrip=z.strictObject({tripId:id});
const publicPlan=z.strictObject({origin:id,destination:id,via:id.optional(),criteria:z.enum(['fastest','cheapest','cleanest']),departureAt:instant.optional(),modes:z.array(z.enum(modes)).min(1).max(6).optional()});
const activeStates=['PENDING_PAYMENT','ACTIVE','CLOSING'];
const eventScope=(trip:Trip)=>[...new Set(trip.option?.legs.flatMap(l=>[l.corridor,...(l.serviceId?[l.serviceId]:[])])??[])];
const sec=(at:string)=>Date.parse(at);
const h=(value:string)=>createHash('sha256').update(value).digest('hex');
const paymentScenario=z.enum(['normal','uncertain']).default('normal');
const findTrip=async(store:StoreView,tripId:string)=>ensure(await store.get<Trip>('trips',tripId),'No se encontró el viaje.');
function own(trip:Trip,ctx:Context) {assertOwner(trip.owner===role(ctx).id);return trip;}
async function activeTrip(tx:StoreView,owner:string) {
  const pointer=await tx.get<{tripId:string}>('current',owner);
  return pointer?tx.get<Trip>('trips',pointer.tripId):undefined;
}
async function confirmHold(tx:StoreView,trip:Trip,state:string) {
  if(trip.status!=='PENDING_PAYMENT'||!['AUTHORIZED','DECLINED'].includes(state)) return trip;
  const updated={...trip,status:state==='AUTHORIZED'?'ACTIVE':'CANCELLED',funds:state,version:trip.version+1};
  if(state==='AUTHORIZED') {
    await tx.emit('TripStarted',trip.id,{tripId:trip.id,recipient:trip.owner,resources:eventScope(trip),version:updated.version});
  } else {
    updated.option=undefined;
    updated.locationAllowed=false;
    await tx.remove('current',trip.owner);
  }
  await tx.put('trips',trip.id,updated);
  return updated;
}
async function finishFunds(tx:StoreView,trip:Trip,state:string,reference?:string) {
  if(!['CLOSING','CLOSED_PAYMENT_PENDING'].includes(trip.status)||!['SETTLED','RELEASED','RECONCILIATION'].includes(state)) return trip;
  const updated={...trip,funds:state,status:state==='SETTLED'?'COMPLETED':state==='RELEASED'?'CANCELLED':'CLOSED_PAYMENT_PENDING',receipt:reference};
  await tx.put('trips',trip.id,updated);
  return updated;
}
async function authorize(trip:Trip) {
  try {
    const outcome=await call('payments','/authorize',{tripId:trip.id,owner:trip.owner,amount:trip.estimated,fareVersion:trip.fareVersion});
    return await db.transaction(async tx=>{
      await tx.lock('trip:'+trip.id);
      return confirmHold(tx,await findTrip(tx,trip.id),outcome.state);
    });
  } catch {return trip;}
}
async function settle(trip:Trip) {
  let state='RECONCILIATION';
  let reference:string|undefined;
  try {
    const outcome=trip.pendingCancel?await call('payments','/cancel-authorization',{tripId:trip.id,owner:trip.owner,fareVersion:trip.fareVersion})
      :await call('payments','/settle',{tripId:trip.id,amount:trip.actual,scenario:trip.scenario});
    state=outcome.state;
    reference=outcome.reference;
  } catch { /* The reconciliation projection preserves uncertainty. */ }
  return db.transaction(async tx=>{
    await tx.lock('trip:'+trip.id);
    return finishFunds(tx,await findTrip(tx,trip.id),state,reference);
  });
}
async function purge(tx:StoreView,trip:Trip,reason:string) {
  await tx.remove('personal',trip.id);
  await tx.emit('PersonalLocationPurged',trip.id,{tripId:trip.id,reason,version:trip.version});
}
const clientTrip=(trip:Trip)=>({...trip,option:trip.option&&{...trip.option,fare:undefined},owner:undefined,startKey:undefined,scenario:undefined});
async function recordLeg(tx:StoreView,trip:Trip,legId:string,channel:string,key:string,external=false) {
  if(trip.status!=='ACTIVE') reject(409,'TRIP_INACTIVE','El viaje no permite validar tramos en su estado actual.');
  const previous=trip.verified.find(v=>v.leg===legId);
  if(previous) return previous;
  const leg=ensure(trip.option?.legs.find(l=>l.id===legId),'El tramo no pertenece a tu itinerario.');
  if((leg.mode==='scooter'||leg.mode==='bicycle')&&!external) reject(409,'DEVICE_REQUIRED','Este tramo se confirma al devolver el vehículo compartido.');
  const index=trip.option!.legs.findIndex(l=>l.id===legId);
  if(trip.verified.some(v=>trip.option!.legs.findIndex(l=>l.id===v.leg)>index)) reject(409,'LEG_SEQUENCE','Ese tramo quedó atrás en el recorrido.');
  const previousLeg=trip.verified.filter(v=>v.mode!=='walk').at(-1);
  const amount=legPrice(trip.option!.fare,leg.mode,previousLeg?.mode as Mode|undefined,previousLeg?(Date.now()-sec(previousLeg.at))/60000:0);
  const actual=trip.actual+amount;
  if(actual>trip.estimated) reject(409,'RESERVATION_LIMIT','El costo supera la autorización vigente.');
  const record={leg:leg.id,mode:leg.mode,channel,price:amount,at:iso()};
  await tx.put('trips',trip.id,{...trip,actual,verified:[...trip.verified,record]});
  await tx.seed('validations',trip.id+':'+key,record);
  await tx.emit('LegValidated',trip.id,{tripId:trip.id,mode:leg.mode,price:amount,channel,fareVersion:trip.fareVersion});
  return record;
}
await db.init();
await seedGraph();
for(const asset of labVehicles) {
  const base=asset.mode==='bus'?(await paths('central','museo',['bus'],[],'',asset.serviceId)).sort((a,b)=>a.length-b.length)[0]
    :(await paths('museo','plaza',['metro']))[0];
  const item:ServiceRun={id:asset.serviceId,vehicleId:asset.id,mode:asset.mode,driverId:asset.mode==='bus'?'conductor':'metro-integration',
    state:asset.mode==='bus'?'SCHEDULED':'ACTIVE',version:1,path:base,scheduledAt:new Date(Date.now()-8*60000).toISOString()};
  await db.seed('services',item.id,item);
}
await runBus('routing',db,{
  PaymentAuthorized:async(tx,event)=>{
    const trip=await tx.get<Trip>('trips',event.key);
    if(trip) {await tx.lock('trip:'+trip.id);await confirmHold(tx,await findTrip(tx,trip.id),'AUTHORIZED');}
  },
  PaymentAuthorizationFailed:async(tx,event)=>{
    const trip=await tx.get<Trip>('trips',event.key);
    if(trip) {await tx.lock('trip:'+trip.id);await confirmHold(tx,await findTrip(tx,trip.id),'DECLINED');}
  },
  PaymentSettled:async(tx,event)=>{
    await tx.lock('trip:'+event.key);
    const trip=await tx.get<Trip>('trips',event.key);
    if(trip&&typeof event.payload.state==='string') await finishFunds(tx,trip,event.payload.state,typeof event.payload.reference==='string'?event.payload.reference:undefined);
  },
  ReservationExpired:async(tx,event)=>{
    const {tripId,permit}=event.payload;
    if(typeof tripId!=='string') return;
    await tx.lock('trip:'+tripId);
    const trip=await tx.get<Trip>('trips',tripId);
    if(trip&&trip.sharedPermit===permit) await tx.put('trips',trip.id,{...trip,sharedPermit:undefined});
  },
  SharedVehicleReturned:async(tx,event)=>{
    const {tripId,leg,permit}=event.payload;
    if(typeof tripId!=='string'||typeof leg!=='string') return;
    await tx.lock('trip:'+tripId);
    const trip=await tx.get<Trip>('trips',tripId);
    if(trip?.status==='ACTIVE'&&trip.sharedPermit===permit) {
      await recordLeg(tx,trip,leg,'DEVICE',event.eventId,true);
      const latest=await findTrip(tx,tripId);
      await tx.put('trips',tripId,{...latest,sharedPermit:undefined});
    }
  },
});
let reconciling=false;
setInterval(async()=>{
  if(reconciling) return;
  reconciling=true;
  try {
    const items=await db.sql.query<{value:Trip}>("SELECT value FROM records WHERE collection='trips' AND value->>'status' IN ('PENDING_PAYMENT','CLOSING','CLOSED_PAYMENT_PENDING') ORDER BY updated_at LIMIT 25");
    for(const {value:trip} of items) {
      if(Date.now()-sec(trip.closedAt??trip.startedAt)<8000) continue;
      if(trip.status==='PENDING_PAYMENT') await authorize(trip);
      else if(trip.status==='CLOSING'||trip.pendingCancel) await settle(trip);
      else {
        const latest=await call('payments','/payment-status',{tripId:trip.id});
        if(['SETTLED','RELEASED'].includes(latest.state)) await db.transaction(async tx=>{
          await tx.lock('trip:'+trip.id);
          await finishFunds(tx,await findTrip(tx,trip.id),latest.state,latest.reference);
        });
      }
    }
    await db.sql.exec("DELETE FROM records WHERE collection='personal' AND updated_at < now()- interval '3 minutes'");
    await db.sql.exec("DELETE FROM records WHERE collection IN ('quotes','tickets') AND updated_at < now()- interval '15 minutes'");
  } catch(error) {console.error('trip reconciliation',error instanceof Error?error.name:'Error');}
  finally {reconciling=false;}
},4000).unref();

await makeService('routing',[
  endpoint('GET','/catalog','public',undefined,async()=>({...await network(),modes,source:'Red sintética UrbanFlow'})),
  endpoint('POST','/plan','public',publicPlan,async input=>{
    if(input.origin===input.destination) reject(422,'SAME_STOP','El origen y el destino deben ser distintos.');
    if(!points.find(p=>p.id===input.origin)||!points.find(p=>p.id===input.destination)) reject(422,'INVALID_STOP','Selecciona paradas del catálogo.');
    if(input.via&&(!points.some(p=>p.id===input.via)||[input.origin,input.destination].includes(input.via))) reject(422,'INVALID_VIA','Elige una parada intermedia distinta del origen y el destino.');
    if(input.departureAt&&sec(input.departureAt)<Date.now()-90000) reject(422,'DEPARTURE','Selecciona una hora de salida actual o futura.');
    const fare=await call<Fare>('payments','/current-fare');
    const catalog=await network();
    const shared=await call<{vehicles:{mode:string;station:string;state:string}[]}>('shared-mobility','/availability').catch(()=>({vehicles:[]}));
    const blocked=catalog.links.filter(l=>['scooter','bicycle'].includes(l.mode)&&!shared.vehicles.some(v=>v.mode===l.mode&&v.station===l.from&&v.state==='AVAILABLE')).map(l=>l.id);
    const activeBus=await db.get<ServiceRun>('services','bus-linea-18');
    if(activeBus&&activeBus.version>1) blocked.push(...catalog.links.filter(l=>l.serviceId===activeBus.id&&!activeBus.path.some(x=>x.id===l.id)).map(l=>l.id));
    const property={fastest:'minutes',cheapest:'price',cleanest:'co2'}[input.criteria] as 'minutes'|'price'|'co2';
    const variants=(await paths(input.origin,input.destination,input.modes??[...modes],blocked,'',undefined,input.via)).map(legs=>quote(legs,fare))
      .sort((a,b)=>a[property]-b[property]||a.minutes-b.minutes||a.id.localeCompare(b.id)).slice(0,5);
    const expiresAt=new Date(Date.now()+5*60000).toISOString();
    const result=await Promise.all(variants.map(async route=>{
      const quoteId=randomUUID();
      const reservation=route.legs.reduce((sum,leg)=>sum+fare.amounts[leg.mode],0);
      await db.put('quotes',quoteId,{...route,quoteId,expiresAt,fare,departureAt:input.departureAt??iso(),criteria:input.criteria,reservation});
      return {...route,quoteId,expiresAt,fareVersion:fare.version,currency:fare.currency,reservation};
    }));
    return {routes:result,calculatedAt:iso(),fareVersion:fare.version,unavailableModes:blocked.length?['shared']:[]};
  }),
  endpoint('POST','/start',citizen,z.strictObject({quoteId:z.uuid(),locationAllowed:z.boolean().default(false)}),async(data,ctx)=>{
    const owner=role(ctx).id;
    const trip=await db.transaction(async tx=>{
      await tx.lock('citizen:'+owner);
      const op=await tx.get<{tripId:string}>('start-ops',owner+':'+ctx.key);
      if(op) return findTrip(tx,op.tripId);
      const existing=await activeTrip(tx,owner);
      if(existing&&activeStates.includes(existing.status)) {
        if(existing.option?.quoteId===data.quoteId) return existing;
        return reject(409,'ACTIVE_TRIP','Tienes otro viaje abierto. Revisa su estado antes de iniciar uno nuevo.');
      }
      const option=await tx.get<Quote>('quotes',data.quoteId);
      if(!option||sec(option.expiresAt)<Date.now()) return reject(409,'REQUOTE','La cotización venció. Vuelve a calcular y revisa el importe.');
      const fare=await call<Fare>('payments','/current-fare');
      if(option.fare.version!==fare.version) reject(409,'REQUOTE','Cambió la tarifa. Vuelve a calcular y revisa el importe.');
      const latestNetwork=await tx.get<ServiceRun>('services','bus-linea-18');
      if(latestNetwork&&latestNetwork.version>1&&option.legs.some(l=>l.serviceId===latestNetwork.id&&!latestNetwork.path.some(current=>current.id===l.id))) {
        return reject(409,'REQUOTE','Cambió el recorrido del bus. Vuelve a calcular para revisar el desvío.');
      }
      const sharedLegs=option.legs.filter(l=>['scooter','bicycle'].includes(l.mode));
      if(sharedLegs.length) {
        const stock=await call<{vehicles:{mode:string;station:string;state:string}[]}>('shared-mobility','/availability');
        if(sharedLegs.some(l=>!stock.vehicles.some(v=>v.mode===l.mode&&v.station===l.from&&v.state==='AVAILABLE'))) reject(409,'REQUOTE','Cambió la disponibilidad compartida. Calcula otra alternativa.');
      }
      const trip:Trip={id:randomUUID(),owner,status:'PENDING_PAYMENT',funds:'PENDING',fareVersion:fare.version,currency:fare.currency,
        locationAllowed:data.locationAllowed,version:1,option,verified:[],startedAt:iso(),estimated:option.reservation??option.price,actual:0,startKey:ctx.key};
      await tx.put('trips',trip.id,trip);
      await tx.put('current',owner,{tripId:trip.id});
      await tx.put('start-ops',owner+':'+ctx.key,{tripId:trip.id});
      return trip;
    });
    return clientTrip(trip.status==='PENDING_PAYMENT'?await authorize(trip):trip);
  }),
  endpoint('GET','/trips',citizen,undefined,async(_,ctx)=>{
    const owner=role(ctx).id;
    const current=await activeTrip(db,owner);
    const history=await db.sql.query<{value:Trip}>("SELECT value FROM records WHERE collection='trips' AND value->>'owner'=$1 AND value->>'status' NOT IN ('ACTIVE','PENDING_PAYMENT') ORDER BY value->>'startedAt' DESC LIMIT 100",[owner]);
    return {current:current&&activeStates.includes(current.status)?clientTrip(current):null,history:history.map(({value})=>clientTrip(value))};
  }),
  endpoint('POST','/validate',citizen,byTrip.extend({leg:id}),async(data,ctx)=>db.transaction(async tx=>{
    await tx.lock('trip:'+data.tripId);
    const trip=own(await findTrip(tx,data.tripId),ctx);
    return recordLeg(tx,trip,data.leg,'APP',ctx.key);
  })),
  endpoint('POST','/reader-ticket',citizen,byTrip.extend({leg:id,channel:z.enum(['QR','NFC'])}),async(data,ctx)=>db.transaction(async tx=>{
    await tx.lock('trip:'+data.tripId);
    const trip=own(await findTrip(tx,data.tripId),ctx);
    if(trip.status!=='ACTIVE') reject(409,'TRIP_INACTIVE','No existe un viaje activo.');
    const leg=ensure(trip.option?.legs.find(l=>l.id===data.leg));
    if(!['bus','metro','walk','carpool'].includes(leg.mode)) reject(409,'DEVICE_REQUIRED','Este tramo usa confirmación del dispositivo.');
    const credential=randomBytes(24).toString('base64url');
    const expiresAt=Date.now()+90000;
    await tx.put('tickets',h(credential),{...data,expiresAt,point:leg.from,used:false});
    return {credential,point:leg.from,expiresAt:new Date(expiresAt).toISOString(),channel:data.channel};
  })),
  endpoint('POST','/reader-validate','reader',z.strictObject({credential:z.string().min(20).max(80),channel:z.enum(['QR','NFC']),point:id}),async(data,ctx)=>db.transaction(async tx=>{
    const key=h(data.credential);
    const ticket=ensure(await tx.get<{tripId:string;leg:string;point:string;channel:string;expiresAt:number;used:boolean}>('tickets',key),'La credencial no está disponible.');
    await tx.lock('trip:'+ticket.tripId);
    const current=ensure(await tx.get<typeof ticket>('tickets',key));
    if(current.expiresAt<Date.now()||current.point!==data.point||current.channel!==data.channel||current.used) reject(409,'CREDENTIAL_INVALID','Credencial vencida, usada o emitida para otro punto.');
    const trip=await findTrip(tx,current.tripId);
    const validation=await recordLeg(tx,trip,current.leg,data.channel,ctx.key);
    await tx.put('tickets',key,{...current,used:true});
    return validation;
  })),
  endpoint('POST','/location',citizen,byTrip.extend({position:location,version:z.number().int()}),async(data,ctx)=>db.transaction(async tx=>{
    await tx.lock('trip:'+data.tripId);
    const trip=own(await findTrip(tx,data.tripId),ctx);
    if(trip.status!=='ACTIVE'||!trip.locationAllowed||trip.version!==data.version) reject(409,'LOCATION_REVOKED','La captura de ubicación ya no está habilitada.');
    await tx.put('personal',trip.id,{...data.position,at:iso()});
    return {storedUntil:new Date(Date.now()+180000).toISOString()};
  })),
  endpoint('POST','/revoke-location',citizen,byTrip,async(data,ctx)=>db.transaction(async tx=>{
    await tx.lock('trip:'+data.tripId);
    const trip=own(await findTrip(tx,data.tripId),ctx);
    if(!trip.locationAllowed) return {revoked:true};
    const updated={...trip,locationAllowed:false,version:trip.version+1};
    await purge(tx,updated,'CONSENT_REVOKED');
    await tx.put('trips',trip.id,updated);
    return {revoked:true,version:updated.version};
  })),
  endpoint('POST','/close',citizen,byTrip,async(data,ctx)=>{
    const trip=await db.transaction(async tx=>{
      await tx.lock('citizen:'+role(ctx).id);
      await tx.lock('trip:'+data.tripId);
      const item=own(await findTrip(tx,data.tripId),ctx);
      if(!['ACTIVE','PENDING_PAYMENT'].includes(item.status)) return item;
      if(item.sharedPermit) reject(409,'SHARED_OPEN','Devuelve o cancela el vehículo compartido antes de finalizar.');
      const next:Trip={...item,status:'CLOSING',option:undefined,closedAt:iso(),locationAllowed:false,version:item.version+1,pendingCancel:item.status==='PENDING_PAYMENT',
        verified:item.verified.map(item=>({...item,leg:'tramo-'+(item.mode)}))};
      await tx.put('trips',item.id,next);
      await tx.remove('current',item.owner);
      await purge(tx,next,'TRIP_CLOSED');
      await tx.emit('TripClosed',item.id,{tripId:item.id,recipient:item.owner,version:next.version});
      return next;
    });
    return clientTrip(trip.status==='CLOSING'?await settle(trip):trip);
  }),
  endpoint('POST','/lab-uncertain','internal',byTrip,async data=>db.transaction(async tx=>{
    await tx.lock('trip:'+data.tripId);
    const trip=await findTrip(tx,data.tripId);
    await tx.put('trips',trip.id,{...trip,scenario:'uncertain'});
  })),
  endpoint('POST','/shared-permit','internal',byTrip.extend({owner:id,permit:id,mode:z.enum(['scooter','bicycle']),station:id}),async data=>db.transaction(async tx=>{
    await tx.lock('trip:'+data.tripId);
    const trip=await findTrip(tx,data.tripId);
    assertOwner(trip.owner===data.owner);
    if(trip.status!=='ACTIVE'||trip.funds!=='AUTHORIZED') reject(409,'TRIP_REQUIRED','Primero activa un viaje con fondos reservados.');
    if(trip.sharedPermit&&trip.sharedPermit!==data.permit) reject(409,'SHARED_OPEN','Tienes otra reserva compartida abierta.');
    const leg=trip.option?.legs.find(l=>l.mode===data.mode&&l.from===data.station&&!trip.verified.some(v=>v.leg===l.id));
    if(!leg) return reject(409,'LEG_REQUIRED','El vehículo debe coincidir con un tramo pendiente y su estación de origen.');
    const idx=trip.option!.legs.findIndex(l=>l.id===leg.id);
    if(trip.verified.some(v=>trip.option!.legs.findIndex(l=>l.id===v.leg)>idx)) reject(409,'LEG_SEQUENCE','El tramo compartido queda detrás del progreso del viaje.');
    await tx.put('trips',trip.id,{...trip,sharedPermit:data.permit});
    return {leg:leg.id,destination:leg.to,price:leg.price};
  })),
  endpoint('POST','/release-permit','internal',byTrip.extend({permit:id}),async data=>db.transaction(async tx=>{
    await tx.lock('trip:'+data.tripId);
    const trip=await findTrip(tx,data.tripId);
    if(trip.sharedPermit===data.permit) await tx.put('trips',trip.id,{...trip,sharedPermit:undefined});
  })),
  endpoint('GET','/assigned',driver,undefined,async(_,ctx)=> (await db.list<ServiceRun>('services')).filter(s=>s.driverId===role(ctx).id)),
  endpoint('GET','/service-catalog','internal',undefined,async()=>await db.list<ServiceRun>('services')),
  endpoint('GET','/active-recipients','internal',z.strictObject({resource:id}),async data=>{
    const rows=await db.sql.query<{value:Trip}>("SELECT value FROM records WHERE collection='trips' AND value->>'status'='ACTIVE'");
    return rows.map(row=>row.value).filter(t=>eventScope(t).includes(data.resource)).map(t=>({recipient:t.owner,tripId:t.id}));
  }),
  endpoint('POST','/service-state',driver,z.strictObject({serviceId:id,action:z.enum(['start','finish']),reason:z.string().trim().max(250).optional()}),async(data,ctx)=>db.transaction(async tx=>{
    await tx.lock('driver:'+role(ctx).id);
    await tx.lock('service:'+data.serviceId);
    const item=ensure(await tx.get<ServiceRun>('services',data.serviceId));
    assertOwner(item.driverId===role(ctx).id);
    if(data.action==='start'&&item.state==='ACTIVE'||data.action==='finish'&&item.state==='COMPLETED') return item;
    if(data.action==='start'&&item.state!=='SCHEDULED'||data.action==='finish'&&item.state!=='ACTIVE') reject(409,'SERVICE_STATE','La transición no corresponde al estado del servicio.');
    const next={...item,state:data.action==='start'?'ACTIVE':'COMPLETED',...(data.action==='start'?{startedAt:iso()}:{endedAt:iso()})};
    await tx.put('services',item.id,next);
    await tx.emit('ServiceStateChanged',item.id,{serviceId:item.id,vehicleId:item.vehicleId,state:next.state,reason:data.reason??null});
    return next;
  })),
  endpoint('POST','/driver-incident',driver,z.strictObject({serviceId:id,reason:z.string().trim().min(8).max(250)}),async(data,ctx)=>db.transaction(async tx=>{
    const item=ensure(await tx.get<ServiceRun>('services',data.serviceId));
    assertOwner(item.driverId===role(ctx).id);
    const ref=role(ctx).id+':'+ctx.key;
    if(!await tx.get('driver-incidents',ref)) {
      await tx.put('driver-incidents',ref,{...data,at:iso()});
      await tx.emit('ServiceIncidentReported',item.id,{entityId:item.id,actorId:role(ctx).id,reason:data.reason,result:'REPORTED'});
    }
    return {ref};
  })),
  endpoint('POST','/reroute','internal',z.strictObject({decisionId:id,serviceId:id,corridor:id,detectedAt:instant,cause:z.string(),
    modelVersion:z.string(),correlationId:id,eventId:z.uuid(),expectedVersion:z.number().int()}),async data=>db.transaction(async tx=>{
    await tx.lock('service:'+data.serviceId);
    const previous=ensure(await tx.get<ServiceRun>('services',data.serviceId));
    const prior=await tx.get('route-decisions',data.decisionId);
    if(prior) return prior;
    if(previous.version!==data.expectedVersion) reject(409,'ROUTE_VERSION','La ruta cambió durante el cálculo.');
    const requiredPoints=[previous.path[0]?.from,...previous.path.map(l=>l.to)];
    let candidate:Leg[]=[];
    if(previous.state==='ACTIVE'&&previous.path.some(l=>l.corridor===data.corridor)&&(!previous.lastRerouteAt||Date.now()-sec(previous.lastRerouteAt)>120000)) {
      for(let i=1;i<requiredPoints.length;i++) {
        const partial=(await paths(requiredPoints[i-1],requiredPoints[i],['bus'],[],data.corridor,previous.id))
          .sort((a,b)=>a.reduce((t,l)=>t+l.minutes,0)-b.reduce((t,l)=>t+l.minutes,0))[0];
        if(!partial) {candidate=[];break;}
        candidate.push(...partial);
      }
    }
    const same=candidate.map(l=>l.id).join()===previous.path.map(l=>l.id).join();
    const base={entityId:previous.id,actorId:'prediction',actorType:'SERVICE',decisionId:data.decisionId,driverId:previous.driverId,
      detectedAt:data.detectedAt,modelVersion:data.modelVersion,reason:data.cause,corridor:data.corridor,before:{version:previous.version,path:previous.path}};
    if(!candidate.length||same) {
      const failed={...base,result:'NO_ALTERNATIVE',after:null};
      await tx.put('route-decisions',data.decisionId,failed);
      return failed;
    }
    const appliedAt=iso();
    const next={...previous,path:candidate,version:previous.version+1,decision:data.decisionId,lastRerouteAt:appliedAt};
    const result={...base,after:{version:next.version,path:candidate},appliedAt,result:'APPLIED',elapsedMs:sec(appliedAt)-sec(data.detectedAt)};
    await tx.put('services',previous.id,next);
    await tx.put('route-decisions',data.decisionId,result);
    await tx.emit('BusRerouted',previous.id,result,data.correlationId,data.eventId);
    return result;
  })),
],async()=>Boolean(await db.sql.query('SELECT 1 AS ok')));
