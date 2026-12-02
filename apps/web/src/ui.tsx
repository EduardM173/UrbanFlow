import {useLayoutEffect,useRef,type ReactNode,type FormEvent} from 'react';
import * as Alert from '@radix-ui/react-alert-dialog';
import {AlertCircle,ArrowUpRight,CheckCircle2,Clock3,Inbox,LoaderCircle} from 'lucide-react';
import type {UseQueryResult} from '@tanstack/react-query';
import type {APIError} from './api';

export function Brand() {return <span className="brand"><img src="/branding/LOGOURBANFLOW.png" alt="UrbanFlow Technologies" width="1792" height="592"/></span>;}
export function PageHeader({section,title,description,children}:{section?:string;title:string;description?:string;children?:ReactNode}) {
  return <header className="page-heading"><div>{section&&<p className="eyebrow">{section}</p>}<h1>{title}</h1>{description&&<p className="lead">{description}</p>}</div>{children&&<div className="heading-action">{children}</div>}</header>;
}
export function Panel({title,description,action,children,className=''}:{title?:string;description?:string;action?:ReactNode;children:ReactNode;className?:string}) {
  return <section className={'panel '+className}>{title&&<header className="panel-heading"><div><h2>{title}</h2>{description&&<p>{description}</p>}</div>{action}</header>}{children}</section>;
}
export function Field({id,label,help,error,children,wide=false}:{id:string;label:string;help?:string;error?:string;children:ReactNode;wide?:boolean}) {
  return <div className={'field '+(wide?'form-wide':'')}><label htmlFor={id}>{label}</label>{children}
    {help&&<span id={id+'-help'} className="help">{help}</span>}{error&&<span id={id+'-error'} className="field-error">{error}</span>}</div>;
}
export function ErrorSummary({errors,attempt}:{errors:Record<string,string|undefined>;attempt:number}) {
  const ref=useRef<HTMLDivElement>(null);
  const values=Object.entries(errors).filter(([,message])=>message);
  const invalid=values.length>0;
  useLayoutEffect(()=>{if(attempt>0&&invalid) ref.current?.focus();},[attempt,invalid]);
  if(!values.length) return null;
  return <div className="callout danger" ref={ref} tabIndex={-1} role="alert"><AlertCircle/><div><strong>Revisa los campos marcados</strong>
    <ul>{values.map(([id,message])=><li key={id}><a href={'#'+id}>{message}</a></li>)}</ul></div></div>;
}
const stateLabels:Record<string,string>={ACTIVE:'Activo',COMPLETED:'Finalizado',CANCELLED:'Cancelado',CANCELLED_DAMAGE:'Cancelado por daño',
  CLOSING:'Cerrando',CLOSED_PAYMENT_PENDING:'Cierre con pago pendiente',PAYMENT_PENDING:'Pago pendiente',PENDING_PAYMENT:'Validando reserva',
  HOLD_PENDING:'Reserva pendiente',PENDING:'Pendiente',AUTHORIZED:'Fondos reservados',DECLINED:'Fondos insuficientes',SETTLED:'Liquidado',
  RELEASED:'Fondos liberados',RECONCILIATION:'En conciliación',AVAILABLE:'Disponible',RESERVED:'Reservado',RESERVE_PENDING:'Confirmando reserva',
  UNLOCK_PENDING:'Esperando desbloqueo',LOCK_PENDING:'Esperando bloqueo',IN_USE:'En uso',RETURNED:'Devuelto',UNKNOWN:'Confirmación pendiente',
  EXPIRED:'Vencido',MAINTENANCE:'En mantenimiento',OUT_OF_SERVICE:'Fuera de servicio',PENDING_VERIFICATION:'Pendiente de verificación',CONFIRMED:'Confirmada',REQUESTED:'Solicitado',SENT:'Enviado',
  ACCEPTED:'Aceptado',EXECUTING:'En ejecución',REJECTED:'Rechazado',TIMED_OUT:'Sin respuesta',APPLIED:'Desvío aplicado',ACKNOWLEDGED:'Acuse registrado',
  NO_ALTERNATIVE:'Sin alternativa válida',SCHEDULED:'Programado',SUPERSEDED:'Sustituido',DRAFT:'Borrador',INBOX:'En bandeja',QUEUED:'En cola',
  SENT_TO_PROVIDER:'Enviado al servicio push',FAILED:'Falló el envío',REPORTED:'Reportado',VALIDATED:'Validado',READY:'Disponible',
  DEGRADED:'Degradado',enabled:'Habilitada',disabled:'Deshabilitada'};
