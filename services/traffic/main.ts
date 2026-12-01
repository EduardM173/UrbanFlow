import {z} from 'zod';
import {instant,id,location,distanceM,points,type Envelope} from '../../packages/contracts/index.js';
import {call,endpoint,ensure,makeService,reject,role} from '../../packages/platform/http.js';
import {Store,iso,type StoreView} from '../../packages/platform/store.js';
import {runBus} from '../../packages/platform/broker.js';
import {delayEligible,withinInterface} from './rules.js';

const db=new Store('traffic');
const ops=['traffic'] as const;
type Request={id:string;entityId:string;kind:'DELAY'|'EMERGENCY';controller:'LAB-X1';state:string;reason:string;correlationId:string;
  causationId:string|null;createdAt:string;expires:number;tries:number;nextTry?:number;commandBytes?:number;responseBytes?:number;
  scenario:'normal'|'timeout'|'reject';cycle?:string;updatedAt?:string};
async function transition(tx:StoreView,item:Request,state:string,extra:Partial<Request>={}) {
  const next={...item,...extra,state,updatedAt:iso()};
  await tx.put('priority',next.id,next);
  await tx.emit('PriorityStateChanged',next.entityId,{...next},next.correlationId,next.causationId);
  return next;
}
async function request(tx:StoreView,item:Request) {
  await tx.lock('controller:LAB-X1');
  if(await tx.get('priority',item.id)) return;
  if((await tx.get<{disabled:boolean}>('control','LAB-X1'))?.disabled) return;
  const queue=await tx.list<Request>('priority',100);
  if(queue.some(r=>r.entityId===item.entityId&&r.expires>Date.now()&&!['REJECTED','EXPIRED','CANCELLED','COMPLETED'].includes(r.state))) return;
  for(const pending of queue.filter(r=>r.kind==='DELAY'&&['REQUESTED','SENT'].includes(r.state))) {
    if(item.kind==='DELAY') return;
    if(pending.state==='REQUESTED') await transition(tx,pending,'CANCELLED',{reason:'Emergencia de laboratorio priorizada'});
  }
  await tx.put('priority',item.id,item);
  await tx.emit('PriorityRequested',item.entityId,{...item},item.correlationId,item.causationId);
}
const legacyResponse=z.strictObject({ref:id,controller:z.literal('LAB-X1'),result:z.enum(['ACCEPTED','REJECTED','COMPLETED']),cycle:z.literal('LOCAL_SAFE'),acceptedAt:z.number()});
async function controller(item:Request,status:boolean) {
  const message=JSON.stringify({ref:item.id,request:status?'STATUS':'PRIORITY',controller:'LAB-X1',kind:item.kind,expires:item.expires});
  if(!withinInterface(message)) throw new Error('INTERFACE_BYTES');
  const r=await call<{message:string}>('emulator','/signal-lab',{message,scenario:item.scenario});
  if(typeof r.message!=='string'||!withinInterface(r.message)) throw new Error('INTERFACE_BYTES');
  const result=legacyResponse.parse(JSON.parse(r.message));
  if(result.ref!==item.id) throw new Error('INTERFACE_CORRELATION');
  return {result,commandBytes:Buffer.byteLength(message),responseBytes:Buffer.byteLength(r.message)};
}
await db.init();
const saveProjection=(collection:string)=>(tx:StoreView,event:Envelope)=>tx.seed(collection,event.eventId,{...event.payload,occurredAt:event.occurredAt,correlationId:event.correlationId});
await runBus('traffic',db,{
  VehicleDelayDetected:async(tx,event)=>{
    const p=event.payload;
    if(p.active!==true||p.eligible!==true||p.direction!=='LAB-OUTBOUND'||p.intersection!=='LAB-X1'||typeof p.delaySec!=='number'||!delayEligible(p.delaySec)||
      typeof p.observedAt!=='string'||Date.now()-Date.parse(p.observedAt)>45000||typeof p.lat!=='number'||typeof p.lon!=='number'||
      distanceM({lat:p.lat,lon:p.lon},points[0])>80) return;
    await request(tx,{id:event.eventId,entityId:event.key,kind:'DELAY',controller:'LAB-X1',state:'REQUESTED',reason:'Retraso observado de '+p.delaySec+' s',
      createdAt:iso(),expires:Date.now()+30000,tries:0,scenario:'normal',correlationId:event.correlationId,causationId:event.eventId});
  },
  CongestionPredicted:saveProjection('forecasts'),BusRerouted:saveProjection('decisions'),RerouteFailed:saveProjection('decisions'),
  ServiceIncidentReported:saveProjection('incidents'),
});
let busy=false;
setInterval(async()=>{
  if(busy) return;
  busy=true;
  try {
    const all=await db.list<Request>('priority',100);
    const active=all.find(r=>['SENT','ACCEPTED','EXECUTING','TIMED_OUT'].includes(r.state)&&r.expires>Date.now());
    const eligible=all.filter(i=>['REQUESTED','SENT','ACCEPTED','EXECUTING','TIMED_OUT'].includes(i.state))
      .sort((a,b)=>Number(b.kind==='EMERGENCY')-Number(a.kind==='EMERGENCY')||Date.parse(a.createdAt)-Date.parse(b.createdAt));
    for(let candidate of eligible) {
      if(candidate.state==='REQUESTED'&&active&&active.id!==candidate.id) continue;
      if(candidate.nextTry&&candidate.nextTry>Date.now()) continue;
      let expired=false;
      candidate=await db.transaction(async tx=>{
        await tx.lock('priority:'+candidate.id);
        const item=ensure(await tx.get<Request>('priority',candidate.id));
        if(item.expires<Date.now()&&['REQUESTED','SENT','ACCEPTED','EXECUTING','TIMED_OUT'].includes(item.state)) {
          expired=true;
          return item.state==='TIMED_OUT'?item:transition(tx,item,'EXPIRED');
        }
        if(item.state==='REQUESTED') return transition(tx,item,'SENT',{tries:item.tries+1});
        return item;
      });
      if(expired||!['SENT','ACCEPTED','EXECUTING','TIMED_OUT'].includes(candidate.state)) continue;
      const checkState=candidate.state!=='SENT';
      try {
        if(candidate.scenario==='timeout'&&!checkState) {
          const wait=controller(candidate,false);
          await Promise.race([wait,new Promise((_,fail)=>setTimeout(()=>fail(new Error('TIMEOUT')),1000))]);
        }
        const {result,commandBytes,responseBytes}=await controller(candidate,checkState);
        await db.transaction(async tx=>{
          await tx.lock('priority:'+candidate.id);
          const saved=ensure(await tx.get<Request>('priority',candidate.id));
          if(saved.state!==candidate.state) return;
          const state=result.result==='ACCEPTED'&&saved.state==='ACCEPTED'?'EXECUTING':result.result==='ACCEPTED'&&saved.state==='EXECUTING'?'EXECUTING':result.result;
          if(state!==saved.state) await transition(tx,saved,state,{commandBytes:saved.commandBytes??commandBytes,responseBytes,cycle:result.cycle,nextTry:Date.now()+2000});
        });
      } catch {
        await db.transaction(async tx=>{
          await tx.lock('priority:'+candidate.id);
          const saved=ensure(await tx.get<Request>('priority',candidate.id));
          if(saved.state==='SENT') await transition(tx,saved,'TIMED_OUT',{nextTry:Date.now()+3500});
        });
      }
      break;
    }
  } catch(error) {console.error('priority loop',error instanceof Error?error.name:'Error');}
  finally {busy=false;}
},600).unref();

