import {Kafka, logLevel, Partitioners, type Producer} from 'kafkajs';
import {envelope,topic,deadLetterTopic,type Envelope} from '../contracts/index.js';
import {Store,type StoreView} from './store.js';
const pause=(ms:number)=>new Promise<void>(resolve=>setTimeout(resolve,ms));
export const kafka=(name:string)=>new Kafka({clientId:'urbanflow-'+name,brokers:(process.env.KAFKA_BROKERS??'broker:9092').split(','),logLevel:logLevel.ERROR});
export async function connectProducer(name:string) {
  const client=kafka(name);
  const admin=client.admin();
  await admin.connect();
  try {
    const existing=new Set(await admin.listTopics());
    const topics=[{topic,numPartitions:6},{topic:deadLetterTopic,numPartitions:3}].filter(item=>!existing.has(item.topic));
    if(topics.length) await admin.createTopics({waitForLeaders:true,topics});
  } finally {
    await admin.disconnect();
  }
  const producer=client.producer({createPartitioner:Partitioners.DefaultPartitioner,idempotent:true,maxInFlightRequests:1});
  await producer.connect();
  return producer;
}
async function drain(db:Store,producer:Producer) {
  return db.transaction(async tx=>{
    await tx.lock('uf-outbox-publisher');
    const batch=await tx.sql.query<{seq:bigint;envelope:Envelope}>('SELECT seq,envelope FROM uf_outbox WHERE sent_at IS NULL ORDER BY seq LIMIT 100');
    if(!batch.length) return;
    await producer.send({topic,timeout:5000,messages:batch.map(({envelope})=>({key:envelope.key,value:JSON.stringify(envelope)}))});
    await tx.sql.exec('UPDATE uf_outbox SET sent_at=now() WHERE event_id IN (SELECT jsonb_array_elements_text($1::jsonb)::uuid)',[JSON.stringify(batch.map(item=>item.envelope.eventId))]);
  });
}
export async function listen(name:string,producer:Producer,fn:(event:Envelope)=>Promise<void>,fromBeginning=true,types?:ReadonlySet<string>) {
  const consumer=kafka(name).consumer({groupId:'urbanflow-'+name+'-v1',allowAutoTopicCreation:false});
  await consumer.connect();
  await consumer.subscribe({topic,fromBeginning});
  await consumer.run({eachMessage:async ({partition,message,heartbeat})=>{
    const parsed=envelope.safeParse(parse(message.value?.toString()??''));
    if(parsed.success && types && !types.has(parsed.data.eventType)) return;
    if(parsed.success) {
      for(let attempt=1;attempt<=3;attempt++) {
        try {
          await fn(parsed.data);
          return;
        } catch(error) {
          console.error('consumer retry',name,parsed.data.eventId,attempt,error instanceof Error?error.name:'Error');
          await heartbeat();
          await pause(attempt*250);
        }
      }
    }
    await producer.send({topic:deadLetterTopic,messages:[{
      key:name+':'+partition+':'+message.offset,
      value:JSON.stringify({consumer:name,partition,offset:message.offset,reason:parsed.success?'RETRIES_EXHAUSTED':'INVALID_ENVELOPE',event:parsed.success?parsed.data:null}),
    }]});
  }});
  return consumer;
}
function parse(value:string):unknown {
  try { return JSON.parse(value); } catch { return null; }
}
export async function runBus(name:string,db:Store,handlers?:Partial<Record<Envelope['eventType'],(tx:StoreView,event:Envelope)=>Promise<void>>>) {
  const producer=await connectProducer(name);
  let busy=false;
  const timer=setInterval(async ()=>{
    if(busy) return;
    busy=true;
    try { await drain(db,producer); }
    catch(error) {console.error('outbox retry',name,error instanceof Error?error.name:'Error'); await pause(1000);}
    finally {busy=false;}
  },200);
  const consumer=handlers?await listen(name,producer,event=>db.consume(event,handlers[event.eventType]!),true,new Set(Object.keys(handlers))):undefined;
  return async ()=>{clearInterval(timer); await consumer?.disconnect(); await producer.disconnect();};
}
