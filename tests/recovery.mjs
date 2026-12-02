import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {Kafka,logLevel} from 'kafkajs';
import {envelope,topic} from '../dist/packages/contracts/index.js';

const mode=process.argv[2];
const base=process.env.UF_TEST_URL??'http://web:3000';
const password=process.env.UF_DEMO_PASSWORD??'UrbanFlow!2026';
const key=process.env.UF_GPS_SECRET??'urbanflow-lab-gps-source-key';
const ref=process.argv[3];
const sleep=ms=>new Promise(resolve=>setTimeout(resolve,ms));
async function wait(description,fn) {
  for(let i=0;i<125;i++) {
    const value=await fn();
    if(value) return value;
    await sleep(400);
  }
  throw Error('Tiempo agotado: '+description);
}
async function req(path,{cookie,data,...headers}={}) {
  const r=await fetch(base+'/api/v1/'+path,{method:data===undefined?'GET':'POST', headers:{
    'content-type':'application/json',...(cookie?{cookie}:{}),...headers,
  },body:data===undefined?undefined:JSON.stringify(data),signal:AbortSignal.timeout(7000)});
  const body=await r.json();
  assert.ok(r.ok,path+' '+JSON.stringify(body));
  return {body,cookie:r.headers.get('set-cookie')?.split(';')[0]};
}
const adminLogin=(await req('identity/login',{data:{email:'auditor@urbanflow.test',password}})).cookie;
const k=new Kafka({brokers:(process.env.KAFKA_BROKERS??'broker:9092').split(','),clientId:'urbanflow-recovery-tests',logLevel:logLevel.ERROR});
if(mode==='offline') {
  assert.ok(ref);
  const sample={observationId:ref,vehicleId:'metro-2',serviceId:'metro-linea-2',lat:-16.49316,lon:-68.13910,speed:38,occupancy:49,observedAt:new Date().toISOString()};
  const result=await req('telemetry/ingest',{data:sample,'x-uf-source':key,'x-correlation-id':ref});
  assert.equal(result.body.latest,true);
  console.log(JSON.stringify({test:'outbox-durable-with-broker-stopped',ref,latest:result.body.latest}));
} else if(mode==='verify') {
  assert.ok(ref);
  const endpoint='http://audit-analytics:3000/pipeline-evidence?correlation='+ref;
  const projected=await wait('proyección recuperada tras reiniciar Redpanda',async()=>{
    const r=await fetch(endpoint,{headers:{'x-uf-internal':process.env.UF_INTERNAL_SECRET??'urbanflow-lab-interservice-change-before-any-deployment'}});
    const rows=await r.json();
    return rows.length===1&&rows[0];
  });
  const consumer=k.consumer({groupId:'urbanflow-accept-read-'+randomUUID()});
  await consumer.connect();
  let original;
  try {
    await consumer.subscribe({topic,fromBeginning:true});
    await consumer.run({eachMessage:async({message})=>{
      const event=JSON.parse(message.value.toString());
      if(event.correlationId===ref&&event.eventType==='VehiclePositionUpdated') original=envelope.parse(event);
    }});
    await wait('evento original en Redpanda',()=>original);
  } finally { await consumer.disconnect(); }
  const producer=k.producer();
  await producer.connect();
  const duplicateRef=randomUUID();
  const negative={eventId:randomUUID(),eventType:'TrafficAnomalyDetected',schemaVersion:1,occurredAt:new Date().toISOString(),producer:'lab-recovery-test',
    correlationId:duplicateRef,causationId:null,key:'norte',payload:{corridor:'norte',detectedAt:new Date().toISOString(),modelVersion:'acceptance-fixture',score:.94,
      reason:'Anomalía de laboratorio en el único camino habilitado del servicio desviado'}};
  try {
    const output=await producer.send({topic,messages:[{key:original.key,value:JSON.stringify(original)},{key:negative.key,value:JSON.stringify(envelope.parse(negative))}]});
    assert.ok(output.some(result=>result.errorCode===0));
    const failure=await wait('auditoría de caso sin alternativa',async()=>{
      const r=await req('audit-analytics/case?correlation='+duplicateRef,{cookie:adminLogin});
      return r.body.rows.find(row=>row.entry.eventType==='RerouteFailed');
    });
    assert.equal(failure.entry.result,'NO_ALTERNATIVE');
    const final=await fetch(endpoint,{headers:{'x-uf-internal':process.env.UF_INTERNAL_SECRET??'urbanflow-lab-interservice-change-before-any-deployment'}}).then(r=>r.json());
    assert.equal(final.length,1);
    const check=await req('audit-analytics/integrity',{cookie:adminLogin});
    assert.equal(check.body.valid,true);
    console.log(JSON.stringify({id:'AC-14/16',ref,projectionRecovered:projected.id,duplicateProjectionCount:final.length,negativeDecision:failure.entry.result,auditIntegrity:check.body.valid}));
  } finally {await producer.disconnect();}
} else {
  throw Error('Indica offline o verify con una referencia de observación.');
}
