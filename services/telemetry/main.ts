import {z} from 'zod';
import {id,instant,location,labVehicles,points,distanceM,type Leg} from '../../packages/contracts/index.js';
import {call,endpoint,makeService,reject} from '../../packages/platform/http.js';
import {Store,iso} from '../../packages/platform/store.js';
import {runBus} from '../../packages/platform/broker.js';

const db=new Store('telemetry',{timescale:true});
const sample=location.extend({
  observationId:z.uuid(),vehicleId:id,serviceId:id,observedAt:instant,speed:z.number().min(0).max(120),
  occupancy:z.number().int().min(0).max(250).optional(),
}).strict();
type Sample=z.infer<typeof sample>;
type Projection=Sample & {mode:string; capacity:number;corridor:string;inside?:string;active:boolean;delaySec?:number;nextStopId?:string;estimatedAt?:string};
type Run={id:string;state:string;scheduledAt:string;path:Leg[];version:number};
type Arrival={vehicleId:string;serviceId:string;stopId:string;observedAt:string;scheduledAt:string;mode:string;corridor:string;delaySec:number};
const lastKnown=()=>db.list<Projection>('latest',100);
await db.init();
await db.sql.exec('CREATE EXTENSION IF NOT EXISTS timescaledb');
await db.sql.exec('CREATE TABLE IF NOT EXISTS vehicle_gps (observed_at timestamptz NOT NULL, observation_id uuid NOT NULL,vehicle_id text NOT NULL,service_id text NOT NULL, lat double precision NOT NULL,lon double precision NOT NULL,speed double precision NOT NULL,occupancy integer,PRIMARY KEY(observed_at,observation_id))');
await db.sql.query("SELECT create_hypertable('vehicle_gps','observed_at',if_not_exists=>true)::text AS result");
await db.sql.query("SELECT add_retention_policy('vehicle_gps', INTERVAL '14 days', if_not_exists=>true)::text AS result");
let cache:{expires:number;runs:Run[]}={expires:0,runs:[]};
async function services() {
  if(cache.expires>Date.now()) return cache.runs;
  const runs=await call<Run[]>('routing','/service-catalog');
  cache={expires:Date.now()+650,runs};
  return runs;
}
await runBus('telemetry',db,{
  ServiceStateChanged:async()=>{cache.expires=0;},
  BusRerouted:async()=>{cache.expires=0;},
});
await makeService('telemetry',[
  endpoint('GET','/live','public',undefined,async()=>{
    const vehicles=(await lastKnown()).map(row=>({...row,fresh:Date.now()-Date.parse(row.observedAt)<45000}));
    const arrivals=await db.list<Arrival>('arrivals',25);
    return {vehicles,arrivals,asOf:iso(),freshSeconds:45,source:'GPS de laboratorio'};
  }),
  endpoint('POST','/ingest','gps',sample,async(data,ctx)=>{
    const asset=labVehicles.find(item=>item.id===data.vehicleId&&item.serviceId===data.serviceId);
    if(!asset) return reject(403,'INVALID_SOURCE','La fuente no está autorizada para ese vehículo y servicio.');
    if(data.occupancy!==undefined&&data.occupancy>asset.capacity) reject(422,'OCCUPANCY','La ocupación excede la capacidad declarada.');
    const observed=Date.parse(data.observedAt);
    if(observed>Date.now()+10000||observed<Date.now()-14*86400000) reject(422,'OBSERVATION_TIME','La fecha observada está fuera del rango aceptado.');
    const run=(await services()).find(item=>item.id===data.serviceId);
    if(!run) return reject(422,'INVALID_SERVICE','El servicio no está en el catálogo operativo.');
    const plan=[{stop:run.path[0]?.from,minutes:0,corridor:run.path[0]?.corridor},...run.path.map((leg,i)=>({
      stop:leg.to,minutes:run.path.slice(0,i+1).reduce((sum,l)=>sum+l.minutes,0),corridor:leg.corridor,
    }))];
    return db.transaction(async tx=>{
      await tx.lock('vehicle:'+asset.id);
      const dedupe=await tx.sql.exec('INSERT INTO uf_inbox(event_id) VALUES($1) ON CONFLICT DO NOTHING',['gps:'+data.observationId]);
      if(!dedupe) return {accepted:true,duplicate:true};
      await tx.sql.exec('INSERT INTO vehicle_gps(observed_at,observation_id,vehicle_id,service_id,lat,lon,speed,occupancy) VALUES($1::timestamptz,$2::uuid,$3,$4,$5,$6,$7,$8)',
        [data.observedAt,data.observationId,data.vehicleId,data.serviceId,data.lat,data.lon,data.speed,data.occupancy??null]);
      const previous=await tx.get<Projection>('latest',asset.id);
      if(previous&&observed<=Date.parse(previous.observedAt)) return {accepted:true,latest:false};
      const nearby=plan.map(step=>({step,distance:distanceM(data,points.find(p=>p.id===step.stop)!)})).sort((a,b)=>a.distance-b.distance)[0];
      const inside=nearby?.distance<=65;
      const exited=nearby?.distance>95;
      const stop=inside?nearby.step.stop:exited?undefined:previous?.inside;
      const fresh=Date.now()-observed<=45000;
      const valid=run.state==='ACTIVE'&&fresh;
      const corridor=nearby?.step.corridor??'unknown';
      const scheduled=Date.parse(run.scheduledAt)+(nearby?.step.minutes??0)*60000;
      const delaySec=Math.round((observed-scheduled)/1000);
      const leg=inside&&stop?run.path.find(l=>l.from===stop):undefined;
      const estimate=leg&&valid?{nextStopId:leg.to,estimatedAt:new Date(observed+leg.minutes*60000).toISOString()}:undefined;
      const latest:Projection={...data,mode:asset.mode,capacity:asset.capacity,corridor,inside:stop,active:run.state==='ACTIVE',...(inside?{delaySec}:{}),...estimate};
      await tx.put('latest',asset.id,latest);
      const meters=previous&&previous.serviceId===data.serviceId&&observed-Date.parse(previous.observedAt)<60000?distanceM(previous,data):0;
      const base={...latest,routeVersion:run.version,fresh,nearStop:stop??null,distanceM:meters<2000?meters:0};
      const update=await tx.emit('VehiclePositionUpdated',asset.serviceId,base,ctx.correlation);
      let arrival=false;
      if(inside&&stop&&valid&&previous?.inside!==stop) {
        const key=asset.serviceId+':'+stop;
        if(!await tx.get('arrivals',key)) {
          const item:Arrival={vehicleId:asset.id,serviceId:asset.serviceId,stopId:stop,observedAt:data.observedAt,
            scheduledAt:new Date(scheduled).toISOString(),corridor,mode:asset.mode,delaySec};
          await tx.put('arrivals',key,item);
          const arrivalEvent=await tx.emit('StopArrivalObserved',asset.serviceId,item,ctx.correlation,update.eventId);
          arrival=true;
          if(asset.mode==='bus'&&delaySec>300&&stop==='central') {
            await tx.emit('VehicleDelayDetected',asset.serviceId,{...item,active:true,eligible:true,
              lat:data.lat,lon:data.lon,direction:'LAB-OUTBOUND',intersection:'LAB-X1'},ctx.correlation,arrivalEvent.eventId);
          }
        }
      }
      return {accepted:true,latest:true,arrival};
    });
  }),
],async()=>Boolean(await db.sql.query('SELECT 1 AS ok')));
