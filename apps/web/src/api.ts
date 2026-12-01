import {useRef, useState} from 'react';
import {useQuery,useQueryClient} from '@tanstack/react-query';

export type Actor={id:string;name:string;role:string;org:string;permissions:string[]};
export type APIError=Error & {status:number;code:string;fieldErrors?:Record<string,string>;correlationId?:string};
export async function api<T=any>(path:string,data?:unknown,key?:string,signal?:AbortSignal):Promise<T> {
  let response:Response;
  try {
    response=await fetch('/api/v1/'+path,{method:data===undefined?'GET':'POST',credentials:'same-origin',signal,
      headers:{'content-type':'application/json',...(key?{'idempotency-key':key}:{})},body:data===undefined?undefined:JSON.stringify(data)});
  } catch(cause) {
    if(signal?.aborted) throw cause;
    throw Object.assign(new Error('Se perdió la conexión. Consulta el estado antes de repetir la operación.'),{status:0,code:'OFFLINE'});
  }
  const result=await response.json().catch(()=>null);
  if(!response.ok) throw Object.assign(new Error(result?.message??'El servicio no pudo confirmar la operación.'),{...result,status:response.status});
  return result;
}
export function useFeed<T=any>(path:string,interval?:number,enabled=true) {
  return useQuery<T,APIError>({queryKey:[path],queryFn:({signal})=>api<T>(path,undefined,undefined,signal),
    refetchInterval:interval,enabled,retry:(attempt,error)=>attempt<1&&(error.status===0||error.status>=500)});
}
export function useAction() {
  const client=useQueryClient();
  const locked=useRef(false);
  const idempotency=useRef<{signature:string;key:string}|null>(null);
  const [pending,setPending]=useState(false);
  const [error,setError]=useState<APIError|null>(null);
  const [message,setMessage]=useState('');
  async function run<T=any>(path:string,data:unknown,after?:(value:T)=>void) {
    if(locked.current) return;
    const signature=path+JSON.stringify(data);
    if(idempotency.current?.signature!==signature) idempotency.current={signature,key:crypto.randomUUID()};
    locked.current=true;
    setPending(true);
    setError(null);
    setMessage('');
    try {
      const value=await api<T>(path,data,idempotency.current.key);
      idempotency.current=null;
      after?.(value);
      void client.invalidateQueries();
      return value;
    } catch(cause) {
      const problem=cause as APIError;
      if(problem.status>=400&&problem.status<500&&problem.status!==429) idempotency.current=null;
      setError(problem);
    } finally {
      locked.current=false;
      setPending(false);
    }
  }
  return {pending,error,message,setMessage,setError,run};
}
export const formatMoney=(cents:number)=>new Intl.NumberFormat('es-BO',{style:'currency',currency:'BOB'}).format(cents/100);
export const dateTime=(value?:string)=>value?new Intl.DateTimeFormat('es-BO',{dateStyle:'medium',timeStyle:'short',timeZone:'America/La_Paz'}).format(new Date(value)):'Sin datos';
export const localTime=(value?:string)=>value?new Intl.DateTimeFormat('es-BO',{timeStyle:'short',timeZone:'America/La_Paz'}).format(new Date(value)):'Sin hora';
export const labels:Record<string,string>={citizen:'Ciudadanía',driver:'Conducción',traffic:'Centro de tráfico',provider:'Proveedor',authority:'Autoridad municipal',analyst:'Analista municipal',finance:'Entidad financiera',auditor:'Auditoría regulatoria',admin:'Administración'};
export const modeNames:Record<string,string>={walk:'Caminata',bus:'Bus',metro:'Metro',scooter:'Scooter',bicycle:'Bicicleta',carpool:'Viaje compartido'};
export function download(name:string,data:unknown) {
  const url=URL.createObjectURL(new Blob([JSON.stringify(data,null,2)],{type:'application/json;charset=utf-8'}));
  const anchor=document.createElement('a');
  anchor.href=url;
  anchor.download=name+'.json';
  anchor.click();
  setTimeout(()=>URL.revokeObjectURL(url),1000);
}
