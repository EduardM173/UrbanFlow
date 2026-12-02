import {randomUUID} from 'node:crypto';
import {performance} from 'node:perf_hooks';
import os from 'node:os';

const count=Number(process.argv[2]??600);
const offered=Number(process.argv[3]??50001);
if(!Number.isInteger(count)||count<2||count>30000||!Number.isFinite(offered)||offered<=0) throw Error('Indica eventos (2–30000) y tasa ofrecida positiva.');
const correlation='load-'+randomUUID();
const internal=process.env.UF_INTERNAL_SECRET??'urbanflow-lab-interservice-change-before-any-deployment';
const secret=process.env.UF_GPS_SECRET??'urbanflow-lab-gps-source-key';
const wait=ms=>new Promise(resolve=>setTimeout(resolve,ms));
const assets=[
  {vehicleId:'bus-18',serviceId:'bus-linea-18',lat:-16.49255,lon:-68.14708,occupancy:26},
  {vehicleId:'metro-2',serviceId:'metro-linea-2',lat:-16.49316,lon:-68.13910,occupancy:42},
];
let accepted=0,errors=0,stale=0;
const latencies=[];
const start=performance.now();
await Promise.all(assets.map(async(asset,worker)=>{
  let last=0;
  for(let i=worker;i<count;i+=assets.length) {
    const queueDelay=start+(i/offered)*1000-performance.now();
    if(queueDelay>0) await wait(queueDelay);
    const now=Math.max(Date.now(),last+1);
    last=now;
    const t=performance.now();
    try {
      const r=await fetch('http://web:3000/api/v1/telemetry/ingest',{
        method:'POST',headers:{'content-type':'application/json','x-uf-source':secret,'x-correlation-id':correlation},
        body:JSON.stringify({...asset,observationId:randomUUID(),observedAt:new Date(now).toISOString(),speed:39}),signal:AbortSignal.timeout(8000),
      });
      const result=await r.json();
      if(!r.ok) errors++;
      else if(result.latest) {accepted++;latencies.push(performance.now()-t);}
      else stale++;
    } catch {errors++;}
  }
}));
const ingress=(performance.now()-start)/1000;
let output=[];
const endpoint='http://audit-analytics:3000/pipeline-evidence?correlation='+correlation;
for(let i=0;i<35;i++) {
  const r=await fetch(endpoint,{headers:{'x-uf-internal':internal},signal:AbortSignal.timeout(5000)});
  if(!r.ok) throw Error('La proyección no confirmó la consulta de carga.');
  output=await r.json();
  if(output.length>=accepted) break;
  await wait(350);
}
const total=(performance.now()-start)/1000;
latencies.sort((a,b)=>a-b);
const percentile=(data,p)=>data[Math.max(0,Math.ceil(data.length*p)-1)]??null;
const e2e=output.flatMap(row=>row.processed?[Date.parse(row.processed)-Date.parse(row.time)]:[]).sort((a,b)=>a-b);
const data={id:'AC-15',correlation,count,requestedRate:offered,workers:assets.length,accepted,projected:output.length,errors,stale,pipelineLag:accepted-output.length,
  durationIngressS:ingress,durationPipelineS:total,throughputIngress:accepted/ingress,throughputPipeline:output.length/total,
  httpP50Ms:percentile(latencies,.5),httpP95Ms:percentile(latencies,.95),pipelineP95Ms:percentile(e2e,.95),
  cpuCores:os.availableParallelism(),totalMemoryBytes:os.totalmem(),goalReached:output.length/total>50000};
console.log(JSON.stringify(data));
if(errors||accepted!==output.length) process.exitCode=1;
