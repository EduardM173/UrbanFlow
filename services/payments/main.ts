import {randomUUID} from 'node:crypto';
import {z} from 'zod';
import {defaultFare,fareValues,id,instant,legPrice,modes,money,type Fare} from '../../packages/contracts/index.js';
import {call,endpoint,ensure,has,makeService,reject,role} from '../../packages/platform/http.js';
import {Store,iso,type StoreView} from '../../packages/platform/store.js';
import {runBus} from '../../packages/platform/broker.js';
import {topupEndpoints,walletSummary} from './topup.js';

const db=new Store('payments');
type Payment={tripId:string; owner:string; amount:number; captured:number; currency:'BOB'; state:string; fareVersion:number; reference?:string; updatedAt:string};
type Wallet={owner:string;available:number};
type FinancialProof={ref:string;amount:number;currency:string;result:string;reference:string};
const settlement=z.strictObject({tripId:id,amount:money,scenario:z.enum(['normal','uncertain']).default('normal')});
const authority=['authority'] as const;
const moneyFields=z.strictObject({baseVersion:z.number().int().positive(),amounts:fareValues,discount:money,
  transferMinutes:z.number().int().min(0).max(180),effectiveAt:instant,reason:z.string().trim().min(8).max(300)});
const listVersions=()=>db.list<Fare>('fares');
async function currentFare(store:StoreView=db) {
  const items=await store.list<Fare>('fares');
  return items.filter(f=>f.status!=='DRAFT'&&Date.parse(f.effectiveAt)<=Date.now()).sort((a,b)=>b.version-a.version)[0]??defaultFare;
}
function fareState(fare:Fare,active:number) {
  return {...fare,status:fare.status==='DRAFT'?'DRAFT':fare.version===active?'ACTIVE':Date.parse(fare.effectiveAt)>Date.now()?'SCHEDULED':'SUPERSEDED'};
}
const ledger=(tx:StoreView,payment:Payment,step:string,amount:number)=>tx.seed('ledger',payment.tripId+':'+step,{
  tripId:payment.tripId,type:step,amount,currency:'BOB',at:iso(),reference:payment.reference??null,
});
async function proof(ref:string,amount:number,action:'HOLD'|'CAPTURE'|'RELEASE',scenario?:string) {
  try {
    return await call<FinancialProof>('emulator','/financial',{ref,amount,action,scenario,currency:'BOB'});
  } catch {return null;}
}
function confirm(data:FinancialProof|null,ref:string,amount:number) {
  return data?.result==='CONFIRMED'&&data.ref===ref&&data.amount===amount&&data.currency==='BOB'&&Boolean(data.reference);
}
async function wallet(tx:StoreView,owner:string) {
  await tx.lock('wallet:'+owner);
  return (await tx.get<Wallet>('wallets',owner))??{owner,available:10000};
}
async function complete(tx:StoreView,p:Payment,amount:number,result:FinancialProof) {
  const w=await wallet(tx,p.owner);
  w.available+=p.amount-amount;
  await tx.put('wallets',p.owner,w);
  const completed={...p,captured:amount,state:amount===0?'RELEASED':'SETTLED',reference:result.reference,updatedAt:iso()};
  await tx.put('payments',p.tripId,completed);
  await ledger(tx,completed,amount===0?'RELEASED':'CAPTURED',amount===0?p.amount:amount);
  if(amount>0&&p.amount>amount) await ledger(tx,completed,'EXCESS_RELEASED',p.amount-amount);
  await tx.emit('PaymentSettled',p.tripId,{tripId:p.tripId,amount,currency:'BOB',state:completed.state,reference:result.reference,fareVersion:p.fareVersion});
  return completed;
}
await db.init();
await db.seed('fares',defaultFare.id,defaultFare);
const activate=async()=>db.transaction(async tx=>{
  await tx.lock('tariffs');
  const active=await currentFare(tx);
  if(await tx.get('fare-activation',active.id)) return;
  await tx.put('fare-activation',active.id,{at:iso()});
  await tx.emit('TariffVersionActivated',active.id,{version:active.version,entityId:active.id,actorId:active.actor,reason:active.reason,result:'ACTIVE',after:active},active.id);
});
setInterval(()=>void activate().catch(error=>console.error('activation',error.name)),3500).unref();
await runBus('payments',db);
await makeService('payments',[
  endpoint('GET','/current-fare','internal',undefined,async()=>fareState(await currentFare(),(await currentFare()).version)),
  endpoint('GET','/publication-evidence','internal',undefined,async()=> (await listVersions()).filter(item=>item.version>1).map(({id,version})=>({id,version}))),
  endpoint('GET','/tariffs',['authority','auditor'],undefined,async()=>{
    const active=await currentFare();
    return {current:fareState(active,active.version),versions:(await listVersions()).filter(f=>f.status!=='DRAFT').map(f=>fareState(f,active.version)),
       drafts:(await db.list<Fare>('drafts')).filter(f=>f.status==='DRAFT')};
  }),
  endpoint('POST','/preview',authority,moneyFields,async(data,ctx)=>{
    has(ctx,'tariff.publish');
    const current=await currentFare();
    const sample=['bus','metro','scooter','walk'] as const;
    const total=(fare:Fare)=>sample.map((m,i)=>legPrice(fare,m,sample[i-1],10)).reduce((a,b)=>a+b,0);
    return {before:total(current),after:total({...current,...data}),currentVersion:current.version,currency:'BOB',sample};
  }),
  endpoint('POST','/draft',authority,moneyFields,async(data,ctx)=>{
    has(ctx,'tariff.publish');
    return db.transaction(async tx=>{
      const draftId='draft-'+role(ctx).id+'-'+ctx.key;
      await tx.lock(draftId);
      const existing=await tx.get<Fare>('drafts',draftId);
      if(existing) return existing;
      const draft:Fare={...data,id:draftId,version:data.baseVersion+1,actor:role(ctx).id,status:'DRAFT',currency:'BOB'};
      await tx.put('drafts',draftId,draft);
      return draft;
    });
  }),
  endpoint('POST','/publish',authority,z.strictObject({draftId:id}),async(data,ctx)=>{
    has(ctx,'tariff.publish');
    return db.transaction(async tx=>{
      await tx.lock('tariffs');
      const draft=ensure(await tx.get<Fare>('drafts',data.draftId));
      const saved=await tx.get<Fare>('published-drafts',draft.id);
      if(saved) return fareState(saved,(await currentFare(tx)).version);
      const before=await currentFare(tx);
      const versions=await tx.list<Fare>('fares');
      const last=Math.max(...versions.map(version=>version.version));
      if(last!==draft.baseVersion||draft.baseVersion!==before.version) reject(409,'FARE_VERSION','La versión de referencia cambió o existe una versión programada. Actualiza y revisa los importes.');
      const date=Date.parse(draft.effectiveAt);
      if(date<Date.now()-300000) reject(422,'INVALID_EFFECTIVE_DATE','La vigencia debe ser actual o futura.');
      const published:Fare={...draft,id:'fare-'+(last+1),actor:role(ctx).id,version:last+1,status:date>Date.now()?'SCHEDULED':'ACTIVE'};
      await tx.put('fares',published.id,published);
      await tx.put('drafts',draft.id,{...draft,status:'PUBLISHED'});
      await tx.put('published-drafts',draft.id,published);
      await tx.emit('TariffVersionPublished',published.id,{entityId:published.id,actorId:role(ctx).id,actorType:'HUMAN',before,after:published,
        reason:published.reason,result:published.status,tariffVersion:published.version},published.id);
      return published;
    });
  }),
  endpoint('POST','/authorize','internal',z.strictObject({tripId:id,owner:id,amount:money,fareVersion:z.number().int().positive()}),async(data)=>{
    const p=await db.transaction(async tx=>{
      await tx.lock('payment:'+data.tripId);
      const existing=await tx.get<Payment>('payments',data.tripId);
      if(existing) return existing;
      const w=await wallet(tx,data.owner);
      const state=w.available<data.amount?'DECLINED':'HOLD_PENDING';
      const item:Payment={...data,currency:'BOB',captured:0,state,updatedAt:iso()};
      if(state==='HOLD_PENDING') {
        w.available-=data.amount;
        await tx.put('wallets',data.owner,w);
        await ledger(tx,item,'HOLD_REQUESTED',data.amount);
      } else {
        await tx.emit('PaymentAuthorizationFailed',data.tripId,{tripId:data.tripId,reason:'INSUFFICIENT_BALANCE'});
      }
      await tx.put('payments',data.tripId,item);
      return item;
    });
    if(p.state!=='HOLD_PENDING') return p;
    const ref='hold-'+p.tripId;
    const result=await proof(ref,p.amount,'HOLD');
    if(!confirm(result,ref,p.amount)) return p;
    return db.transaction(async tx=>{
      await tx.lock('payment:'+p.tripId);
      const latest=ensure(await tx.get<Payment>('payments',p.tripId));
      if(latest.state!=='HOLD_PENDING') return latest;
      const updated={...latest,state:'AUTHORIZED',reference:result!.reference,updatedAt:iso()};
      await tx.put('payments',p.tripId,updated);
      await ledger(tx,updated,'RESERVED',p.amount);
      await tx.emit('PaymentAuthorized',p.tripId,{tripId:p.tripId,amount:p.amount,currency:'BOB',reference:result!.reference});
      return updated;
    });
  }),
  endpoint('POST','/settle','internal',settlement,async data=>{
    const p=await db.transaction(async tx=>{
      await tx.lock('payment:'+data.tripId);
      const payment=ensure(await tx.get<Payment>('payments',data.tripId));
      if(payment.state!=='AUTHORIZED') return payment;
      if(data.amount>payment.amount) reject(409,'RESERVATION_LIMIT','El importe excede los fondos autorizados.');
      const pending={...payment,captured:data.amount,state:'RECONCILIATION',updatedAt:iso()};
      await tx.put('payments',data.tripId,pending);
      await ledger(tx,pending,'SETTLEMENT_REQUESTED',data.amount);
      return pending;
    });
    if(p.state!=='RECONCILIATION') return p;
    if(p.captured!==data.amount) reject(409,'SETTLEMENT_CONFLICT','Existe otra liquidación para esta referencia.');
    const ref='settle-'+data.tripId;
    const result=await proof(ref,data.amount,data.amount===0?'RELEASE':'CAPTURE',data.scenario);
    return db.transaction(async tx=>{
      await tx.lock('payment:'+data.tripId);
      const latest=ensure(await tx.get<Payment>('payments',data.tripId));
      if(latest.state!=='RECONCILIATION') return latest;
      if(confirm(result,ref,data.amount)) return complete(tx,latest,data.amount,result!);
      if(!await tx.get('finance-uncertain',data.tripId)) {
        await tx.put('finance-uncertain',data.tripId,{at:iso()});
        await tx.emit('PaymentSettlementFailed',data.tripId,{tripId:data.tripId,state:'RECONCILIATION',reason:'UNCONFIRMED'});
      }
      return latest;
    });
  }),
  endpoint('POST','/payment-status','internal',z.strictObject({tripId:id}),async data=>{
    const payment=await db.get<Payment>('payments',data.tripId);
    return payment??{state:'MISSING'};
  }),
  endpoint('POST','/cancel-authorization','internal',z.strictObject({tripId:id,owner:id,fareVersion:z.number().int().positive()}),async data=>{
    const p=await db.transaction(async tx=>{
      await tx.lock('payment:'+data.tripId);
      const prior=await tx.get<Payment>('payments',data.tripId);
      if(prior?.state==='RECONCILIATION'||prior?.state==='RELEASED') return prior;
      if(prior?.state==='SETTLED') reject(409,'ALREADY_SETTLED','La operación ya fue liquidada.');
      if(!prior||prior.state==='DECLINED') {
        const item:Payment={...data,currency:'BOB',amount:0,captured:0,state:'RELEASED',updatedAt:iso()};
        await tx.put('payments',data.tripId,item);
        await ledger(tx,item,'CANCELLED_WITHOUT_HOLD',0);
        await tx.emit('PaymentSettled',item.tripId,{tripId:item.tripId,amount:0,currency:'BOB',state:item.state,fareVersion:item.fareVersion});
        return item;
      }
      const pending={...prior,state:'RECONCILIATION',captured:0,updatedAt:iso()};
      await tx.put('payments',data.tripId,pending);
      await ledger(tx,pending,'CANCELLATION_REQUESTED',0);
      return pending;
    });
    if(p.state!=='RECONCILIATION') return p;
    const ref='settle-'+p.tripId;
    const result=await proof(ref,0,'RELEASE');
    if(!confirm(result,ref,0)) return p;
    return db.transaction(async tx=>{
      await tx.lock('payment:'+p.tripId);
      const item=ensure(await tx.get<Payment>('payments',p.tripId));
      return item.state==='RECONCILIATION'?complete(tx,item,0,result!):item;
    });
  }),
  endpoint('GET','/wallet',['citizen'],undefined,async(_,ctx)=>walletSummary(db,role(ctx).id)),
  ...topupEndpoints(db),
  endpoint('GET','/operations',['finance'],undefined,async()=> (await db.list<Payment>('payments')).map(({owner,...payment})=>payment)),
  endpoint('POST','/financial-callback','finance-hook',z.strictObject({tripId:id,ref:id,amount:money,currency:z.literal('BOB'),result:z.literal('CONFIRMED'),reference:id}),async data=>{
    const ref='settle-'+data.tripId;
    if(data.ref!==ref) reject(422,'REFERENCE_MISMATCH','La referencia no corresponde a esta liquidación.');
    const proof=await call<FinancialProof>('emulator','/financial-status',{ref});
    if(!confirm(proof,ref,data.amount)||proof.reference!==data.reference) reject(409,'EVIDENCE_MISSING','La entidad todavía no confirma esos datos.');
    return db.transaction(async tx=>{
      await tx.lock('payment:'+data.tripId);
      const latest=ensure(await tx.get<Payment>('payments',data.tripId));
      if(latest.captured!==data.amount) reject(409,'AMOUNT_MISMATCH','El importe no corresponde al asiento.');
      if(latest.state==='RECONCILIATION') await complete(tx,latest,latest.captured,proof);
      else if(!['SETTLED','RELEASED'].includes(latest.state)) reject(409,'PAYMENT_STATE','La operación aún no permite aplicar la confirmación.');
      return {confirmed:true,reference:proof.reference};
    });
  }),
  endpoint('POST','/reconcile',['finance'],z.strictObject({tripId:id,reason:z.string().trim().min(8).max(240)}),async(data,ctx)=>{
    const payment=ensure(await db.get<Payment>('payments',data.tripId));
    if(payment.state!=='RECONCILIATION') return payment;
    const ref='settle-'+payment.tripId;
    const response=await call<FinancialProof>('emulator','/financial-status',{ref});
    return db.transaction(async tx=>{
      await tx.lock('payment:'+payment.tripId);
      const latest=ensure(await tx.get<Payment>('payments',payment.tripId));
      await tx.seed('reconciliation',randomUUID(),{tripId:payment.tripId,actor:role(ctx).id,reason:data.reason,at:iso(),result:response.result});
      if(latest.state!=='RECONCILIATION'||!confirm(response,ref,payment.captured)) return latest;
      return complete(tx,latest,payment.captured,response);
    });
  }),
],async()=>Boolean(await db.sql.query('SELECT 1 AS ok')));
