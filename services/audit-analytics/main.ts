import {createHash,createHmac,randomInt,randomUUID} from 'node:crypto';
import {z} from 'zod';
import {id,instant,modes,type Envelope} from '../../packages/contracts/index.js';
import {call,endpoint,makeService,reject,required,role} from '../../packages/platform/http.js';
import {iso,Store,type StoreView} from '../../packages/platform/store.js';
import {runBus} from '../../packages/platform/broker.js';

const db=new Store('audit-analytics');
const municipal=['authority','analyst'] as const;
const auditRoles=['auditor'] as const;
const auditTypes=['BusRerouted','RerouteFailed','RerouteAcknowledged','TariffVersionPublished','TariffVersionActivated','NotificationDeliveryUpdated'] as const;
type Evidence={auditId:string;eventId:string;eventType:string;occurredAt:string;recordedAt:string;actorType:string;actorId:string;entityType:string;
  entityId:string;correlationId:string;causationId:string|null;before:unknown;after:unknown;reason:unknown;result:unknown;version:unknown;evidence:unknown};
type AuditRow={seq:number;entry:Evidence;previous_hash:string;hash:string};
function canonical(input:unknown):string {
  if(Array.isArray(input)) return '['+input.map(canonical).join(',')+']';
  if(input&&typeof input==='object') return '{'+Object.entries(input).sort(([a],[b])=>a<b?-1:a>b?1:0)
    .map(([k,v])=>JSON.stringify(k)+':'+canonical(v)).join(',')+'}';
  return JSON.stringify(input??null);
}
const digest=(previous:string,input:Evidence)=>createHash('sha256').update(previous+'\n'+canonical(input)).digest('hex');
const genesis='0'.repeat(64);
await db.init();
await db.sql.exec('CREATE TABLE IF NOT EXISTS regulatory_log (seq bigserial PRIMARY KEY,event_id text NOT NULL UNIQUE, entry jsonb NOT NULL, previous_hash text NOT NULL, hash text NOT NULL)');
await db.sql.exec("CREATE OR REPLACE FUNCTION uf_audit_guard() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'regulatory log is append-only'; END; $$");
await db.sql.exec("CREATE OR REPLACE TRIGGER uf_audit_guard BEFORE UPDATE OR DELETE OR TRUNCATE ON regulatory_log FOR EACH STATEMENT EXECUTE FUNCTION uf_audit_guard()");
await db.sql.exec('CREATE INDEX IF NOT EXISTS uf_audit_occurred ON regulatory_log ((entry->>\'occurredAt\'))');
await db.sql.exec('CREATE TABLE IF NOT EXISTS operational_fact (id text PRIMARY KEY, seen_at timestamptz NOT NULL, corridor text NOT NULL, mode text NOT NULL, kind text NOT NULL, data jsonb NOT NULL, correlation text NOT NULL)');
await db.sql.exec('ALTER TABLE operational_fact ADD COLUMN IF NOT EXISTS processed_at timestamptz NOT NULL DEFAULT now()');
await db.sql.exec('CREATE INDEX IF NOT EXISTS uf_fact_time ON operational_fact (seen_at,kind,corridor,mode)');
async function audit(tx:StoreView,event:Envelope) {
  const p=event.payload;
  if(event.eventType==='NotificationDeliveryUpdated'&&!p.originEventId) return;
  await tx.lock('audit-sequence');
  const previous=(await tx.sql.query<{hash:string}>('SELECT hash FROM regulatory_log ORDER BY seq DESC LIMIT 1'))[0]?.hash??genesis;
  const delivery=event.eventType==='NotificationDeliveryUpdated';
  const entry:Evidence={auditId:randomUUID(),eventId:event.eventId,eventType:event.eventType,occurredAt:event.occurredAt,recordedAt:iso(),
    actorType:String(p.actorType??'SERVICE'),actorId:String(p.actorId??event.producer),entityType:event.eventType.startsWith('Tariff')?'tariff':'service',
    entityId:String(p.entityId??event.key),correlationId:event.correlationId,causationId:event.causationId,before:p.before??null,after:p.after??null,
    reason:p.reason??null,result:p.result??p.delivery??null,version:p.modelVersion??p.tariffVersion??p.version??null,
    evidence:delivery?{noticeId:p.noticeId,delivery:p.delivery,originEventId:p.originEventId}
      :{decisionId:p.decisionId??null,detectedAt:p.detectedAt??null,appliedAt:p.appliedAt??null,elapsedMs:p.elapsedMs??null,ackAt:p.ackAt??null,corridor:p.corridor??null}};
  await tx.sql.exec('INSERT INTO regulatory_log(event_id,entry,previous_hash,hash) VALUES($1,$2::jsonb,$3,$4)',[event.eventId,JSON.stringify(entry),previous,digest(previous,entry)]);
}
const ops=z.object({corridor:id,mode:z.enum(modes),observedAt:instant,occupancy:z.number().nonnegative().optional(),
  distanceM:z.number().nonnegative().optional(),delaySec:z.number().optional(),capacity:z.number().positive().optional()});
