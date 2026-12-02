import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {delayEligible,withinInterface} from '../dist/services/traffic/rules.js';

const base=process.env.UF_TEST_URL??'http://web:3000';
const pwd=process.env.UF_DEMO_PASSWORD??'UrbanFlow!2026';
const internal=process.env.UF_INTERNAL_SECRET??'urbanflow-lab-interservice-change-before-any-deployment';
const gps=process.env.UF_GPS_SECRET??'urbanflow-lab-gps-source-key';
const emergency=process.env.UF_EMERGENCY_SECRET??'urbanflow-lab-emergency-source-key';
const reader=process.env.UF_READER_SECRET??'urbanflow-lab-reader-key';
const waiting=ms=>new Promise(r=>setTimeout(r,ms));
const correlation='accept-'+randomUUID();
async function request(path,{data,cookie,source,key,method,from=base,inside=false,ok=200,cor=correlation}={}) {
  const prefix=inside?'':'/api/v1/';
  const response=await fetch(from+prefix+path,{method:method??(data===undefined?'GET':'POST'),headers:{
    'content-type':'application/json','x-correlation-id':cor,...(cookie?{cookie}:{}),...(source?{'x-uf-source':source}:{}),
    ...(key?{'idempotency-key':key}:{}),...(inside?{'x-uf-internal':internal}:{}),
  },body:data===undefined?undefined:JSON.stringify(data),signal:AbortSignal.timeout(23000)});
  const body=await response.json();
  assert.equal(response.status,ok,path+' '+JSON.stringify(body));
  return {body,cookie:response.headers.get('set-cookie')?.split(';')[0]};
}
const get=(path,cookie)=>request(path,{cookie}).then(r=>r.body);
const post=(path,cookie,data,opts={})=>request(path,{cookie,data,...opts}).then(r=>r.body);
const service=(name,path,data)=>request(path,{from:'http://'+name+':3000',data,inside:true}).then(r=>r.body);
const login=async handle=>(await request('identity/login',{data:{email:handle+'@urbanflow.test',password:pwd}})).cookie;
async function poll(description,callback,timeout=20000) {
  const start=Date.now();
  while(Date.now()-start<timeout) {
    const result=await callback();
    if(result) return result;
    await waiting(450);
  }
  throw Error('Tiempo agotado: '+description);
}
const log=(id,values={})=>console.log(JSON.stringify({id,...values}));

const routes=await post('routing/plan',null,{origin:'central',destination:'civico',criteria:'fastest'});
const alternative=routes.routes.find(r=>r.legs.map(x=>x.mode).join()==='bus,metro,scooter,walk');
assert.ok(alternative,'La red limpia debe ofrecer un recorrido de cuatro modos. Usa un estado de laboratorio inicial.');
for(const l of alternative.legs.slice(1)) assert.ok(alternative.legs.some(x=>x.to===l.from));
for(const criteria of ['cheapest','cleanest']) assert.ok((await post('routing/plan',null,{origin:'central',destination:'civico',criteria})).routes.length>0);
await post('routing/plan',null,{origin:'central',destination:'central',criteria:'fastest'},{ok:422});
log('AC-01',{alternatives:routes.routes.length,minutes:alternative.minutes,amount:alternative.price,co2:alternative.co2});
const user=await login('ciudadano');
const other=await login('viajero');
const driver=await login('conductor');
const traffic=await login('trafico');
const org=await login('proveedor');
const wrongOrg=await login('proveedor2');
const authority=await login('autoridad');
const unprivileged=await login('autoridad2');
const analyst=await login('analista');
const auditor=await login('auditor');
const finance=await login('finanzas');
const admin=await login('admin');
await poll('nueve servicios saludables',async()=> (await get('health',admin)).filter(s=>s.ready).length===9,65000);
const alternativeOther=(await post('routing/plan',null,{origin:'museo',destination:'civico',criteria:'fastest'})).routes.find(r=>r.legs.some(l=>l.mode==='scooter'));
assert.ok(alternativeOther);
const start={quoteId:alternative.quoteId,locationAllowed:true};
const op=randomUUID();
const [first,second]=await Promise.all([post('routing/start',user,start,{key:op}),post('routing/start',user,start,{key:op})]);
assert.equal(first.id,second.id);
const trip=await poll('viaje activo',async()=>{const {current}=await get('routing/trips',user);return current?.status==='ACTIVE'&&current;});
const tripOther=await post('routing/start',other,{quoteId:alternativeOther.quoteId,locationAllowed:false},{key:randomUUID()});
assert.equal(tripOther.status,'ACTIVE');
assert.equal(trip.estimated,alternative.reservation);
assert.equal((await get('payments/wallet',user)).available,10000-alternative.reservation);
await post('routing/location',user,{tripId:trip.id,position:{lat:-16.498,lon:-68.13},version:trip.version});
await post('routing/close',other,{tripId:trip.id},{ok:403});
await post('shared-mobility/damage',wrongOrg,{vehicleId:'SC-314',type:'brake',detail:'Reporte para verificar aislamiento',unsafe:true},{ok:403});
await request('audit-analytics/audit',{method:'PATCH',data:{},cookie:auditor,ok:405});
await request('audit-analytics/audit',{cookie:analyst,ok:403});
log('AC-12',{crossTrip:403,crossProvider:403,auditWrite:405,analystAudit:403});

