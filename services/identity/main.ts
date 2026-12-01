import {randomBytes,randomUUID,scryptSync,timingSafeEqual} from 'node:crypto';
import {z} from 'zod';
import {roles,type Actor} from '../../packages/contracts/index.js';
import {endpoint,makeService,reject,role,session,signSession,ensure} from '../../packages/platform/http.js';
import {Store,iso} from '../../packages/platform/store.js';
import {runBus} from '../../packages/platform/broker.js';

const db=new Store('identity');
type Account=Actor & {email:string; passwordHash:string; enabled:boolean};
type AccountSession={userId:string;expiresAt:number};
const accounts=[
  ['ciudadano','Lucía Vargas','citizen','public'],['viajero','Diego Arias','citizen','public'],
  ['conductor','Mario Salas','driver','transit'],['trafico','Valeria Choque','traffic','city'],
  ['proveedor','Camila Ríos','provider','velo-ciudad'],['proveedor2','Ana Flores','provider','bici-sierra'],
  ['autoridad','Elena Paz','authority','city'],['autoridad2','Javier Lara','authority','city'],
  ['analista','Julieta León','analyst','city'],['finanzas','Pablo Vargas','finance','bank-lab'],
  ['auditor','Sofía Ortiz','auditor','regulator'],['admin','Andrés Solís','admin','platform'],
] as const;
function hash(password:string,salt=randomBytes(16).toString('hex')) {
  return salt+':'+scryptSync(password,salt,32).toString('hex');
}
const unknown=hash('invalid-user-placeholder');
function verify(password:string,digest:string) {
  return timingSafeEqual(Buffer.from(hash(password,digest.split(':')[0])),Buffer.from(digest));
}
const actor=(user:Account):Actor=>({id:user.id,name:user.name,role:user.role,org:user.org,permissions:user.permissions});
const credentials=z.strictObject({email:z.email('Introduce un correo válido.').max(160).transform(v=>v.toLowerCase()),password:z.string().min(8,'Introduce tu contraseña.').max(128)});
const accountInput=credentials.extend({name:z.string().trim().min(3).max(80),role:z.enum(roles),org:z.string().regex(/^[a-z0-9-]{2,50}$/)});
await db.init();
for(const [handle,name,role,org] of accounts) {
  const email=handle+'@urbanflow.test';
  await db.seed('accounts',email,{id:handle,email,name,role,org,permissions:handle==='autoridad'?['tariff.publish']:[],enabled:true,passwordHash:hash(process.env.UF_DEMO_PASSWORD??'UrbanFlow!2026')});
}
const attempts=new Map<string,{count:number;expires:number}>();
setInterval(()=>{for(const [key,value] of attempts) if(value.expires<Date.now()) attempts.delete(key);},60000).unref();
const login=endpoint('POST','/login','public',credentials,async (data,ctx)=>{
  const key=ctx.req.get('x-uf-client')??ctx.req.ip??'local';
  const count=attempts.get(key)??{count:0,expires:Date.now()+60000};
  if(count.expires<Date.now()) {count.count=0;count.expires=Date.now()+60000;}
  if(++count.count>30) reject(429,'RATE_LIMIT','Espera un minuto antes de volver a intentar.');
  attempts.set(key,count);
  const user=await db.get<Account>('accounts',data.email);
  const valid=verify(data.password,user?.passwordHash??unknown);
  if(!valid||!user?.enabled) return reject(401,'INVALID_LOGIN','El correo o la contraseña no coinciden.');
  const sid=randomUUID();
  await db.put('sessions',sid,{userId:user.id,expiresAt:Date.now()+8*3600000});
  return {actor:actor(user),token:signSession(actor(user),sid)};
});
async function register(data:z.infer<typeof accountInput>,creator:string) {
  return db.transaction(async tx=>{
    await tx.lock('account:'+data.email);
    if(await tx.get('accounts',data.email)) reject(409,'ACCOUNT_EXISTS','El correo ya está registrado.');
    const user:Account={id:randomUUID(),email:data.email,name:data.name,role:data.role,org:data.org,enabled:true,permissions:[],passwordHash:hash(data.password)};
    await tx.put('accounts',user.email,user);
    await tx.emit('AccountChanged',user.id,{actorId:creator,entityId:user.id,result:'PROVISIONED',role:user.role,recordedAt:iso()});
    return actor(user);
  });
}
await runBus('identity',db);
await makeService('identity',[
  login,
  endpoint('GET','/session','internal',undefined,async (_,ctx)=>{
    const token=session(ctx.req.get('authorization')?.replace(/^Bearer /,''));
    const row=await db.get<AccountSession>('sessions',token.sid);
    const current=await db.sql.query<{value:Account}>("SELECT value FROM records WHERE collection='accounts' AND value->>'id'=$1",[token.id]);
    if(!row||row.expiresAt<Date.now()||row.userId!==token.id||!current[0]?.value.enabled) reject(401,'SESSION_EXPIRED','Inicia sesión para continuar.');
    return actor(current[0].value);
  }),
  endpoint('POST','/logout','internal',z.strictObject({token:z.string().min(1)}),async data=>{
    const {sid}=session(data.token);
    await db.remove('sessions',sid);
  }),
  endpoint('POST','/register','public',credentials.extend({name:z.string().trim().min(3).max(80)}),async data=>register({...data,role:'citizen',org:'public'},'self')),
  endpoint('GET','/accounts',['admin'],undefined,async ()=> (await db.list<Account>('accounts')).map(user=>({...actor(user),email:user.email,enabled:user.enabled}))),
  endpoint('POST','/accounts',['admin'],accountInput,async(data,ctx)=>register(data,role(ctx).id)),
  endpoint('POST','/account-state',['admin'],z.strictObject({email:z.email(),enabled:z.boolean()}),async(data,ctx)=>{
    return db.transaction(async tx=>{
      await tx.lock('account:'+data.email);
      const user=ensure(await tx.get<Account>('accounts',data.email));
      if(user.id===role(ctx).id) reject(409,'SELF_CHANGE','Tu propia cuenta se administra por otro operador.');
      await tx.put('accounts',user.email,{...user,enabled:data.enabled});
      if(!data.enabled) await tx.sql.exec("DELETE FROM records WHERE collection='sessions' AND value->>'userId'=$1",[user.id]);
      await tx.emit('AccountChanged',user.id,{actorId:role(ctx).id,entityId:user.id,result:data.enabled?'ENABLED':'DISABLED'});
      return {enabled:data.enabled};
    });
  }),
],async()=>Boolean(await db.sql.query('SELECT 1 AS ok')));
