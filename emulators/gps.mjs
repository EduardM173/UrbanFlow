import {randomUUID} from 'node:crypto';
import {setTimeout} from 'node:timers/promises';

const api=(process.env.UF_TEST_URL??'http://web:3000')+'/api/v1/';
const catalog=await fetch(api+'routing/catalog').then(r=>r.json());
const duration=Number(process.argv[2]??24);
if(!Number.isInteger(duration)||duration<3||duration>180) throw Error('Duración de laboratorio inválida. Indica 3–180 segundos.');
const gps=process.env.UF_GPS_SECRET??'urbanflow-lab-gps-source-key';
const internal=process.env.UF_INTERNAL_SECRET??'urbanflow-lab-interservice-change-before-any-deployment';
const routes=await fetch('http://routing:3000/service-catalog',{headers:{'x-uf-internal':internal}}).then(r=>r.json());
const stops=new Map(catalog.points.map(p=>[p.id,p]));
const tracks=[
  {vehicleId:'bus-18',serviceId:'bus-linea-18',from:'central',to:'museo',speed:15,occupancy:35},
  {vehicleId:'metro-2',serviceId:'metro-linea-2',from:'museo',to:'plaza',speed:34,occupancy:48},
];
const steps=Math.ceil(duration/3);
for(let step=0;step<=steps;step++) {
  for(const {from,to,...asset} of tracks) {
    const route=routes.find(run=>run.id===asset.serviceId);
    const path=route?.path?.length?route.path:[{from,to}];
    const progress=step/steps*path.length;
    const index=Math.min(path.length-1,Math.floor(progress));
    const leg=path[index];
    const a=stops.get(leg.from),b=stops.get(leg.to);
    const phase=progress-index;
    const observedAt=new Date().toISOString();
    const r=await fetch(api+'telemetry/ingest',{method:'POST',headers:{'x-uf-source':gps,'content-type':'application/json'},
      body:JSON.stringify({...asset,observationId:randomUUID(),observedAt,lat:a.lat+(b.lat-a.lat)*phase,lon:a.lon+(b.lon-a.lon)*phase})});
    const out=await r.json();
    if(!r.ok) throw Error(out.message??'Observación rechazada.');
    console.log(JSON.stringify({vehicle:asset.vehicleId,observedAt,arrival:out.arrival,accepted:out.accepted,source:'GPS sintético externo'}));
  }
  if(step<steps) await setTimeout(duration*1000/steps);
}