const tariff=await get('payments/tariffs',authority);
const revised={baseVersion:tariff.current.version,amounts:{...tariff.current.amounts,bus:tariff.current.amounts.bus+45},
  discount:tariff.current.discount,transferMinutes:tariff.current.transferMinutes,effectiveAt:new Date().toISOString(),reason:'Ajuste de tarifa validado en el laboratorio'};
await post('payments/preview',unprivileged,revised,{ok:403});
const review=await post('payments/preview',authority,revised);
assert.equal(review.after-review.before,45);
const draft=await post('payments/draft',authority,revised);
const published=await post('payments/publish',authority,{draftId:draft.id});
assert.equal(published.version,tariff.current.version+1);
assert.equal((await get('routing/trips',user)).current.fareVersion,tariff.current.version);
assert.equal((await post('routing/plan',null,{origin:'central',destination:'civico',criteria:'fastest'})).fareVersion,published.version);
log('AC-11',{activeTripFare:trip.fareVersion,newFare:published.version,testDifference:review.after-review.before});

const {points}=await get('routing/catalog');
const central=points.find(p=>p.id==='central');
const museo=points.find(p=>p.id==='museo');
const [assigned]=await get('routing/assigned',driver);
await post('routing/service-state',driver,{serviceId:assigned.id,action:'start'});
const sample={observationId:randomUUID(),vehicleId:'bus-18',serviceId:assigned.id,lat:central.lat,lon:central.lon,observedAt:new Date().toISOString(),speed:4,occupancy:47};
await post('telemetry/ingest',null,sample,{ok:401});
const obs=await post('telemetry/ingest',null,sample,{source:gps});
assert.equal(obs.arrival,true);
assert.equal((await post('telemetry/ingest',null,sample,{source:gps})).duplicate,true);
const older={...sample,observationId:randomUUID(),observedAt:new Date(Date.parse(sample.observedAt)-1200).toISOString(),lon:sample.lon+.0001};
assert.equal((await post('telemetry/ingest',null,older,{source:gps})).latest,false);
await post('telemetry/ingest',null,{...sample,observationId:randomUUID(),vehicleId:'metro-2',serviceId:'metro-linea-2',lat:museo.lat,lon:museo.lon,speed:39,occupancy:50},{source:gps});
const projection=await get('telemetry/live');
assert.equal(projection.vehicles.find(v=>v.vehicleId==='bus-18').observationId,sample.observationId);
assert.equal(projection.arrivals.filter(a=>a.serviceId===assigned.id&&a.stopId==='central').length,1);
assert.ok(projection.arrivals.some(a=>a.serviceId==='metro-linea-2'));
log('AC-02',{vehicles:projection.vehicles.length,arrivals:projection.arrivals.length,outOfOrder:true});

