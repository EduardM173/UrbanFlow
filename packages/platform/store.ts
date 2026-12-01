import {PrismaClient,Prisma} from '@prisma/client';
import {Pool, type PoolClient} from 'pg';
import {randomUUID} from 'node:crypto';
import {type Envelope,type EventType,type Service} from '../contracts/index.js';

type Sql = {query<T>(sql:string,args?:unknown[]):Promise<T[]>; exec(sql:string,args?:unknown[]):Promise<number>};
const prismaSql = (db:Prisma.TransactionClient):Sql => ({
  query: (sql,args=[])=>db.$queryRawUnsafe(sql,...args),
  exec: (sql,args=[])=>db.$executeRawUnsafe(sql,...args),
});
const pgSql = (db:Pool|PoolClient):Sql => ({
  query: async (sql,args=[]) => (await db.query(sql,args)).rows,
  exec: async (sql,args=[]) => (await db.query(sql,args)).rowCount ?? 0,
});
export const iso=()=>new Date().toISOString();
const ddl=[
  'CREATE TABLE IF NOT EXISTS records (collection text NOT NULL,id text NOT NULL,value jsonb NOT NULL,updated_at timestamptz NOT NULL DEFAULT now(),PRIMARY KEY(collection,id))',
  'CREATE TABLE IF NOT EXISTS uf_outbox (seq bigserial PRIMARY KEY,event_id uuid NOT NULL UNIQUE,envelope jsonb NOT NULL,sent_at timestamptz)',
  'CREATE INDEX IF NOT EXISTS uf_outbox_pending ON uf_outbox(seq) WHERE sent_at IS NULL',
  'CREATE TABLE IF NOT EXISTS uf_inbox (event_id text PRIMARY KEY,recorded_at timestamptz NOT NULL DEFAULT now())',
];

export class StoreView {
  constructor(public readonly sql:Sql,private readonly producer:Service) {}
  async get<T>(collection:string,id:string) {
    return (await this.sql.query<{value:T}>('SELECT value FROM records WHERE collection=$1 AND id=$2',[collection,id]))[0]?.value;
  }
  async list<T>(collection:string,max=2500) {
    const rows=await this.sql.query<{value:T}>('SELECT value FROM records WHERE collection=$1 ORDER BY updated_at DESC,id LIMIT $2',[collection,max]);
    return rows.map(row=>row.value);
  }
  async put(collection:string,id:string,value:unknown) {
    await this.sql.exec('INSERT INTO records(collection,id,value) VALUES($1,$2,$3::jsonb) ON CONFLICT(collection,id) DO UPDATE SET value=EXCLUDED.value,updated_at=now()',[collection,id,JSON.stringify(value)]);
  }
  async seed(collection:string,id:string,value:unknown) {
    await this.sql.exec('INSERT INTO records(collection,id,value) VALUES($1,$2,$3::jsonb) ON CONFLICT DO NOTHING',[collection,id,JSON.stringify(value)]);
  }
  async remove(collection:string,id:string) {
    return this.sql.exec('DELETE FROM records WHERE collection=$1 AND id=$2',[collection,id]);
  }
  async lock(key:string) {
    await this.sql.query('SELECT 1 AS locked FROM pg_advisory_xact_lock(hashtextextended($1,0))',[key]);
  }
  async emit(eventType:EventType,key:string,payload:Envelope['payload'],correlationId=key,causationId:string|null=null) {
    const event:Envelope={eventId:randomUUID(),eventType,key,payload,correlationId,causationId,
      schemaVersion:1,producer:this.producer,occurredAt:iso()};
    await this.sql.exec('INSERT INTO uf_outbox(event_id,envelope) VALUES($1::uuid,$2::jsonb)',[event.eventId,JSON.stringify(event)]);
    return event;
  }
}

export class Store extends StoreView {
  private readonly client?:PrismaClient;
  private readonly pool?:Pool;
  constructor(private readonly name:Service, {timescale=false}={}) {
    const pool=timescale?new Pool({connectionString:process.env.DATABASE_URL,max:8}):undefined;
    const client=timescale?undefined:new PrismaClient();
    super(pool?pgSql(pool):prismaSql(client!),name);
    this.pool=pool;
    this.client=client;
  }
  async init() {
    for(const statement of ddl) await this.sql.exec(statement);
  }
  async transaction<T>(work:(tx:StoreView)=>Promise<T>):Promise<T> {
    if(this.client) return this.client.$transaction(tx=>work(new StoreView(prismaSql(tx),this.name)),{timeout:25000,maxWait:5000});
    const conn=await this.pool!.connect();
    try {
      await conn.query('BEGIN');
      const value=await work(new StoreView(pgSql(conn),this.name));
      await conn.query('COMMIT');
      return value;
    } catch(error) {
      await conn.query('ROLLBACK');
      throw error;
    } finally {
      conn.release();
    }
  }
  async consume(event:Envelope, run:(tx:StoreView,event:Envelope)=>Promise<void>) {
    await this.transaction(async tx=>{
      const inserted=await tx.sql.exec('INSERT INTO uf_inbox(event_id) VALUES($1) ON CONFLICT DO NOTHING',[event.eventId]);
      if(inserted) await run(tx,event);
    });
  }
}