const good=['ACTIVE','COMPLETED','SETTLED','RELEASED','AVAILABLE','RETURNED','ACCEPTED','APPLIED','VALIDATED','READY','ACKNOWLEDGED','CONFIRMED'];
const bad=['DECLINED','REJECTED','FAILED','OUT_OF_SERVICE','DEGRADED'];
const warn=['PENDING','PENDING_PAYMENT','PENDING_VERIFICATION','RESERVE_PENDING','UNLOCK_PENDING','LOCK_PENDING','RECONCILIATION','CLOSED_PAYMENT_PENDING','UNKNOWN','TIMED_OUT','NO_ALTERNATIVE','MAINTENANCE'];
export function Badge({state}:{state:string}) {
  const tone=good.includes(state)?'success':bad.includes(state)?'danger':warn.includes(state)?'warning':'neutral';
  return <span className={'badge '+tone}><i/>{stateLabels[state]??state}</span>;
}
export function Empty({title='Aún no hay registros',children}:{title?:string;children?:ReactNode}) {
  return <div className="empty"><span><Inbox size={22}/></span><strong>{title}</strong>{children&&<p>{children}</p>}</div>;
}
export function Feedback({action}:{action:{pending:boolean;error:APIError|null;message:string}}) {
  const {pending,error,message}=action;
  if(error) return <div className="callout danger" role="alert"><AlertCircle/><div><strong>{error.message}</strong>
    {error.fieldErrors&&<ul>{Object.values(error.fieldErrors).map((entry,i)=><li key={i}>{entry}</li>)}</ul>}
    {error.correlationId&&<small>Referencia {error.correlationId}</small>}</div></div>;
  if(pending) return <div className="callout info" role="status"><LoaderCircle className="spin"/><span>Esperando confirmación del servicio…</span></div>;
  if(message) return <div className="callout success" role="status"><CheckCircle2/><span>{message}</span></div>;
  return null;
}
export function Feed<T>({feed,children}:{feed:UseQueryResult<T,APIError>;children:(data:T)=>ReactNode}) {
  if(feed.isPending) return <div className="skeleton" role="status" aria-label="Cargando datos"><span/><span/><span/></div>;
  if(feed.isError&&!feed.data) return <div className="callout danger" role="alert"><AlertCircle/><div><strong>{feed.error.message}</strong><button className="text-button" onClick={()=>void feed.refetch()}>Reintentar</button></div></div>;
  return <>{feed.isError&&<div className="callout warning"><Clock3/> No se pudo actualizar la información.</div>}{children(feed.data as T)}</>;
}
export function Confirm({label,confirmLabel,title,children,onConfirm,disabled=false,secondary=false,danger=false,className=''}:{
  label:string;confirmLabel?:string;title:string;children:ReactNode;onConfirm:()=>void;disabled?:boolean;secondary?:boolean;danger?:boolean;className?:string;
}) {
  return <Alert.Root><Alert.Trigger asChild><button type="button" disabled={disabled} className={secondary?'button secondary':'button primary'}>{label}</button></Alert.Trigger>
    <Alert.Portal><Alert.Overlay className="dialog-overlay"/><Alert.Content className={'dialog '+className}>
      <Alert.Title>{title}</Alert.Title><Alert.Description asChild><div className="dialog-description">{children}</div></Alert.Description>
      <div className="actions"><Alert.Cancel asChild><button className="button secondary">Volver</button></Alert.Cancel>
      <Alert.Action asChild><button className={'button '+(danger?'destructive':'primary')} onClick={onConfirm}>{confirmLabel??label}</button></Alert.Action></div>
    </Alert.Content></Alert.Portal></Alert.Root>;
}
export function Row({title,detail,children}:{title:ReactNode;detail?:ReactNode;children?:ReactNode}) {
  return <div className="data-row"><div><strong>{title}</strong>{detail&&<div className="row-detail">{detail}</div>}</div>{children&&<div className="row-actions">{children}</div>}</div>;
}
export function Metric({label,value,unit,detail,icon}:{label:string;value:string;unit?:string;detail:string;icon:ReactNode}) {
  return <div className="metric"><div className="metric-head">{icon}<span>{label}</span><ArrowUpRight size={17}/></div><strong>{value} <small>{unit}</small></strong><p>{detail}</p></div>;
}
export function Form({children,onSubmit,className=''}:{children:ReactNode;onSubmit:(e:FormEvent<HTMLFormElement>)=>void;className?:string}) {
  return <form noValidate className={'form '+className} onSubmit={onSubmit}>{children}</form>;
}