assert.equal(delayEligible(300),false);
assert.equal(delayEligible(301),true);
const priority=await poll('prioridad por retraso',async()=>{
  const {priority}=await get('traffic/overview',traffic);
  return priority.find(p=>p.kind==='DELAY'&&['ACCEPTED','EXECUTING','COMPLETED'].includes(p.state));
},35000);
const em={ref:randomUUID(),vehicleId:'E-LAB-02',lat:central.lat,lon:central.lon,expiresAt:new Date(Date.now()+100000).toISOString(),scenario:'timeout'};
await post('traffic/emergency',null,em,{ok:401});
await post('traffic/emergency',null,em,{source:emergency});
const late=await poll('timeout del simulador',async()=>{
  const {priority}=await get('traffic/overview',traffic);
  return priority.find(p=>p.id===em.ref&&p.state==='TIMED_OUT');
},38000);
assert.equal(late.state,'TIMED_OUT');
assert.ok(priority.commandBytes<=256&&priority.responseBytes<=256);
assert.equal(withinInterface('ñ'.repeat(129)),false);
log('AC-04',{rule300:false,rule301:true,delay:priority.state,emergencyWithoutKey:401});
log('AC-05',{bytesCommand:priority.commandBytes,bytesReply:priority.responseBytes,timeout:late.state});

const prediction=await get('prediction/forecasts',traffic);
assert.ok(prediction.forecasts.some(p=>p.horizonMinutes===30));
assert.ok(prediction.model.mae<prediction.model.baselineMae);
log('AC-07',{version:prediction.model.version,training:prediction.model.training,evaluation:prediction.model.evaluation,mae:prediction.model.mae,baselineMae:prediction.model.baselineMae});
const rerouted=await poll('ruta automática de bus',async()=> (await get('traffic/overview',traffic)).decisions.find(d=>d.result==='APPLIED'&&d.entityId===assigned.id),25000);
assert.ok(rerouted.elapsedMs>=0&&rerouted.elapsedMs<10000,JSON.stringify(rerouted));
const [after]=await get('routing/assigned',driver);
assert.equal(after.version,assigned.version+1);
assert.ok(after.path.every(l=>l.mode==='bus'&&l.corridor!=='centro'));
const failure=await service('routing','/reroute',{decisionId:randomUUID(),serviceId:assigned.id,corridor:'norte',
  detectedAt:new Date().toISOString(),cause:'Prueba de escenario sin alternativa',modelVersion:prediction.model.version,correlationId:correlation,eventId:randomUUID(),expectedVersion:after.version});
assert.equal(failure.result,'NO_ALTERNATIVE');
log('AC-08',{elapsedMs:rerouted.elapsedMs,version:after.version,safeFallback:failure.result});
const received=await poll('aviso del conductor',async()=> (await get('notifications/inbox',driver)).items.find(n=>n.eventType==='BusRerouted'));
await post('notifications/read',driver,{id:received.id,ack:true});
const impacted=await poll('aviso dirigido al ciudadano afectado',async()=> (await get('notifications/inbox',user)).items.find(n=>n.eventType==='BusRerouted'));
assert.ok(impacted);
assert.equal((await get('notifications/inbox',other)).items.some(n=>n.eventType==='BusRerouted'),false);
log('AC-09',{driver:true,affected:true,unaffected:false,push:(await get('notifications/inbox',user)).pushAvailable});

