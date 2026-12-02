import {z} from 'zod';
import {id,points} from '../../packages/contracts/index.js';
import {assertOwner,call,endpoint,ensure,reject,role} from '../../packages/platform/http.js';
import {iso,type Store} from '../../packages/platform/store.js';

export type RegisteredVehicle={
  id:string;name:string;mode:'scooter'|'bicycle';org:string;station:string;
  battery:number|null;state:string;reservation?:string;damage?:boolean;
  deviceId?:string;registeredAt?:string;verifiedAt?:string;
};
type VerifyResult={ref:string;device:string;result:string;locked:boolean;battery?:number;verifiedAt?:string};

const labGpsDevices=[
  'GPS-SC-052','GPS-SC-053','GPS-SC-054','GPS-SC-055',
  'GPS-BC-209','GPS-BC-210','GPS-BC-211','GPS-BC-212',
] as const;

const orgNames:Record<string,string>={
  'velo-ciudad':'Velo Ciudad',
  'bici-sierra':'Bici Sierra',
  movired:'MoviRed',
};

function orgDisplayName(org:string) {
  return orgNames[org]??org.split('-').map(part=>part?part[0].toUpperCase()+part.slice(1):'').join(' ');
}

const registerInput=z.strictObject({
  code:z.string().trim().regex(/^[A-Za-z]{2,4}-\d{2,5}$/,'Usa un código de unidad válido (ej. SC-052).').transform(v=>v.toUpperCase()),
  mode:z.enum(['scooter','bicycle']),
  deviceId:z.string().trim().regex(/^GPS-[A-Za-z0-9-]{2,30}$/i,'Selecciona un dispositivo GPS válido.').transform(v=>v.toUpperCase()),
  station:id,
});

const verifyInput=z.strictObject({
  vehicleId:id,
  scenario:z.enum(['normal','timeout','reject']).default('normal'),
});

export function registrationEndpoints(db:Store) {
  return [
    endpoint('GET','/provider-catalog',['provider'],undefined,async(_,ctx)=>{
      const actor=role(ctx);
      const vehicles=await db.list<RegisteredVehicle>('vehicles');
      const assigned=new Set(vehicles.map(v=>v.deviceId).filter((v):v is string=>Boolean(v)));
      const availableDevices=labGpsDevices.filter(dev=>!assigned.has(dev));
      return {
        organization:actor.org,
        organizationName:orgDisplayName(actor.org),
        availableDevices,
        stations:points.map(p=>({id:p.id,name:p.name})),
      };
    }),
    endpoint('POST','/register-vehicle',['provider'],registerInput,async(data,ctx)=>{
      const actor=role(ctx);
      if(!points.some(p=>p.id===data.station)) reject(422,'INVALID_STATION','Selecciona una ubicación operativa válida.');
      if(!(labGpsDevices as readonly string[]).includes(data.deviceId)) reject(422,'INVALID_DEVICE','El dispositivo GPS no pertenece al catálogo de laboratorio.');
      return db.transaction(async tx=>{
        const opKey=actor.id+':'+ctx.key;
        await tx.lock('vehicle-reg-op:'+opKey);
        const prior=await tx.get<{id:string}>('vehicle-reg-ops',opKey);
        if(prior) return ensure(await tx.get<RegisteredVehicle>('vehicles',prior.id));
        await tx.lock('vehicle:'+data.code);
        await tx.lock('gps-device:'+data.deviceId);
        if(await tx.get<RegisteredVehicle>('vehicles',data.code)) {
          reject(409,'VEHICLE_EXISTS','Ya existe una unidad registrada con ese código.');
        }
        const existing=await tx.list<RegisteredVehicle>('vehicles');
        if(existing.some(v=>v.deviceId===data.deviceId)) {
          reject(409,'DEVICE_ASSIGNED','Ese dispositivo GPS ya está asignado a otra unidad.');
        }
        const suffix=data.code.split('-')[1]??data.code;
        const unit:RegisteredVehicle={
          id:data.code,
          name:(data.mode==='scooter'?'Scooter ':'Bicicleta ')+suffix,
          mode:data.mode,
          org:actor.org,
          station:data.station,
          deviceId:data.deviceId,
          battery:null,
          state:'PENDING_VERIFICATION',
          registeredAt:iso(),
        };
        await tx.put('vehicles',unit.id,unit);
        await tx.put('vehicle-reg-ops',opKey,{id:unit.id});
        await tx.emit('SharedVehicleRegistered',unit.id,{
          entityId:unit.id,org:unit.org,mode:unit.mode,station:unit.station,
          deviceId:unit.deviceId,state:unit.state,actorId:actor.id,
        });
        return unit;
      });
    }),
    endpoint('POST','/verify-device',['provider'],verifyInput,async(data,ctx)=>{
      const actor=role(ctx);
      const current=ensure(await db.get<RegisteredVehicle>('vehicles',data.vehicleId),'Vehículo no disponible.');
      assertOwner(current.org===actor.org);
      if(current.state==='AVAILABLE') return current;
      if(current.state!=='PENDING_VERIFICATION') reject(409,'VEHICLE_STATE','La unidad no está pendiente de verificación.');
      let hardware:VerifyResult|undefined;
      try {
        hardware=await call<VerifyResult>('emulator','/device',{
          ref:'verify-'+current.id+'-'+ctx.key,device:current.id,command:'VERIFY',scenario:data.scenario,
        });
      } catch {
        reject(503,'DEVICE_UNREACHABLE','El dispositivo GPS no respondió a tiempo. Consulta de nuevo antes de reintentar.');
      }
      if(!hardware||hardware.result!=='CONFIRMED'||!hardware.locked) {
        reject(409,'DEVICE_UNCONFIRMED','El dispositivo GPS no confirmó la conexión ni el bloqueo de la unidad.');
      }
      return db.transaction(async tx=>{
        await tx.lock('vehicle:'+current.id);
        const latest=ensure(await tx.get<RegisteredVehicle>('vehicles',current.id),'Vehículo no disponible.');
        if(latest.state!=='PENDING_VERIFICATION') return latest;
        const verified:RegisteredVehicle={
          ...latest,state:'AVAILABLE',battery:hardware.battery??95,verifiedAt:iso(),
        };
        await tx.put('vehicles',verified.id,verified);
        await tx.emit('SharedVehicleStatusChanged',verified.id,{
          entityId:verified.id,before:'PENDING_VERIFICATION',after:'AVAILABLE',
          reason:'Confirmación de telemetría del dispositivo '+(verified.deviceId??verified.id),actorId:actor.id,
        });
        return verified;
      });
    }),
  ];
}
