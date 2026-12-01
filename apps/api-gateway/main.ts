import 'reflect-metadata';
import {All,Controller,Get,Module,Req,Res} from '@nestjs/common';
import {NestFactory} from '@nestjs/core';
import express,{type Request,type Response} from 'express';
import {resolve} from 'node:path';
import {Server} from 'socket.io';
import {serviceNames,type Actor,type Service} from '../../packages/contracts/index.js';
import {ApiError,errorResponse,reject,required,safeCorrelation} from '../../packages/platform/http.js';
import {connectProducer,listen} from '../../packages/platform/broker.js';

const citizenPublic=new Set(['GET routing /catalog','POST routing /plan','GET telemetry /live','POST identity /login','POST identity /register']);
const integrations=new Set(['POST telemetry /ingest','POST traffic /emergency','POST routing /reader-validate','POST payments /financial-callback']);
const cookieName='uf_session';
const staticRoot=resolve('apps/web/dist');
function token(cookie?:string) {
  return cookie?.split(';').map(item=>item.trim()).find(item=>item.startsWith(cookieName+'='))?.slice(cookieName.length+1);
}
function cookie(value:string,maxAge=28800) {
  return cookieName+'='+value+'; HttpOnly; Path=/; SameSite=Strict; Max-Age='+maxAge+(process.env.UF_HTTPS==='true'?'; Secure':'');
}
async function verify(value?:string):Promise<Actor> {
  if(!value) reject(401,'SESSION_REQUIRED','Inicia sesión para continuar.');
  const response=await fetch('http://identity:3000/session',{
    headers:{authorization:'Bearer '+value,'x-uf-internal':required('UF_INTERNAL_SECRET')},signal:AbortSignal.timeout(3500),
  });
  if(!response.ok) reject(401,'SESSION_EXPIRED','Inicia sesión para continuar.');
  return response.json();
}
function originAllowed(req:Request) {
  const origin=req.get('origin');
  if(!origin) return true;
  try {return new URL(origin).host===req.get('host');} catch {return false;}
}
@Controller()
class GatewayController {
  @Get('health')
  health() {return {service:'gateway',status:'ready'};}

  @All('api/v1/{*path}')
  async proxy(@Req() req:Request,@Res() res:Response) {
    const correlation=safeCorrelation(req.get('x-correlation-id'));
    res.set('x-correlation-id',correlation);
    try {
      if(!originAllowed(req)) reject(403,'ORIGIN','Origen de solicitud inválido.');
      const [, , , group,...rest]=req.path.split('/');
      const path='/'+rest.join('/');
      const value=token(req.get('cookie'));
      if(group==='session'&&rest.length===0&&req.method==='GET') return res.json(await verify(value));
      if(group==='session'&&path==='/logout'&&req.method==='POST') {
        if(value) {
          const reply=await fetch('http://identity:3000/logout',{method:'POST',headers:{'content-type':'application/json','x-uf-internal':required('UF_INTERNAL_SECRET')},body:JSON.stringify({token:value}),signal:AbortSignal.timeout(4500)});
          if(!reply.ok&&reply.status!==401) reject(503,'LOGOUT_PENDING','No se pudo confirmar el cierre. Intenta de nuevo.');
          sockets.in('session:'+value).disconnectSockets();
        }
        return res.set('set-cookie',cookie('',0)).json({ok:true});
      }
      if(group==='health'&&req.method==='GET') {
        const user=await verify(value);
        if(user.role!=='admin'&&user.role!=='traffic') reject(403,'FORBIDDEN','Tu cuenta no tiene permiso.');
        const health=await Promise.all(serviceNames.map(async name=>{
          try {const response=await fetch('http://'+name+':3000/health',{signal:AbortSignal.timeout(2200)});return {name,ready:response.ok};}
          catch {return {name,ready:false};}
        }));
        return res.json(health);
      }
      if(!serviceNames.includes(group as Service)||!/^\/[a-z][a-z-]*$/.test(path)||path==='/internal'||path==='/logout'||path==='/session') {
        return reject(404,'NOT_FOUND','La operación no está disponible.');
      }
      const key=req.method+' '+group+' '+path;
      if(req.method!=='GET'&&req.method!=='POST') reject(405,'METHOD','Método no disponible.');
      if(!citizenPublic.has(key)&&!integrations.has(key)&&path!=='/openapi') await verify(value);
      const incoming=new URL(req.originalUrl,'http://gateway.invalid');
      const headers:Record<string,string>={'content-type':'application/json','x-correlation-id':correlation};
      if(req.get('idempotency-key')) headers['idempotency-key']=req.get('idempotency-key')!;
      if(value) headers.authorization='Bearer '+value;
      if(integrations.has(key)&&req.get('x-uf-source')) headers['x-uf-source']=req.get('x-uf-source')!;
      if(path==='/login') headers['x-uf-client']=req.ip??'local';
      const upstreamPath=path==='/openapi'?'/openapi.json':path;
      let upstream:globalThis.Response;
      try {
        upstream=await fetch('http://'+group+':3000'+upstreamPath+incoming.search,{
          method:req.method,headers,signal:AbortSignal.timeout(18000),
          body:req.method==='POST'?JSON.stringify(req.body??{}):undefined,
        });
      } catch {return reject(503,'SERVICE_UNAVAILABLE','No se pudo confirmar la operación. Consulta el estado y vuelve a intentar con la misma referencia.');}
      if(key==='POST identity /login'&&upstream.ok) {
        const login=await upstream.json();
        return res.set('set-cookie',cookie(login.token)).json(login.actor);
      }
      const content=upstream.headers.get('content-type')??'application/json';
      return res.status(upstream.status).type(content).send(await upstream.text());
    } catch(error) {
      if(error instanceof TypeError) return errorResponse(new ApiError(503,'IDENTITY_UNAVAILABLE','El acceso está temporalmente sin respuesta.'),correlation,res);
      return errorResponse(error,correlation,res);
    }
  }

