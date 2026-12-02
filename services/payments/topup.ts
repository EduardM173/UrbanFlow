import {randomUUID} from 'node:crypto';
import {z} from 'zod';
import {id,money} from '../../packages/contracts/index.js';
import {assertOwner,call,endpoint,ensure,role} from '../../packages/platform/http.js';
import {iso,type Store,type StoreView} from '../../packages/platform/store.js';

export type WalletRecord={owner:string;available:number};
export type Topup={
  id:string;owner:string;amount:number;currency:'BOB';method:'lab';
  state:'PENDING'|'CONFIRMED';reference?:string;createdAt:string;updatedAt:string;
};
type FinancialProof={ref:string;amount:number;currency:string;result:string;reference:string};
type PaymentRow={owner:string;amount:number;state:string};

const topupInput=z.strictObject({
  amount:z.number().int().min(100,'El importe mínimo de recarga es Bs 1,00.').max(100000,'El importe máximo es Bs 1.000,00.'),
  method:z.literal('lab').default('lab'),
  scenario:z.enum(['normal','uncertain']).default('normal'),
});
const topupCheckInput=z.strictObject({topupId:id});

function confirmProof(data:FinancialProof|null,ref:string,amount:number) {
  return data?.result==='CONFIRMED'&&data.ref===ref&&data.amount===amount&&data.currency==='BOB'&&Boolean(data.reference);
}

async function walletLocked(tx:StoreView,owner:string) {
  await tx.lock('wallet:'+owner);
  return (await tx.get<WalletRecord>('wallets',owner))??{owner,available:10000};
}

async function creditTopup(tx:StoreView,topup:Topup,proof:FinancialProof) {
  await tx.lock('topup:'+topup.id);
  const latest=ensure(await tx.get<Topup>('topups',topup.id));
  if(latest.state==='CONFIRMED') return latest;
  const w=await walletLocked(tx,latest.owner);
  w.available+=latest.amount;
  await tx.put('wallets',latest.owner,w);
  const confirmed:Topup={...latest,state:'CONFIRMED',reference:proof.reference,updatedAt:iso()};
  await tx.put('topups',latest.id,confirmed);
  await tx.seed('ledger','topup:'+latest.id+':CONFIRMED',{
    topupId:latest.id,type:'TOPUP_CONFIRMED',amount:latest.amount,currency:'BOB',at:iso(),reference:proof.reference,
  });
  await tx.emit('WalletToppedUp',latest.id,{
    topupId:latest.id,recipient:latest.owner,amount:latest.amount,currency:'BOB',reference:proof.reference,available:w.available,
  });
  return confirmed;
}

const publicTopup=({owner,...rest}:Topup)=>rest;

export async function walletSummary(db:Store,owner:string) {
  const w=(await db.get<WalletRecord>('wallets',owner))??{owner,available:10000};
  const activePayments=(await db.list<PaymentRow>('payments'))
    .filter(p=>p.owner===owner&&['HOLD_PENDING','AUTHORIZED','RECONCILIATION'].includes(p.state));
  const reserved=activePayments.reduce((sum,p)=>sum+p.amount,0);
  const topups=(await db.list<Topup>('topups'))
    .filter(t=>t.owner===owner)
    .slice(0,10)
    .map(publicTopup);
  return {...w,reserved,topups};
}

export function topupEndpoints(db:Store) {
  return [
    endpoint('POST','/topup',['citizen'],topupInput,async(data,ctx)=>{
      const owner=role(ctx).id;
      const item=await db.transaction(async tx=>{
        const opKey=owner+':'+ctx.key;
        await tx.lock('topup-op:'+opKey);
        const prior=await tx.get<{id:string}>('topup-operations',opKey);
        if(prior) return ensure(await tx.get<Topup>('topups',prior.id));
        const now=iso();
        const created:Topup={
          id:randomUUID(),owner,amount:data.amount,currency:'BOB',method:data.method,
          state:'PENDING',createdAt:now,updatedAt:now,
        };
        await tx.put('topup-operations',opKey,{id:created.id});
        await tx.put('topups',created.id,created);
        await tx.seed('ledger','topup:'+created.id+':REQUESTED',{
          topupId:created.id,type:'TOPUP_REQUESTED',amount:created.amount,currency:'BOB',at:now,reference:null,
        });
        return created;
      });
      if(item.state==='CONFIRMED') return publicTopup(item);
      const ref='topup-'+item.id;
      let result:FinancialProof|null=null;
      try {
        result=await call<FinancialProof>('emulator','/financial',{
          ref,amount:item.amount,action:'TOPUP',scenario:data.scenario,currency:'BOB',
        });
      } catch {
        return publicTopup(item);
      }
      if(!confirmProof(result,ref,item.amount)) return publicTopup(item);
      const updated=await db.transaction(tx=>creditTopup(tx,item,result!));
      return publicTopup(updated);
    }),
    endpoint('POST','/topup-check',['citizen'],topupCheckInput,async(data,ctx)=>{
      const topup=ensure(await db.get<Topup>('topups',data.topupId),'Recarga no encontrada.');
      assertOwner(topup.owner===role(ctx).id);
      if(topup.state==='CONFIRMED') return publicTopup(topup);
      const ref='topup-'+topup.id;
      let result:FinancialProof|null=null;
      try {
        result=await call<FinancialProof>('emulator','/financial-status',{ref});
      } catch {
        return publicTopup(topup);
      }
      if(!confirmProof(result,ref,topup.amount)) return publicTopup(topup);
      const updated=await db.transaction(tx=>creditTopup(tx,topup,result!));
      return publicTopup(updated);
    }),
  ];
}