async function fact(tx:StoreView,event:Envelope) {
  const data=ops.parse(event.payload);
  const kind=event.eventType==='StopArrivalObserved'?'ARRIVAL':'POSITION';
  const emissionFactors:Partial<Record<string,number>>={bus:820,metro:470,scooter:32,bicycle:0};
  const vehicleDistance=data.distanceM!==undefined&&data.distanceM>0?data.distanceM:null;
  const emission=data.occupancy!==undefined&&vehicleDistance&&emissionFactors[data.mode]!==undefined
    ? (170*data.occupancy-emissionFactors[data.mode]!)*vehicleDistance/1000:null;
  const measures={occupancy:kind==='POSITION'?data.occupancy??null:null,delay:data.delaySec??null,emission,baseline:'LAB-CAR-170g/persona-km'};
  await tx.sql.exec('INSERT INTO operational_fact(id,seen_at,corridor,mode,kind,data,correlation) VALUES($1,$2::timestamptz,$3,$4,$5,$6::jsonb,$7) ON CONFLICT DO NOTHING',
    [event.eventId,data.observedAt,data.corridor,data.mode,kind,JSON.stringify(measures),event.correlationId]);
}
function day(instant:string) {return instant.slice(0,10);}
await db.seed('dp-policy','cohort',{start:day(iso())});
const privacyStart=(await db.get<{start:string}>('dp-policy','cohort'))!.start;
async function privateContribution(tx:StoreView,event:Envelope) {
  if(typeof event.payload.recipient!=='string') return;
  const on=day(event.occurredAt);
  if(on!==day(iso())) return;
  await tx.lock('dp:'+on);
  const selector=createHmac('sha256',required('UF_INTERNAL_SECRET')).update('uf-stat:'+on+':'+event.payload.recipient).digest('hex');
  await tx.seed('dp-contributions',on+':'+selector,{day:on});
  await tx.seed('dp-meta',on,{available:true});
}
const handlers=Object.fromEntries(auditTypes.map(type=>[type,audit]));
await runBus('audit-analytics',db,{...handlers,VehiclePositionUpdated:fact,StopArrivalObserved:fact,TripStarted:privateContribution});
const dates=z.object({from:instant.optional(),to:instant.optional()});
const filter=dates.extend({corridor:id.optional(),mode:z.enum(modes).optional()}).strict();
const auditFilter=dates.extend({type:z.enum(auditTypes).optional(),entity:id.optional(),actor:id.optional(),result:id.optional(),correlation:id.optional(),
  page:z.coerce.number().int().min(1).max(10000).optional()}).strict();