  @Get('{*path}')
  spa(@Req() req:Request,@Res() res:Response) {
    if(req.path.startsWith('/api/')||req.path.includes('.')) return res.status(404).end();
    return res.sendFile(resolve(staticRoot,'index.html'),{headers:{'Cache-Control':'no-store'}});
  }
}
@Module({controllers:[GatewayController]})
class GatewayModule {}
const app=await NestFactory.create(GatewayModule,{logger:['error','warn']});
app.use((req:Request,res:Response,next:()=>void)=>{
  res.set({'X-Content-Type-Options':'nosniff','Referrer-Policy':'same-origin','X-Frame-Options':'DENY',
    'Permissions-Policy':'geolocation=(self), camera=(), microphone=()'});
  if(req.path.startsWith('/api/')) res.set('Cache-Control','no-store');
  next();
});
app.use(express.static(staticRoot,{index:false,maxAge:'1h',setHeaders:(res,file)=>{if(file.endsWith('sw.js')) res.set('Cache-Control','no-cache');}}));
const sockets=new Server(app.getHttpServer(),{serveClient:false,allowRequest:(req,done)=>{
  const origin=req.headers.origin;
  done(null,!origin||origin==='http://'+req.headers.host||origin==='https://'+req.headers.host);
}});
sockets.on('connection',async socket=>{
  const value=token(socket.request.headers.cookie);
  if(!value) return;
  try {
    const user=await verify(value);
    await socket.join(['user:'+user.id,'session:'+value]);
  } catch { /* Public sockets receive operational snapshots only. */ }
});
const producer=await connectProducer('gateway');
await listen('gateway',producer,async event=>{
  if(event.eventType==='VehiclePositionUpdated'||event.eventType==='StopArrivalObserved') sockets.emit('telemetry:updated',{at:event.occurredAt});
  if(event.eventType==='NotificationDeliveryUpdated'&&typeof event.payload.recipient==='string') {
    sockets.to('user:'+event.payload.recipient).emit('notice:updated');
  }
},false,new Set(['VehiclePositionUpdated','StopArrivalObserved','NotificationDeliveryUpdated']));
await app.listen(3000,'0.0.0.0');
