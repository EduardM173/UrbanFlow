import {randomUUID} from 'node:crypto';
import {z} from 'zod';
import {type Envelope,type Leg} from '../../packages/contracts/index.js';
import {call,endpoint,makeService} from '../../packages/platform/http.js';
import {Store,iso,type StoreView} from '../../packages/platform/store.js';
import {runBus} from '../../packages/platform/broker.js';
import {loadModel,predict} from './model.js';

const db=new Store('prediction');
type Run={id:string;mode:string;state:string;driverId:string;version:number;path:Leg[]};
const positions=z.object({corridor:z.string(),observedAt:z.iso.datetime({offset:true}),speed:z.number(),capacity:z.number().positive(),
  occupancy:z.number().optional(),fresh:z.boolean(),active:z.boolean(),mode:z.string()});
const anomaly=z.object({corridor:z.string(),detectedAt:z.iso.datetime(),modelVersion:z.string(),reason:z.string(),score:z.number()});
await db.init();
const model=await loadModel().catch(error=>{console.error('training failed',error instanceof Error?error.name:'Error');return null;});
if(model) await db.put('models',model.version,model);
async function forecast(tx:StoreView,event:Envelope) {
  const observation=positions.parse(event.payload);
  if(!model||!observation.fresh||!observation.active||Date.now()-Date.parse(observation.observedAt)>60000) return;
  const corridor=observation.corridor;
  await tx.lock('forecast:'+corridor);
  const previous=await tx.get<{predictedAt:string}>('latest',corridor);
  const predictedAt=iso();
  if(previous&&Date.parse(predictedAt)-Date.parse(previous.predictedAt)<900) return;
  const current=Math.max(0,Math.min(1,1-observation.speed/45));
  const score=predict(model,{speed:observation.speed,occupancy:(observation.occupancy??0)/observation.capacity});
  const forecast={corridor,score,current,horizonMinutes:30,targetAt:new Date(Date.now()+1800000).toISOString(),
    observedAt:observation.observedAt,predictedAt,modelVersion:model.version,source:model.source,mae:model.mae,occupancyKnown:observation.occupancy!==undefined};
  await tx.put('latest',corridor,forecast);
  const published=await tx.emit('CongestionPredicted',corridor,forecast,event.correlationId,event.eventId);
  if(score>=0.74&&model.mae<model.baselineMae&&observation.occupancy!==undefined) {
    const last=await tx.get<{detectedAt:string}>('anomaly-latest',corridor);
    if(last&&Date.now()-Date.parse(last.detectedAt)<120000) return;
    const detectedAt=iso();
    const record={corridor,detectedAt,modelVersion:model.version,score,reason:'Congestión prevista a 30 minutos en el corredor '+corridor};
    await tx.put('anomaly-latest',corridor,record);
    await tx.emit('TrafficAnomalyDetected',corridor,record,event.correlationId,published.eventId);
  }
}
async function reroute(tx:StoreView,event:Envelope) {
  const input=anomaly.parse(event.payload);
  if(Date.now()-Date.parse(input.detectedAt)>90000) return;
  const services=await call<Run[]>('routing','/service-catalog');
  const active=services.filter(run=>run.mode==='bus'&&run.state==='ACTIVE'&&run.path.some(l=>l.corridor===input.corridor));
  for(const run of active) {
    const key=event.eventId+':'+run.id;
    const decisionId=key;
    const payload={...input,decisionId,serviceId:run.id,cause:input.reason,
      correlationId:event.correlationId,eventId:event.eventId};
    let result;
    try {
      result=await call('routing','/reroute',{...payload,expectedVersion:run.version,corridor:payload.corridor,detectedAt:payload.detectedAt,
        cause:payload.cause,modelVersion:payload.modelVersion,correlationId:payload.correlationId,eventId:payload.eventId,decisionId,serviceId:run.id,score:undefined,reason:undefined},event.correlationId);
    } catch(error) {
      if(error&&typeof error==='object'&&'status' in error&&error.status===409) throw error;
      throw error;
    }
    await tx.put('decisions',key,result);
    if(result.result!=='APPLIED') await tx.emit('RerouteFailed',run.id,{...result,anomalyId:event.eventId},event.correlationId,event.eventId);
  }
}
await runBus('prediction',db,{VehiclePositionUpdated:forecast,TrafficAnomalyDetected:reroute,
  BusRerouted:async(tx,event)=>{await tx.seed('applied-events',event.eventId,{entityId:event.key,decisionId:event.payload.decisionId});},
});
await makeService('prediction',[
  endpoint('GET','/forecasts',['traffic','authority','analyst'],undefined,async()=>({model,forecasts:await db.list('latest'),decisions:await db.list('decisions',100),horizon:30})),
  endpoint('GET','/decision-evidence','internal',undefined,async()=>await db.list('decisions',500)),
]);