function bounds(range:{from?:string;to?:string},defaultDays:number) {
  const from=new Date(range.from??Date.now()-defaultDays*86400000).toISOString();
  const to=new Date(range.to??Date.now()+1000).toISOString();
  if(Date.parse(to)<=Date.parse(from)) reject(422,'DATE_RANGE','El fin del período debe ser posterior al inicio.');
  return {from,to};
}
async function queryAudits(data:z.infer<typeof auditFilter>,limit:number,offset=0) {
  const range=bounds(data,92);
  const params=[range.from,range.to,data.type??null,data.entity??null,data.actor??null,data.result??null,data.correlation??null,limit,offset];
  const rows=await db.sql.query<AuditRow & {total:number}>("SELECT seq::int,entry,previous_hash,hash,count(*) OVER()::int total FROM regulatory_log WHERE entry->>'occurredAt'>=$1 AND entry->>'occurredAt'<$2 AND ($3::text IS NULL OR entry->>'eventType'=$3) AND ($4::text IS NULL OR entry->>'entityId'=$4) AND ($5::text IS NULL OR entry->>'actorId'=$5) AND ($6::text IS NULL OR entry->>'result'=$6) AND ($7::text IS NULL OR entry->>'correlationId'=$7) ORDER BY seq DESC LIMIT $8 OFFSET $9",params);
  return {range,total:rows[0]?.total??0,rows:rows.map(({total,...row})=>row)};
}
async function verifyIntegrity() {
  return db.transaction(async tx=>{
    await tx.lock('audit-sequence');
    const rows=await tx.sql.query<AuditRow>('SELECT seq::int,entry,previous_hash,hash FROM regulatory_log ORDER BY seq');
    let prior=genesis;
    for(const row of rows) {
      if(row.previous_hash!==prior||digest(prior,row.entry)!==row.hash) return {valid:false,records:rows.length,firstMismatch:row.seq};
      prior=row.hash;
    }
    return {valid:true,records:rows.length,head:prior};
  });
}
async function kpis(data:z.infer<typeof filter>) {
  const range=bounds(data,1);
  const result=await db.sql.query<{corridor:string;mode:string;flow:number;arrivals:number;on_time:number;occ:number|null;occupancy_samples:number;co2:number|null;positions:number}>(
    "SELECT corridor,mode,count(*) FILTER(WHERE kind='ARRIVAL')::int AS flow,count(*) FILTER(WHERE kind='ARRIVAL' AND data->>'delay' IS NOT NULL)::int AS arrivals,count(*) FILTER(WHERE kind='ARRIVAL' AND abs((data->>'delay')::double precision)<=180)::int AS on_time,avg((data->>'occupancy')::double precision) occ,count(data->>'occupancy')::int occupancy_samples,sum((data->>'emission')::double precision) co2,count(*) FILTER(WHERE kind='POSITION')::int positions FROM operational_fact WHERE seen_at>=$1::timestamptz AND seen_at<$2::timestamptz AND ($3::text IS NULL OR corridor=$3) AND ($4::text IS NULL OR mode=$4) GROUP BY corridor,mode ORDER BY corridor,mode",
    [range.from,range.to,data.corridor??null,data.mode??null]);
  const sum=(key:'flow'|'arrivals'|'on_time'|'positions'|'occupancy_samples')=>result.reduce((total,row)=>total+row[key],0);
  const arrivals=sum('arrivals');
  const occupied=sum('occupancy_samples');
  const emissions=result.map(row=>row.co2).filter((v):v is number=>v!==null);
  const granularity=Date.parse(range.to)-Date.parse(range.from)>14*86400000?'day':'hour';
  const trend=await db.sql.query<{start:Date;flow:number;positions:number;occupancy:number|null}>(
    "SELECT date_trunc($1,seen_at) AS start,count(*) FILTER(WHERE kind='ARRIVAL')::int AS flow,count(*) FILTER(WHERE kind='POSITION')::int AS positions,avg((data->>'occupancy')::double precision) AS occupancy FROM operational_fact WHERE seen_at>=$2::timestamptz AND seen_at<$3::timestamptz AND ($4::text IS NULL OR corridor=$4) AND ($5::text IS NULL OR mode=$5) GROUP BY start ORDER BY start LIMIT 1500",
    [granularity,range.from,range.to,data.corridor??null,data.mode??null]);
  return {asOf:iso(),range,flow:result.length?sum('flow'):null,punctuality:arrivals?sum('on_time')*100/arrivals:null,
    avoidedKg:emissions.length?emissions.reduce((a,b)=>a+b,0)/1000:null,
    occupancy:occupied?result.reduce((a,r)=>a+(r.occ??0)*r.occupancy_samples,0)/occupied:null,
    coverage:{arrivals,positions:sum('positions'),occupancy:occupied},series:result,trend,granularity,method:{toleranceSeconds:180,flow:'Pasos observados por servicio y parada',emissions:'Estimación de laboratorio frente a auto, 170 g/persona-km',occupancy:'Personas por observación con conteo disponible'}};
}
function laplace() {
  const u=(randomInt(1,2**32)-0.5)/2**32-0.5;
  return -2*Math.sign(u)*Math.log(1-2*Math.abs(u));
}
await makeService('audit-analytics',[
  endpoint('GET','/indicators',municipal,filter,async data=>kpis(data)),
  endpoint('GET','/kpi-export',municipal,filter,async(data,ctx)=>({report:await kpis(data),generatedAt:iso(),requestedBy:role(ctx).id})),
  endpoint('GET','/audit',auditRoles,auditFilter,async data=>queryAudits(data,25,((data.page??1)-1)*25)),
  endpoint('GET','/case',auditRoles,z.strictObject({correlation:id}),async data=>queryAudits({correlation:data.correlation},500)),
  endpoint('GET','/integrity',auditRoles,undefined,async()=>verifyIntegrity()),
  endpoint('GET','/reconciliation',auditRoles,undefined,async()=>{
    const checks=await Promise.all([call<{decisionId:string}[]>('prediction','/decision-evidence'),call<{id:string;version:number}[]>('payments','/publication-evidence')]);
    const records=await db.sql.query<{decision:string|null;entity:string;kind:string}>("SELECT entry->'evidence'->>'decisionId' decision,entry->>'entityId' entity,entry->>'eventType' kind FROM regulatory_log");
    const missing=[...checks[0].filter(x=>!records.some(r=>r.decision===x.decisionId)).map(x=>x.decisionId),
      ...checks[1].filter(x=>!records.some(r=>r.kind==='TariffVersionPublished'&&r.entity===x.id)).map(x=>x.id)];
    return {checked:checks[0].length+checks[1].length,missing,at:iso(),integrity:await verifyIntegrity()};
  }),
  endpoint('POST','/export',auditRoles,auditFilter,async(data,ctx)=>{
    const result=await queryAudits(data,5000);
    if(result.total>5000) reject(422,'EXPORT_LIMIT','Acota los filtros para exportar hasta 5.000 registros.');
    const ref=randomUUID();
    const generatedAt=iso();
    const verification=await verifyIntegrity();
    await db.seed('audit-exports',ref,{correlationId:ctx.correlation,actorId:role(ctx).id,generatedAt,count:result.total,filters:data,verification});
    return {...result,reference:ref,generatedAt,filters:data,verification};
  }),
  endpoint('GET','/private-count',municipal,z.strictObject({day:z.string().regex(/^\d{4}-\d{2}-\d{2}$/)}),async data=>db.transaction(async tx=>{
    const since=Date.parse(data.day+'T00:00:00Z');
    if(!Number.isFinite(since)||new Date(since).toISOString().slice(0,10)!==data.day||since>=Date.parse(day(iso())+'T00:00:00Z')||data.day<privacyStart||
      since-Date.parse(privacyStart+'T00:00:00Z')>=30*86400000) reject(422,'DP_WINDOW','Selecciona un día UTC cerrado dentro del período de publicación de 30 días.');
    await tx.lock('dp:'+data.day);
    const saved=await tx.get('dp-releases',data.day);
    if(saved) return saved;
    const [{count}]=await tx.sql.query<{count:number}>("SELECT count(*)::int count FROM records WHERE collection='dp-contributions' AND value->>'day'=$1",[data.day]);
    const output={day:data.day,estimate:Math.max(0,Math.round(count+laplace())),epsilon:0.5,sensitivity:1,unit:'personas con algún inicio',budgetDays:30};
    await tx.seed('dp-releases',data.day,output);
    await tx.sql.exec("DELETE FROM records WHERE collection='dp-contributions' AND value->>'day'=$1",[data.day]);
    return output;
  })),
  endpoint('GET','/pipeline-evidence','internal',z.strictObject({correlation:id}),async data=>
    await db.sql.query<{id:string;time:Date;processed:Date}>('SELECT id,seen_at AS time,processed_at AS processed FROM operational_fact WHERE correlation=$1 AND kind=\'POSITION\' ORDER BY seen_at LIMIT 50000',[data.correlation])),
],async()=>Boolean(await db.sql.query('SELECT 1 AS ok')));
