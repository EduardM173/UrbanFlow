import {createHash} from 'node:crypto';
import webpush from 'web-push';
import {z} from 'zod';
import {id,type Envelope} from '../../packages/contracts/index.js';
import {call,endpoint,ensure,makeService,assertOwner,role,reject} from '../../packages/platform/http.js';
import {Store,iso,type StoreView} from '../../packages/platform/store.js';
import {runBus} from '../../packages/platform/broker.js';

const db=new Store('notifications');
const audience=['driver','citizen','traffic'] as const;
const publicKey=process.env.UF_VAPID_PUBLIC;
const enabled=Boolean(publicKey&&process.env.UF_VAPID_PRIVATE&&process.env.UF_VAPID_SUBJECT);
if(enabled) webpush.setVapidDetails(process.env.UF_VAPID_SUBJECT!,publicKey!,process.env.UF_VAPID_PRIVATE!);
type Notice={id:string;recipient:string;tripId?:string;entityId:string;eventType:string;title:string;message:string;delivery:string;
  at:string;readAt?:string;ackAt?:string;attempts:number;correlationId:string;eventId:string};
const subscription=z.strictObject({endpoint:z.url().max(1500).refine(value=>{
  const u=new URL(value);
  return u.protocol==='https:'&&['fcm.googleapis.com','updates.push.services.mozilla.com','web.push.apple.com','wns.windows.com'].some(host=>u.hostname===host||u.hostname.endsWith('.'+host));
}),keys:z.strictObject({p256dh:z.string().regex(/^[A-Za-z0-9_-]{85,100}$/),auth:z.string().regex(/^[A-Za-z0-9_-]{20,30}$/)})});
type Subscription=z.infer<typeof subscription>;
type Active={tripId:string;recipient:string;resources:string[];active:boolean;version:number};
async function affected(resource:string) {
  const body=await call<{recipient:string;tripId:string}[]>('routing','/active-recipients?resource='+encodeURIComponent(resource));
  return body;
}
async function create(tx:StoreView,event:Envelope,recipient:string,title:string,message:string,tripId?:string) {
  const key=createHash('sha256').update(event.eventId+':'+recipient).digest('hex');
  if(await tx.get('notices',key)) return;
  const notice:Notice={id:key,recipient,tripId,entityId:event.key,eventType:event.eventType,title,message,eventId:event.eventId,
    delivery:enabled?'QUEUED':'INBOX',at:iso(),attempts:0,correlationId:event.correlationId};
  await tx.put('notices',key,notice);
  await tx.emit('NotificationDeliveryUpdated',event.key,{noticeId:key,recipient,entityId:event.key,delivery:notice.delivery,
    originEventId:event.eventId},event.correlationId,event.eventId);
}
await db.init();
await runBus('notifications',db,{
  TripStarted:async(tx,event)=>{
    const {tripId,recipient,version,resources}=event.payload as Active;
    await tx.lock('segment:'+tripId);
    const last=await tx.get<Active>('segments',tripId);
    if(!last||last.version<version) await tx.put('segments',tripId,{tripId,recipient,version,resources,active:true});
  },
  TripClosed:async(tx,event)=>{
    const {tripId,recipient,version}=event.payload as Active;
    await tx.lock('segment:'+tripId);
    await tx.put('segments',tripId,{tripId,recipient,version,resources:[],active:false});
    await tx.sql.exec("DELETE FROM records WHERE collection='notices' AND value->>'tripId'=$1",[tripId]);
  },
  BusRerouted:async(tx,event)=>{
    const driverId=String(event.payload.driverId);
    await create(tx,event,driverId,'Desvío aplicado','Tu servicio tiene un nuevo recorrido. Revísalo y confirma recepción cuando sea seguro.');
    for(const user of await affected(event.key)) {
      await tx.lock('segment:'+user.tripId);
      const segment=await tx.get<Active>('segments',user.tripId);
      if(segment?.active===false) continue;
      await create(tx,event,user.recipient,'Cambió el recorrido del bus','Revisa los tramos de tu viaje y las opciones de continuidad.',user.tripId);
    }
  },
  RerouteFailed:async(tx,event)=>create(tx,event,'trafico','Desvío sin alternativa','El servicio conserva su ruta vigente. Revisa el corredor afectado.'),
  VehicleDelayDetected:async(tx,event)=>{
    for(const user of await affected(event.key)) {
      await tx.lock('segment:'+user.tripId);
      const segment=await tx.get<Active>('segments',user.tripId);
      if(segment?.active===false) continue;
      await create(tx,event,user.recipient,'Retraso del servicio','El bus registra un retraso observado. Consulta los datos actualizados para tu viaje.',user.tripId);
    }
  },
  ReservationExpired:async(tx,event)=>{
    if(typeof event.payload.recipient==='string'&&typeof event.payload.tripId==='string') {
      const tripId=event.payload.tripId;
      await tx.lock('segment:'+tripId);
      if((await tx.get<Active>('segments',tripId))?.active!==false) await create(tx,event,event.payload.recipient,'Reserva liberada','El vehículo compartido ya no está reservado para este viaje.',tripId);
    }
  },
  SharedVehicleDamageReported:async(tx,event)=>{
    const {recipient,tripId,unsafe}=event.payload;
    if(unsafe!==true||typeof recipient!=='string'||typeof tripId!=='string') return;
    await tx.lock('segment:'+tripId);
    if((await tx.get<Active>('segments',tripId))?.active===false) return;
    await create(tx,event,recipient,'Incidencia en tu unidad','El proveedor señaló un daño que afecta el uso. Detente en un lugar seguro y consulta la devolución desde tu reserva.',tripId);
  },
});
let sending=false;
if(enabled) setInterval(async()=>{
  if(sending) return;
  sending=true;
  try {
    const pending=await db.sql.query<{value:Notice}>("SELECT value FROM records WHERE collection='notices' AND value->>'delivery'='QUEUED' ORDER BY updated_at LIMIT 20");
    for(const {value:notice} of pending) await db.transaction(async tx=>{
      if(notice.tripId) await tx.lock('segment:'+notice.tripId);
      await tx.lock('notice:'+notice.id);
      const row=await tx.get<Notice>('notices',notice.id);
      if(row?.delivery!=='QUEUED') return;
      const sub=await tx.get<Subscription>('subscriptions',row.recipient);
      let delivery='INBOX';
      if(sub) {
        try {
          await webpush.sendNotification(sub,JSON.stringify({title:row.title,text:row.message,id:row.id}),{TTL:90,timeout:4500,topic:row.id.slice(0,30)});
          delivery='SENT_TO_PROVIDER';
        } catch(error) {
          const gone=[404,410].includes((error as {statusCode?:number}).statusCode??0);
          if(gone) await tx.remove('subscriptions',row.recipient);
          delivery=gone||row.attempts>=2?'FAILED':'QUEUED';
        }
      }
      await tx.put('notices',row.id,{...row,attempts:row.attempts+1,delivery});
      if(delivery!=='QUEUED') await tx.emit('NotificationDeliveryUpdated',row.entityId,{noticeId:row.id,recipient:row.recipient,entityId:row.entityId,
        delivery,originEventId:row.eventId},row.correlationId,row.eventId);
    });
  } catch(error) {console.error('push delivery',error instanceof Error?error.name:'Error');}
  finally {sending=false;}
},3000).unref();