await makeService('traffic',[
  endpoint('GET','/overview',ops,undefined,async()=>({
    priority:await db.list<Request>('priority',100),forecasts:await db.list('forecasts',50),decisions:await db.list('decisions',50),
    incidents:await db.list('incidents',50),controller:await db.get('control','LAB-X1')??{disabled:false},laboratory:true,
  })),
  endpoint('POST','/emergency','emergency',location.extend({ref:z.uuid(),vehicleId:id,expiresAt:instant,scenario:z.enum(['normal','timeout','reject']).default('normal')}).strict(),async(data,ctx)=>{
    const expires=Date.parse(data.expiresAt);
    if(expires<Date.now()||expires>Date.now()+120000||distanceM(data,points[0])>100) reject(422,'EMERGENCY_SCOPE','La emergencia no es vigente o no corresponde a la intersección simulada.');
    await db.transaction(tx=>request(tx,{id:data.ref,entityId:data.vehicleId,kind:'EMERGENCY',controller:'LAB-X1',state:'REQUESTED',
      reason:'Fuente de emergencia autenticada (laboratorio)',createdAt:iso(),expires,tries:0,scenario:data.scenario,correlationId:ctx.correlation,causationId:null}));
    return {id:data.ref,status:(await db.get<Request>('priority',data.ref))?.state??'NOT_REQUESTED'};
  }),
  endpoint('POST','/suspend',ops,z.strictObject({disabled:z.boolean(),reason:z.string().trim().min(8).max(200)}),async(data,ctx)=>db.transaction(async tx=>{
    await tx.lock('controller:LAB-X1');
    const result={...data,actor:role(ctx).id,at:iso()};
    await tx.put('control','LAB-X1',result);
    if(data.disabled) for(const item of (await tx.list<Request>('priority',100)).filter(row=>row.state==='REQUESTED')) {
      await tx.lock('priority:'+item.id);
      const latest=ensure(await tx.get<Request>('priority',item.id));
      if(latest.state==='REQUESTED') await transition(tx,latest,'CANCELLED',{reason:data.reason});
    }
    return result;
  })),
  endpoint('POST','/cancel',ops,z.strictObject({id:id,reason:z.string().trim().min(8).max(200)}),async(data)=>db.transaction(async tx=>{
    await tx.lock('priority:'+data.id);
    const item=ensure(await tx.get<Request>('priority',data.id));
    if(item.state!=='REQUESTED') reject(409,'NOT_CANCELLABLE','Solo se puede cancelar una solicitud sin enviar.');
    return transition(tx,item,'CANCELLED',{reason:data.reason});
  })),
]);
