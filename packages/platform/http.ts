import 'reflect-metadata';
import {randomUUID,timingSafeEqual} from 'node:crypto';
import {All,Controller,Get,Module,Req,Res,ValidationPipe} from '@nestjs/common';
import {NestFactory} from '@nestjs/core';
import {SwaggerModule} from '@nestjs/swagger';
import type {Request,Response} from 'express';
import jwt from 'jsonwebtoken';
import {z} from 'zod';
import {type Actor,type Service,type Role} from '../contracts/index.js';

export class ApiError extends Error {
  constructor(public readonly status:number,public readonly code:string,message:string,public readonly fieldErrors?:Record<string,string>) {super(message);}
}
export function reject(status:number,code:string,message:string):never {throw new ApiError(status,code,message);}
export function ensure<T>(value:T|null|undefined,message='El registro no está disponible.'):T {
  if(value===undefined||value===null) reject(404,'NOT_FOUND',message);
  return value;
}
export const required=(key:string)=>process.env[key]||(()=>{throw new Error('Variable obligatoria: '+key);})();
export function signSession(actor:Actor,sid:string) {
  return jwt.sign({...actor,sid},required('UF_SESSION_SECRET'),{algorithm:'HS256',issuer:'urbanflow-identity',audience:'urbanflow-session',expiresIn:'8h'});
}
export function session(token?:string):Actor & {sid:string} {
  if(!token) reject(401,'SESSION_REQUIRED','Inicia sesión para continuar.');
  try {
    return jwt.verify(token,required('UF_SESSION_SECRET'),{algorithms:['HS256'],issuer:'urbanflow-identity',audience:'urbanflow-session'}) as Actor & {sid:string};
  } catch { return reject(401,'SESSION_EXPIRED','La sesión venció. Inicia sesión de nuevo.'); }
}
export function checkKey(actual:string|undefined,key:string) {
  const a=Buffer.from(actual??'');
  const b=Buffer.from(required(key));
  if(a.length!==b.length||!timingSafeEqual(a,b)) reject(401,'INVALID_INTEGRATION','Credencial de integración inválida.');
}
export const safeCorrelation=(value:unknown)=>typeof value==='string'&&/^[A-Za-z0-9_.:-]{1,80}$/.test(value)?value:randomUUID();
export const optionalHeader=(req:Request,name:string)=>req.get(name)||undefined;
export type Context = {actor?:Actor; req:Request; correlation:string; key:string};
type Access='public'|'internal'|'gps'|'reader'|'emergency'|'finance-hook'|readonly Role[];
type Endpoint = {method:string; path:string; access:Access; schema?:z.ZodType; handler:(data:any,ctx:Context)=>Promise<unknown>};
export const endpoint=<T>(method:string,path:string,access:Access,schema:z.ZodType<T>|undefined,handler:(data:T,ctx:Context)=>Promise<unknown>):Endpoint=>({method,path,access,schema,handler});
export const role=(ctx:Context)=>ensure(ctx.actor);
export const has=(ctx:Context,permission:string)=>{ if(!role(ctx).permissions.includes(permission)) reject(403,'FORBIDDEN','Tu cuenta no tiene este permiso.'); };
export function assertOwner(ok:boolean) {if(!ok) reject(403,'FORBIDDEN','Tu cuenta no puede acceder a este registro.');}
export const get=(name:Service,path:string)=>call(name,path);
export async function call<T=any>(name:Service|'emulator',path:string,data?:unknown,correlation?:string):Promise<T> {
  let r:globalThis.Response;
  try {
    r=await fetch('http://'+name+':3000'+path,{
      method:data===undefined?'GET':'POST', signal:AbortSignal.timeout(4500),
      headers:{'x-uf-internal':required('UF_INTERNAL_SECRET'),'content-type':'application/json','x-correlation-id':correlation??randomUUID()},
      body:data===undefined?undefined:JSON.stringify(data),
    });
  } catch {return reject(503,'SERVICE_UNAVAILABLE','El servicio está temporalmente sin respuesta.');}
  const body=await r.json();
  if(!r.ok) throw new ApiError(r.status,body.code,body.message,body.fieldErrors);
  return body;
}
export function errorResponse(error:unknown,correlation:string,res:Response) {
  if(error instanceof ApiError) return res.status(error.status).json({code:error.code,message:error.message,fieldErrors:error.fieldErrors,correlationId:correlation});
  const failure=error as {name?:string;code?:string};
  console.error('request failed',correlation,failure?.name??'Error',failure?.code??'');
  return res.status(500).json({code:'INTERNAL_ERROR',message:'Ocurrió un error. Intenta de nuevo con la misma operación.',correlationId:correlation});
}
export async function makeService(name:Service|'emulator',routes:Endpoint[],ready=async()=>true) {
  const lookup=new Map(routes.map(r=>[r.method+' '+r.path,r]));
  @Controller()
  class DomainController {
    @Get('health')
    async health(@Res() res:Response) {
      try {
        if(await ready()) return res.json({service:name,status:'ready'});
      } catch { /* Health checks report unavailable while a dependency recovers. */ }
      return res.status(503).json({service:name,status:'degraded'});
    }
    @All('{*path}')
    async handle(@Req() req:Request,@Res() res:Response) {
      const correlation=safeCorrelation(req.get('x-correlation-id'));
      res.setHeader('x-correlation-id',correlation);
      try {
        const entry=lookup.get(req.method+' '+req.path);
        if(!entry) return reject(404,'NOT_FOUND','La operación no está disponible.');
        let actor:Actor|undefined;
        if(Array.isArray(entry.access)) {
          actor=session(req.get('authorization')?.replace(/^Bearer /,''));
          if(!entry.access.includes(actor.role)) reject(403,'FORBIDDEN','Tu cuenta no tiene permiso.');
        } else if(entry.access!=='public') {
          const keys={internal:['x-uf-internal','UF_INTERNAL_SECRET'],gps:['x-uf-source','UF_GPS_SECRET'],reader:['x-uf-source','UF_READER_SECRET'],emergency:['x-uf-source','UF_EMERGENCY_SECRET'],'finance-hook':['x-uf-source','UF_FINANCE_SECRET']} as const;
          const [header,key]=keys[entry.access as keyof typeof keys];
          checkKey(req.get(header),key);
        }
        const input=req.method==='GET'?req.query:req.body??{};
        const result=entry.schema?.safeParse(input);
        if(result&&!result.success) {
          const fieldErrors=Object.fromEntries(result.error.issues.map(issue=>[issue.path.join('.')||'form',issue.message]));
          throw new ApiError(422,'VALIDATION_ERROR','Revisa los datos indicados.',fieldErrors);
        }
        const key=req.get('idempotency-key')??randomUUID();
        if(!/^[a-zA-Z0-9_.:-]{1,100}$/.test(key)) reject(400,'INVALID_KEY','Referencia de operación inválida.');
        const data=await entry.handler(result?.data??input,{req,actor,correlation,key});
        return res.json(data??{ok:true});
      } catch(error) {return errorResponse(error,correlation,res);}
    }
  }
  @Module({controllers:[DomainController]})
  class DomainModule {}
  const app=await NestFactory.create(DomainModule,{logger:['error','warn']});
  app.useGlobalPipes(new ValidationPipe({whitelist:true,forbidNonWhitelisted:true}));
  const paths=Object.fromEntries([...new Set(routes.map(r=>r.path))].map(path=>[path,Object.fromEntries(routes.filter(r=>r.path===path).map(r=>[r.method.toLowerCase(),{
    tags:[name], operationId:name+'-'+r.method+'-'+path.replaceAll('/','-'),
    ...(r.schema&&r.method!=='GET'?{requestBody:{required:true,content:{'application/json':{schema:z.toJSONSchema(r.schema,{unrepresentable:'any'})}}}}:{}),
    responses:{'200':{description:'Operación procesada'},'422':{description:'Validación'}},
  }]))]));
  SwaggerModule.setup('openapi',app,{openapi:'3.1.0',info:{title:'UrbanFlow '+name,version:'1.0.0'},paths} as any,{ui:false,jsonDocumentUrl:'openapi.json'});
  await app.listen(3000,'0.0.0.0');
  return app;
}