for(const [index,channel] of [[0,'QR'],[1,'NFC']]) {
  const leg=alternative.legs[index];
  const ticket=await post('routing/reader-ticket',user,{tripId:trip.id,leg:leg.id,channel});
  const validation={credential:ticket.credential,channel,point:ticket.point};
  const result=await post('routing/reader-validate',null,validation,{source:reader});
  assert.equal(result.channel,channel);
  await post('routing/reader-validate',null,validation,{source:reader,ok:409});
}
const reserve=await Promise.all([
  post('shared-mobility/reserve',user,{vehicleId:'SC-314',tripId:trip.id}).then(value=>({ok:true,value}),error=>({ok:false,error})),
  request('shared-mobility/reserve',{cookie:other,data:{vehicleId:'SC-314',tripId:tripOther.id},ok:409}).then(()=>({ok:false}),()=>get('shared-mobility/fleet',other).then(values=>({ok:true,value:values.reservations.find(r=>r.vehicleId==='SC-314'&&r.state==='RESERVED')}))),
]);
assert.equal(reserve.filter(r=>r.ok).length,1);
const won=reserve[0].ok?user:other;
const reservation=reserve.find(r=>r.ok).value;
assert.ok(reservation);
await service('shared-mobility','/lab-device',{vehicleId:'SC-314',scenario:'timeout'});
const unknown=await post('shared-mobility/use',won,{reservationId:reservation.id,action:'UNLOCK'});
assert.equal(unknown.state,'UNKNOWN');
const unlocked=await post('shared-mobility/use',won,{reservationId:reservation.id,action:'CHECK'});
assert.equal(unlocked.state,'IN_USE');
await service('shared-mobility','/lab-device',{vehicleId:'SC-314',scenario:'normal'});
const returned=await post('shared-mobility/use',won,{reservationId:reservation.id,action:'LOCK',station:'rio'});
assert.equal(returned.state,'RETURNED');
const issue=await post('shared-mobility/damage',org,{vehicleId:'SC-314',type:'wheel',detail:'Rueda deformada durante la inspección',unsafe:true});
assert.ok(issue.id);
const fleet=await get('shared-mobility/provider-fleet',org);
assert.equal(fleet.vehicles.find(v=>v.id==='SC-314').state,'MAINTENANCE');
log('AC-06',{winner:won===user?'citizen':'other-citizen',stateUnknown:unknown.state,physical:returned.state,damage:true});
await poll('acreditación del tramo compartido',async()=>!(await get('routing/trips',won)).current.sharedPermit);
const walk=alternative.legs.at(-1);
await post('routing/validate',user,{tripId:trip.id,leg:walk.id});
const walletStart=(await get('payments/wallet',user)).available;
await service('routing','/lab-uncertain',{tripId:trip.id});
const closed=await post('routing/close',user,{tripId:trip.id});
assert.equal(closed.status,'CLOSED_PAYMENT_PENDING');
assert.equal(closed.locationAllowed,false);
await post('routing/location',user,{tripId:trip.id,position:{lat:-16.498,lon:-68.13},version:trip.version},{ok:409});
assert.equal((await get('payments/wallet',user)).available,walletStart);
const reconciled=await post('payments/reconcile',finance,{tripId:trip.id,reason:'Se comprobó la referencia en la entidad emulada'});
assert.equal(reconciled.state,'SETTLED');
const completed=await poll('recibo persistido',async()=> (await get('routing/trips',user)).history.find(t=>t.id===trip.id&&t.status==='COMPLETED'));
assert.equal(completed.verified.filter(v=>v.channel==='QR').length,1);
assert.equal(completed.verified.filter(v=>v.channel==='NFC').length,1);
assert.equal(completed.verified.filter(v=>v.channel==='APP').length,1);
assert.equal((await post('routing/close',user,{tripId:trip.id})).receipt,completed.receipt);
assert.equal((await get('payments/wallet',user)).available,10000-completed.actual);
await post('routing/close',other,{tripId:tripOther.id});
log('AC-03',{receipt:completed.receipt,charged:completed.actual,validated:completed.verified.map(v=>v.channel),duplicateCharge:0});
log('AC-13',{closedWhilePending:closed.status,lateLocation:409,trajectoryInHistory:false});

const indicators=await poll('proyección KPI',async()=>{
  const data=await get('audit-analytics/indicators',analyst);
  return data.flow>=2&&data.punctuality!==null&&data.occupancy!==null&&data;
});
assert.equal(indicators.coverage.arrivals,indicators.flow);
log('AC-10',{flow:indicators.flow,punctuality:indicators.punctuality,occupancy:indicators.occupancy,coverage:indicators.coverage});
const integrity=await get('audit-analytics/integrity',auditor);
assert.equal(integrity.valid,true);
const report=await post('audit-analytics/export',auditor,{});
assert.ok(report.rows.some(row=>row.entry.eventType==='BusRerouted'));
assert.ok(report.rows.some(row=>row.entry.eventType==='TariffVersionPublished'));
assert.ok(report.verification.valid);
const reconciliation=await get('audit-analytics/reconciliation',auditor);
assert.equal(reconciliation.missing.length,0);
log('AC-11/12-export',{records:report.total,head:integrity.head,checked:reconciliation.checked,reconciliationMissing:0});
console.log(JSON.stringify({result:'passed',correlation}));
