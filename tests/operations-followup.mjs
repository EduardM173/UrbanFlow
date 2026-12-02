import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';

const host=process.env.UF_TEST_URL??'http://localhost:4173';
const pwd=process.env.UF_DEMO_PASSWORD??'UrbanFlow!2026';
async function request(path,{cookie,data}={}) {
  const response=await fetch(host+'/api/v1/'+path,{
    method:data===undefined?'GET':'POST',headers:{'content-type':'application/json','idempotency-key':randomUUID(),...(cookie?{cookie}:{})},
    body:data===undefined?undefined:JSON.stringify(data),signal:AbortSignal.timeout(9000),
  });
  const body=await response.json();
  assert.ok(response.ok,JSON.stringify(body));
  return {body,cookie:response.headers.get('set-cookie')?.split(';')[0]};
}
async function login(name) {
  return (await request('identity/login',{data:{email:name+'@urbanflow.test',password:pwd}})).cookie;
}
async function poll(action) {
  for(let i=0;i<50;i++) {
    const ready=await action();
    if(ready) return ready;
    await new Promise(resolve=>setTimeout(resolve,450));
  }
  throw Error('Estado esperado sin confirmación.');
}
const analyst=await login('analista');
const {body:summary}=await request('audit-analytics/indicators',{cookie:analyst});
assert.equal(summary.granularity,'hour');
assert.ok(summary.trend.length>0);
assert.ok(summary.trend.every((record,i)=>i===0||record.start>summary.trend[i-1].start));
const {body:previous}=await request('audit-analytics/indicators?'+new URLSearchParams({
  from:new Date(Date.parse(summary.range.from)-(Date.parse(summary.range.to)-Date.parse(summary.range.from))).toISOString(),to:summary.range.from,
}),{cookie:analyst});
assert.equal(previous.range.to,summary.range.from);
console.log(JSON.stringify({id:'AC-10-series',buckets:summary.trend.length,comparisonEnd:previous.range.to,currentStart:summary.range.from}));

const citizen=await login('ciudadano');
const provider=await login('proveedor');
const {body:inventory}=await request('shared-mobility/fleet',{cookie:citizen});
const vehicle=inventory.vehicles.find(v=>v.station==='plaza'&&v.mode==='scooter'&&v.state==='AVAILABLE');
assert.ok(vehicle,'La prueba necesita una unidad del laboratorio en Plaza Metropolitana.');
const {body:plan}=await request('routing/plan',{data:{origin:'plaza',destination:'rio',criteria:'fastest',modes:['scooter']}});
const {body:trip}=await request('routing/start',{cookie:citizen,data:{quoteId:plan.routes[0].quoteId,locationAllowed:false}});
assert.equal(trip.status,'ACTIVE');
const {body:res}=await request('shared-mobility/reserve',{cookie:citizen,data:{tripId:trip.id,vehicleId:vehicle.id}});
const {body:use}=await request('shared-mobility/use',{cookie:citizen,data:{reservationId:res.id,action:'UNLOCK'}});
assert.equal(use.state,'IN_USE');
await request('shared-mobility/damage',{cookie:provider,data:{vehicleId:vehicle.id,type:'brake',detail:'Freno delantero requiere inspección inmediata',unsafe:true}});
const notice=await poll(async()=> (await request('notifications/inbox',{cookie:citizen})).body.items.find(n=>n.eventType==='SharedVehicleDamageReported'&&n.tripId===trip.id));
const {body:stillUsing}=await request('shared-mobility/fleet',{cookie:citizen});
assert.equal(stillUsing.reservations.find(r=>r.id===res.id).state,'IN_USE');
await request('shared-mobility/use',{cookie:citizen,data:{reservationId:res.id,action:'LOCK',station:'rio'}});
await poll(async()=>!(await request('routing/trips',{cookie:citizen})).body.current?.sharedPermit);
const {body:repaired}=await request('shared-mobility/maintenance',{cookie:provider,data:{vehicleId:vehicle.id,action:'repair',reason:'Inspección del freno y bloqueo del dispositivo confirmados'}});
assert.equal(repaired.state,'AVAILABLE');
const {body:records}=await request('shared-mobility/provider-fleet',{cookie:provider});
assert.equal(records.incidents.find(r=>r.vehicleId===vehicle.id).open,false);
await request('routing/close',{cookie:citizen,data:{tripId:trip.id}});
console.log(JSON.stringify({id:'AC-06-damage-active',notice:notice.eventType,deviceRemainedUnlockedUntilReturn:true,repair:repaired.state,closedIncident:true}));
