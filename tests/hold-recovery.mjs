import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';

const host=process.env.UF_TEST_URL??'http://localhost:4173';
const password=process.env.UF_DEMO_PASSWORD??'UrbanFlow!2026';
const [phase,tripId,balance]=process.argv.slice(2);
async function request(path,data,cookie) {
  const r=await fetch(host+'/api/v1/'+path,{method:data===undefined?'GET':'POST',headers:{'content-type':'application/json',
    'idempotency-key':randomUUID(),...(cookie?{cookie}:{})},body:data===undefined?undefined:JSON.stringify(data)});
  const body=await r.json();
  assert.ok(r.ok,JSON.stringify(body));
  return {body,cookie:r.headers.get('set-cookie')?.split(';')[0]};
}
const {cookie}=await request('identity/login',{email:'viajero@urbanflow.test',password});
if(phase==='close') {
  const {body:wallet}=await request('payments/wallet',undefined,cookie);
  const {body:available}=await request('routing/plan',{origin:'museo',destination:'plaza',criteria:'fastest'},cookie);
  const plan=available.routes.find(route=>route.legs[0].mode==='metro');
  assert.ok(plan);
  const {body:trip}=await request('routing/start',{quoteId:plan.quoteId,locationAllowed:false},cookie);
  assert.equal(trip.status,'PENDING_PAYMENT');
  const {body:closed}=await request('routing/close',{tripId:trip.id},cookie);
  assert.equal(closed.status,'CLOSED_PAYMENT_PENDING');
  assert.equal(closed.locationAllowed,false);
  console.log(JSON.stringify({tripId:trip.id,balance:wallet.available,first:trip.status,closed:closed.status}));
} else if(phase==='confirm') {
  for(let i=0;i<55;i++) {
    const {body}=await request('routing/trips',undefined,cookie);
    const closed=body.history.find(trip=>trip.id===tripId);
    if(closed?.status==='CANCELLED') {
      const {body:wallet}=await request('payments/wallet',undefined,cookie);
      assert.equal(wallet.available,Number(balance));
      assert.equal(closed.actual,0);
      console.log(JSON.stringify({id:'AC-03-cancel',status:closed.status,funds:closed.funds,restoredBalance:wallet.available,charge:0}));
      process.exit(0);
    }
    await new Promise(resolve=>setTimeout(resolve,450));
  }
  throw Error('No se confirmó la liberación de fondos.');
} else {
  throw Error('Indica close o confirm.');
}
