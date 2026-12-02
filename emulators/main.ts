import {DatabaseSync} from 'node:sqlite';
import {z} from 'zod';
import {id,money} from '../packages/contracts/index.js';
import {endpoint,makeService,reject} from '../packages/platform/http.js';

const db=new DatabaseSync(process.env.EMULATOR_DB??':memory:');
db.exec("PRAGMA journal_mode=WAL; CREATE TABLE IF NOT EXISTS effects (id TEXT PRIMARY KEY, value TEXT NOT NULL); CREATE TABLE IF NOT EXISTS locks (id TEXT PRIMARY KEY, locked INTEGER NOT NULL);");
const lookup=db.prepare('SELECT value FROM effects WHERE id=?');
const insert=db.prepare('INSERT INTO effects(id,value) VALUES(?,?)');
function effect<T>(key:string,work:()=>T):T {
  db.exec('BEGIN IMMEDIATE');
  try {
    const row=lookup.get(key);
    const result=row?JSON.parse(String(row.value)) as T:work();
    if(!row) insert.run(key,JSON.stringify(result));
    db.exec('COMMIT');
    return result;
  } catch(error) {
    db.exec('ROLLBACK');
    throw error;
  }
}
const sleep=(ms:number)=>new Promise(resolve=>setTimeout(resolve,ms));
const restricted=z.strictObject({ref:id,request:z.enum(['PRIORITY','STATUS']),controller:z.literal('LAB-X1'),kind:z.enum(['DELAY','EMERGENCY']),expires:z.number().int()});
await makeService('emulator',[
  endpoint('POST','/signal-lab','internal',z.strictObject({message:z.string().max(256),scenario:z.enum(['normal','timeout','reject']).default('normal')}),async(data)=>{
    if(Buffer.byteLength(data.message)>256) reject(422,'MESSAGE_TOO_LONG','Mensaje de laboratorio superior a 256 bytes.');
    let decoded:unknown;
    try {decoded=JSON.parse(data.message);} catch {return reject(422,'INVALID_MESSAGE','Mensaje de laboratorio inválido.');}
    const request=restricted.parse(decoded);
    if(data.scenario==='timeout'&&request.request==='PRIORITY') await sleep(2400);
    const result=effect('signal:'+request.ref,()=>({ref:request.ref,controller:'LAB-X1',result:request.expires<Date.now()||data.scenario==='reject'?'REJECTED':'ACCEPTED',cycle:'LOCAL_SAFE',acceptedAt:Date.now()}));
    const message=JSON.stringify(request.request==='STATUS'&&result.result==='ACCEPTED'&&Date.now()-result.acceptedAt>=15000?{...result,result:'COMPLETED'}:result);
    if(Buffer.byteLength(message)>256) reject(422,'MESSAGE_TOO_LONG','Respuesta de laboratorio superior a 256 bytes.');
    return {message};
  }),
  endpoint('POST','/device','internal',z.strictObject({ref:id,device:id,command:z.enum(['LOCK','UNLOCK','STATUS','VERIFY']),scenario:z.enum(['normal','timeout','reject']).default('normal')}),async data=>{
    const select=db.prepare('SELECT locked FROM locks WHERE id=?');
    if(data.command==='STATUS') return {ref:data.ref,device:data.device,result:'CONFIRMED',locked:select.get(data.device)?.locked!==0};
    if(data.command==='VERIFY') {
      const result=effect('device:'+data.ref,()=>{
        if(data.scenario==='reject') return {ref:data.ref,device:data.device,result:'REJECTED',locked:false};
        db.prepare('INSERT INTO locks(id,locked) VALUES(?,?) ON CONFLICT(id) DO UPDATE SET locked=excluded.locked').run(data.device,1);
        return {ref:data.ref,device:data.device,result:'CONFIRMED',locked:true,battery:95,verifiedAt:new Date().toISOString()};
      });
      if(data.scenario==='timeout') await sleep(5200);
      return result;
    }
    const result=effect('device:'+data.ref,()=>{
      if(data.scenario==='reject') return {ref:data.ref,device:data.device,result:'REJECTED',locked:select.get(data.device)?.locked!==0};
      db.prepare('INSERT INTO locks(id,locked) VALUES(?,?) ON CONFLICT(id) DO UPDATE SET locked=excluded.locked').run(data.device,data.command==='LOCK'?1:0);
      return {ref:data.ref,device:data.device,result:'CONFIRMED',locked:data.command==='LOCK'};
    });
    if(data.scenario==='timeout') await sleep(5200);
    return result;
  }),
  endpoint('POST','/financial','internal',z.strictObject({ref:id,amount:money,currency:z.literal('BOB'),action:z.enum(['HOLD','CAPTURE','RELEASE','TOPUP']),scenario:z.enum(['normal','uncertain']).default('normal')}),async data=>{
    const result=effect('finance:'+data.ref,()=>({ref:data.ref,amount:data.amount,currency:data.currency,result:'CONFIRMED',reference:'LAB-'+data.ref}));
    if(data.scenario==='uncertain') await sleep(5200);
    return result;
  }),
  endpoint('POST','/financial-status','internal',z.strictObject({ref:id}),async data=>{
    const row=lookup.get('finance:'+data.ref);
    return row?JSON.parse(String(row.value)):{ref:data.ref,result:'PENDING'};
  }),
]);