await makeService('notifications',[
  endpoint('GET','/inbox',audience,undefined,async(_,ctx)=>{
    const user=role(ctx);
    const {value:items}=await db.sql.query<{value:Notice}>("SELECT value FROM records WHERE collection='notices' AND value->>'recipient'=$1 ORDER BY value->>'at' DESC LIMIT 100",[user.id]).then(rows=>({value:rows.map(row=>row.value)}));
    return {items,pushAvailable:enabled,vapidKey:enabled?publicKey:null,subscribed:Boolean(await db.get('subscriptions',user.id))};
  }),
  endpoint('POST','/subscription',audience,subscription,async(data,ctx)=>{
    if(!enabled) reject(503,'PUSH_UNAVAILABLE','Web Push requiere claves VAPID del entorno. Puedes utilizar la bandeja.');
    await db.put('subscriptions',role(ctx).id,data);
    return {subscribed:true};
  }),
  endpoint('POST','/unsubscribe',audience,z.strictObject({}),async(_,ctx)=>{await db.remove('subscriptions',role(ctx).id);return {subscribed:false};}),
  endpoint('POST','/read',audience,z.strictObject({id,ack:z.boolean().default(false)}),async(data,ctx)=>db.transaction(async tx=>{
    await tx.lock('notice:'+data.id);
    const notice=ensure(await tx.get<Notice>('notices',data.id));
    const user=role(ctx);
    assertOwner(notice.recipient===user.id);
    if(data.ack&&(user.role!=='driver'||notice.eventType!=='BusRerouted')) reject(403,'ACK_NOT_ALLOWED','El aviso no admite acuse para esta cuenta.');
    if(data.ack&&!notice.ackAt) {
      notice.ackAt=iso();
      await tx.emit('RerouteAcknowledged',notice.entityId,{entityId:notice.entityId,actorId:user.id,actorType:'HUMAN',
        notificationId:notice.id,result:'ACKNOWLEDGED',ackAt:notice.ackAt},notice.correlationId,notice.eventId);
    }
    notice.readAt??=iso();
    await tx.put('notices',notice.id,notice);
    return notice;
  })),
]);
