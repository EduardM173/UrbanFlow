import {useState} from 'react';
import {Link as NavLink,useSearchParams} from 'react-router-dom';
import {useForm} from 'react-hook-form';
import {zodResolver} from '@hookform/resolvers/zod';
import {z} from 'zod';
import {flexRender,getCoreRowModel,useReactTable,type ColumnDef} from '@tanstack/react-table';
import {Bell,Bus,Check,Clock3,Flag,MapPin,Plus,ShieldCheck,Wifi} from 'lucide-react';
import {api,dateTime,localTime,modeNames,useAction,useFeed,type Actor} from './api';
import {Badge,Confirm,Empty,ErrorSummary,Feedback,Feed,Field,Form,PageHeader,Panel,Row} from './ui';
import {MapPanel,Mode,type Link} from './map';
import {DamageForm,type Catalog,type Live} from './citizen';
import {VerifyDevicePanel} from './register-vehicle';

export function DataTable<T>({rows,columns,label}:{rows:T[];columns:ColumnDef<T>[];label:string}) {
  const table=useReactTable({data:rows,columns,getCoreRowModel:getCoreRowModel()});
  if(!rows.length) return <Empty title="No hay registros para mostrar">Cambia los filtros o vuelve después de recibir datos.</Empty>;
  return <div className="table-scroll" tabIndex={0} aria-label={label}><table><caption className="sr-only">{label}</caption><thead>{table.getHeaderGroups().map(group=><tr key={group.id}>
    {group.headers.map(header=><th key={header.id} scope="col">{flexRender(header.column.columnDef.header,header.getContext())}</th>)}</tr>)}</thead>
    <tbody>{table.getRowModel().rows.map(row=><tr key={row.id}>{row.getVisibleCells().map(cell=><td key={cell.id}>{flexRender(cell.column.columnDef.cell,cell.getContext())}</td>)}</tr>)}</tbody></table></div>;
}
const reasonSchema=z.object({reason:z.string().trim().min(8,'Incluye un motivo de al menos 8 caracteres.').max(250)});
export function ReasonForm({label,submit,busy=false}:{label:string;submit:(reason:string)=>void;busy?:boolean}) {
  const uid=label.toLowerCase().replace(/[^a-z0-9]/g,'');
  const [attempt,setAttempt]=useState(0);
  const {register,handleSubmit,formState:{errors}}=useForm<z.infer<typeof reasonSchema>>({resolver:zodResolver(reasonSchema),defaultValues:{reason:''},shouldFocusError:false});
  return <Form onSubmit={handleSubmit(({reason})=>submit(reason),()=>setAttempt(n=>n+1))}>
    <ErrorSummary errors={{[uid]:errors.reason?.message}} attempt={attempt}/>
    <Field id={uid} label="Motivo" error={errors.reason?.message}><textarea id={uid} rows={2} maxLength={250} {...register('reason')} aria-invalid={Boolean(errors.reason)} aria-describedby={errors.reason?uid+'-error':undefined}/></Field>
    <button type="submit" className="button primary" disabled={busy}>{label}</button>
  </Form>;
}
type Service={id:string;vehicleId:string;mode:string;state:string;version:number;path:Link[];scheduledAt:string;startedAt?:string;lastRerouteAt?:string};
export function Driver() {
  const feed=useFeed<Service[]>('routing/assigned',4000);
  const live=useFeed<Live>('telemetry/live',6000);
  const catalog=useFeed<Catalog>('routing/catalog');
  const action=useAction();
  const name=(id:string)=>catalog.data?.points.find(p=>p.id===id)?.name??id;
  return <div className="driver-page"><PageHeader section="Operación de transporte" title="Mi servicio" description="Consulta las próximas paradas y confirma los avisos cuando estés detenido."/>
    <Feed feed={feed}>{services=>services.length?<>{services.map(service=>{
      const sample=live.data?.vehicles.find(v=>v.serviceId===service.id);
      const last=live.data?.arrivals.find(item=>item.serviceId===service.id);
      const next=service.path.find(l=>l.from===last?.stopId)?.to??service.path[0]?.from;
      return <div key={service.id} className="driver-workspace"><div className="service-banner"><span className="icon-tile"><Bus/></span><strong>{service.vehicleId}</strong><span className="tag info">Ruta v{service.version}</span><span>Servicio {service.id}</span><span>{service.path[0]?name(service.path[0].from):'Origen'} → {service.path.length?name(service.path[service.path.length-1].to):'Destino'}</span><Badge state={service.state}/></div>
        <Panel title={'Servicio '+service.id} description={'Vehículo '+service.vehicleId+' · Ruta operativa v'+service.version} action={<Badge state={service.state}/>}>
          <div className="content-pad">
            <div className="key-row"><span className="icon-tile"><MapPin size={21}/></span><div><small>Próxima parada del recorrido</small><strong>{next?name(next):'Sin recorrido'}</strong></div></div>
            <div className="review-strip"><div><small>Horario de origen</small><strong>{localTime(service.scheduledAt)}</strong></div>
              <div><small>Última observación GPS</small><strong>{sample?localTime(sample.observedAt):'Sin señal'}</strong>{sample&&!sample.fresh&&<small>Desactualizada</small>}</div>
              {sample?.fresh&&sample.estimatedAt&&<div><small>ETA estimada</small><strong>{localTime(sample.estimatedAt)}</strong></div>}</div>
            {service.lastRerouteAt&&<p className="callout info"><Flag size={18}/> Ruta aplicada a las {localTime(service.lastRerouteAt)}.</p>}
            <ol className="timeline">{service.path.map(leg=><li key={leg.id}><strong>{name(leg.from)} → {name(leg.to)}</strong><small>{leg.minutes} min previstos</small></li>)}</ol>
            <Feedback action={action}/>
            {service.state==='SCHEDULED'&&<Confirm label="Iniciar servicio" title="Iniciar el servicio asignado" disabled={action.pending}
              onConfirm={()=>void action.run('routing/service-state',{serviceId:service.id,action:'start'})}><p>El sistema comenzará a evaluar observaciones y retrasos del vehículo asignado.</p></Confirm>}
            {service.state==='ACTIVE'&&<div className="flow-stack"><Confirm label="Finalizar servicio" title="Cerrar el servicio de transporte" secondary disabled={action.pending}
              onConfirm={()=>void action.run('routing/service-state',{serviceId:service.id,action:'finish'})}><p>Confirma que concluyó la operación de esta expedición.</p></Confirm>
              <details className="settings"><summary>Reportar incidencia operativa</summary><div className="detail-body"><ReasonForm label="Enviar incidencia" busy={action.pending}
                submit={reason=>void action.run('routing/driver-incident',{serviceId:service.id,reason},()=>action.setMessage('Incidencia registrada.'))}/></div></details></div>}
          </div>
        </Panel>
        <MapPanel illustrated points={catalog.data?.points} active={service.path} vehicles={sample?[sample]:[]} title="Recorrido asignado"/>
      </div>;
    })}<Notices embedded driver/></>:<Empty title="No hay servicio asignado">Contacta al operador de tráfico si esperabas una asignación.</Empty>}</Feed>
  </div>;
}
type Notice={id:string;title:string;message:string;delivery:string;at:string;readAt?:string;ackAt?:string;eventType:string};
export function Notices({embedded=false,driver=false}:{embedded?:boolean;driver?:boolean}) {
  const feed=useFeed<{items:Notice[];vapidKey?:string;pushAvailable:boolean;subscribed:boolean}>('notifications/inbox',6000);
  const action=useAction();
  const [pushMessage,setPushMessage]=useState('');
  async function subscribe(key:string) {
    if(!('serviceWorker' in navigator)||!('PushManager' in window)) return setPushMessage('Este navegador no admite Web Push.');
    try {
      const permission=await Notification.requestPermission();
      if(permission!=='granted') return setPushMessage('Permiso de navegador sin conceder. Los avisos siguen en la bandeja.');
      const reg=await navigator.serviceWorker.register('/sw.js');
      await navigator.serviceWorker.ready;
      const value=key.replace(/-/g,'+').replace(/_/g,'/');
      const publicKey=Uint8Array.from(atob(value+'='.repeat((4-value.length%4)%4)),v=>v.charCodeAt(0));
      const sub=await reg.pushManager.getSubscription()??await reg.pushManager.subscribe({userVisibleOnly:true,applicationServerKey:publicKey});
      const {endpoint,keys}=sub.toJSON();
      await action.run('notifications/subscription',{endpoint,keys});
    } catch {setPushMessage('El navegador no pudo completar la suscripción. Puedes usar la bandeja.');}
  }
  return <>{!embedded&&<PageHeader section="Comunicación" title="Centro de avisos" description="Consulta cambios, retrasos y decisiones que afectan tu operación."/>}
    <Panel className="wide-panel" title="Bandeja de avisos" description="Cada aviso conserva su estado de lectura y entrega."><Feed feed={feed}>{data=><>
      <div className="content-pad"><div className="actions">
        {data.pushAvailable&&data.vapidKey&&!data.subscribed&&<button className="button secondary" onClick={()=>void subscribe(data.vapidKey!)}><Bell size={16}/> Activar avisos web</button>}
        {data.subscribed&&<button className="button secondary" onClick={()=>void action.run('notifications/unsubscribe',{},()=>setPushMessage('Suscripción retirada de esta cuenta.'))}>Desactivar avisos web</button>}
        {!data.pushAvailable&&<span className="quiet-text">Bandeja disponible · Web Push sin configurar</span>}</div>
        {pushMessage&&<p role="status">{pushMessage}</p>}<Feedback action={action}/></div>
      {data.items.length?<div className="rows">{data.items.map(n=><Row key={n.id} title={n.title} detail={<>{n.message}<br/>{dateTime(n.at)}</>}>
        <Badge state={n.delivery}/>{driver&&n.eventType==='BusRerouted'&&!n.ackAt?<button className="button primary" disabled={action.pending}
          onClick={()=>void action.run('notifications/read',{id:n.id,ack:true})}>Confirmar recepción</button>:!n.readAt?<button className="button secondary" disabled={action.pending} onClick={()=>void action.run('notifications/read',{id:n.id})}>Marcar leído</button>:<span className="tag success"><Check size={14}/> {n.ackAt?'Acuse registrado':'Leído'}</span>}
      </Row>)}</div>:<Empty title="Tu bandeja está al día">Los avisos dirigidos a tu cuenta aparecerán en esta lista.</Empty>}
    </>}</Feed></Panel>
  </>;
}
type TrafficEntry={id:string;state:string;entityId:string;reason:string;kind:string;createdAt:string;cycle?:string;commandBytes?:number;responseBytes?:number;correlationId:string};
type Forecast={corridor:string;score:number;current:number;targetAt:string;predictedAt:string;source:string;modelVersion:string;mae:number};
type Decision={entityId:string;result:string;reason:string;occurredAt:string;elapsedMs?:number;before?:{version:number};after?:{version:number};correlationId:string};
export function Traffic() {
  const live=useFeed<Live>('telemetry/live',4500);
  const catalog=useFeed<Catalog>('routing/catalog');
  const feed=useFeed<{priority:TrafficEntry[];forecasts:Forecast[];decisions:Decision[];controller:{disabled:boolean};incidents:{entityId:string;reason:string;occurredAt:string}[]}>('traffic/overview',4500);
  const action=useAction();
  const [mode,setMode]=useState('');
  const [selected,setSelected]=useState('');
  const [decision,setDecision]=useState<Decision>();
  return <div className="traffic-page"><PageHeader section="Control operativo" title="Centro de tráfico" description="Supervisa posiciones observadas, prioridad semafórica y desvíos activos."><span className="lab-label"><i/> Controlador de laboratorio</span></PageHeader>
    <div className="control-stats">{[[live.data?.vehicles.length??0,'Vehículos observados'],[live.data?.vehicles.filter(v=>(v.delaySec??0)>300).length??0,'Retrasos > 5 min'],[feed.data?.priority.filter(p=>['ACCEPTED','EXECUTING','REQUESTED'].includes(p.state)).length??0,'Prioridades activas'],[feed.data?.incidents.length??0,'Incidencias registradas']].map(([value,label])=><div key={label}><span className="icon-tile"><Bus/></span><div><strong>{value}</strong><p>{label}</p></div></div>)}</div><div className="planner-grid traffic-grid">
      <Panel title="Estado de la red"><div className="content-pad">
        <Field id="traffic-mode" label="Modo de transporte"><select value={mode} id="traffic-mode" onChange={e=>setMode(e.target.value)}><option value="">Todos</option><option value="bus">Bus</option><option value="metro">Metro</option></select></Field>
        <Feed feed={live}>{data=><><p className="small">Consulta {localTime(data.asOf)} · Frescura hasta {data.freshSeconds} s</p>
          {data.vehicles.length?data.vehicles.filter(v=>!mode||v.mode===mode).map(v=><Row key={v.vehicleId} title={<><Mode mode={v.mode}/> {v.vehicleId}</>}
            detail={<>{localTime(v.observedAt)} · {v.fresh?'Actualizado':'GPS desactualizado'}</>}>{v.delaySec!==undefined&&<span className="tag warning">{Math.max(0,Math.round(v.delaySec/60))} min de retraso</span>}</Row>):<Empty title="Sin posiciones operativas">Esperando observaciones GPS de laboratorio.</Empty>}</>}</Feed>
      </div></Panel>
      <MapPanel illustrated points={catalog.data?.points} links={catalog.data?.links.filter(l=>!mode||l.mode===mode)} vehicles={live.data?.vehicles.filter(v=>!mode||v.mode===mode)} title="Mapa operativo"/>
    </div>
    <Feed feed={feed}>{data=><>
      <Panel className="wide-panel" title="Prioridad semafórica" description="Solicitudes del simulador con confirmación bidireccional." action={<Badge state={data.controller.disabled?'disabled':'enabled'}/>}>
        <DataTable label="Solicitudes semafóricas" rows={data.priority} columns={[
          {accessorKey:'entityId',header:'Unidad'},{id:'kind',header:'Causa',cell:({row})=>row.original.kind==='EMERGENCY'?'Emergencia':'Retraso observado'},
          {id:'state',header:'Estado',cell:({row})=><Badge state={row.original.state}/>},{id:'bytes',header:'Comando / respuesta',cell:({row})=>row.original.commandBytes?row.original.commandBytes+' / '+row.original.responseBytes+' bytes':'Pendiente'},
          {id:'show',header:'Detalle',cell:({row})=><button className="text-button" onClick={()=>setSelected(row.original.id)}>Ver solicitud</button>},
        ]}/>
        {selected&&data.priority.find(v=>v.id===selected)&&<div className="content-pad detail-panel">
          {data.priority.filter(v=>v.id===selected).map(v=><div key={v.id}><h3>{v.entityId}</h3><p>{v.reason}</p><p className="small">{dateTime(v.createdAt)} · {v.cycle==='LOCAL_SAFE'?'Ciclo local seguro confirmado':'Esperando estado del controlador'} · {v.correlationId}</p>
            {v.state==='REQUESTED'&&<ReasonForm label="Cancelar solicitud" submit={reason=>void action.run('traffic/cancel',{id:v.id,reason})} busy={action.pending}/>}</div>)}
        </div>}
        <details className="settings margin-box"><summary>{data.controller.disabled?'Habilitar automatización local':'Suspender automatización local'}</summary>
          <div className="detail-body"><ReasonForm label={data.controller.disabled?'Habilitar':'Suspender'} submit={reason=>void action.run('traffic/suspend',{disabled:!data.controller.disabled,reason})} busy={action.pending}/></div></details>
        <div className="feedback-wrap"><Feedback action={action}/></div>
      </Panel>
      <div className="split-grid wide-panel">
        <Panel title="Pronóstico a 30 minutos" description="Observación e inferencia del modelo por corredor.">
          {data.forecasts.length?<div className="rows">{data.forecasts.slice(0,8).map((p,i)=><Row key={p.corridor+i} title={p.corridor} detail={<>{localTime(p.targetAt)} · {p.source}<br/>{p.modelVersion} · MAE {p.mae.toFixed(3)}</>}>
            <span className="tag neutral">{Math.round(p.current*100)}% observado</span><span className="tag info">{Math.round(p.score*100)}% previsto</span></Row>)}</div>:<Empty title="Sin pronósticos vigentes">El modelo necesita observaciones recientes de un servicio activo.</Empty>}
        </Panel>
        <Panel title="Desvíos e incidencias" description="Estados registrados después de calcular o aplicar una nueva versión.">
          {data.decisions.length||data.incidents.length?<div className="rows">{data.decisions.map((d,i)=><Row key={i} title={d.entityId} detail={d.reason}><Badge state={d.result}/><button className="text-button" onClick={()=>setDecision(d)}>Ver decisión</button></Row>)}
            {data.incidents.map((d,i)=><Row key={'inc-'+i} title={d.entityId} detail={d.reason}><Badge state="REPORTED"/></Row>)}</div>:<Empty title="Sin decisiones registradas">Las anomalías evaluadas aparecerán con su resultado.</Empty>}
          {decision&&<div className="content-pad detail-panel"><strong>Ruta v{decision.before?.version} → {decision.after?'v'+decision.after.version:'se conserva'}</strong><p>{decision.reason}</p>
            <p className="small">{decision.elapsedMs===undefined?'Aplicación sin registrar':decision.elapsedMs+' ms de detección a aplicación'} · {decision.correlationId}</p></div>}
        </Panel>
      </div>
    </>}</Feed></div>;
}
type FleetVehicle={id:string;name:string;mode:string;org:string;station:string;battery:number|null;state:string;deviceId?:string};
export function Provider({actor}:{actor:Actor}) {
  const feed=useFeed<{vehicles:FleetVehicle[];incidents:{id:string;vehicleId:string;detail:string;at:string;evidence?:string}[];usage:{id:string;vehicleId:string;state:string;expiresAt:string}[]}>('shared-mobility/provider-fleet',5000);
  const [searchParams]=useSearchParams();
  const action=useAction();
  const [scope,setScope]=useState('');
  const [search,setSearch]=useState('');
  const [kind,setKind]=useState('');
  const [selected,setSelected]=useState(()=>searchParams.get('selected')??'');
  return <div className="fleet-page"><PageHeader section="Movilidad compartida" title="Mi flota" description="Gestiona disponibilidad, incidencias y mantenimiento de tu organización.">
    <div className="actions"><span className="lab-label">{actor.org}</span><NavLink className="button primary" to="/proveedor/flota/registrar"><Plus size={16}/> Registrar vehículo</NavLink></div></PageHeader>
    <Feed feed={feed}>{data=>{
      const current=data.vehicles.find(v=>v.id===selected)??data.vehicles[0];
      const list=data.vehicles.filter(v=>(!scope||scope===v.state)&&(!kind||v.mode===kind)&&(!search||v.name.toLowerCase().includes(search.toLowerCase())||v.id.toLowerCase().includes(search.toLowerCase())));
      return <><div className="fleet-stats">{[['','Unidades totales'],['AVAILABLE','Disponibles'],['PENDING_VERIFICATION','Pendientes'],['RESERVED','Reservadas'],['IN_USE','En uso'],['MAINTENANCE','Mantenimiento']].map(([state,label])=><div key={label}><span className="icon-tile"><Bus/></span><div><strong>{data.vehicles.filter(v=>!state||v.state===state).length}</strong><p>{label}</p></div></div>)}</div><div className="split-grid fleet-workspace"><Panel title="Inventario">
        <div className="filter-bar"><Field id="fleet-search" label="Buscar unidad"><input id="fleet-search" value={search} onChange={e=>setSearch(e.target.value)}/></Field>
          <Field id="fleet-state" label="Estado"><select id="fleet-state" value={scope} onChange={e=>setScope(e.target.value)}><option value="">Todos</option>
            <option value="AVAILABLE">Disponible</option><option value="PENDING_VERIFICATION">Pendiente de verificación</option><option value="IN_USE">En uso</option><option value="MAINTENANCE">Mantenimiento</option></select></Field></div>
        <div className="filter-bar"><Field id="fleet-kind" label="Tipo"><select id="fleet-kind" value={kind} onChange={e=>setKind(e.target.value)}><option value="">Todos los tipos</option><option value="scooter">Scooter</option><option value="bicycle">Bicicleta</option></select></Field><button className="button secondary" onClick={()=>{setSearch('');setScope('');setKind('');}}>Limpiar filtros</button></div><DataTable label="Inventario de tu organización" rows={list} columns={[{accessorKey:'name',header:'Unidad'},
          {id:'mode',header:'Modo',cell:({row})=><Mode mode={row.original.mode}/>},{id:'state',header:'Estado',cell:({row})=><Badge state={row.original.state}/>},
          {id:'battery',header:'Batería (%)',cell:({row})=>row.original.battery===null?'Sin telemetría aún':row.original.battery+'%'},{accessorKey:'station',header:'Ubicación operativa'},{id:'open',header:'Detalle',cell:({row})=><button className="text-button" onClick={()=>setSelected(row.original.id)}>Abrir unidad</button>}]} />
      </Panel>
      <Panel title={current?.name??'Detalle de flota'} description={current?'Información y acciones de la unidad seleccionada.':'Abre una unidad para consultar su estado e incidencias.'}>
        {current?<div className="content-pad flow-stack"><div className="review-strip"><div><small>Batería</small><strong>{current.battery===null?'Sin telemetría aún':current.battery+'%'}</strong></div><div><small>Estado operativo</small><Badge state={current.state}/></div>{current.deviceId&&<div><small>Dispositivo GPS</small><strong>{current.deviceId}</strong></div>}</div>
          {current.state==='PENDING_VERIFICATION'&&<VerifyDevicePanel vehicleId={current.id} deviceId={current.deviceId}/>}
          <details className="settings"><summary>Registrar daño</summary><div className="detail-body"><DamageForm key={current.id} vehicleId={current.id}/></div></details>
          {['MAINTENANCE','OUT_OF_SERVICE'].includes(current.state)&&<div className="flow-stack">
            <ReasonForm label={current.state==='MAINTENANCE'?'Confirmar reparación':'Rehabilitar para inspección'} busy={action.pending} submit={reason=>void action.run('shared-mobility/maintenance',{
              vehicleId:current.id,action:current.state==='MAINTENANCE'?'repair':'recover',reason},()=>action.setMessage('Estado del vehículo actualizado.'))}/>
            {current.state==='MAINTENANCE'&&<details className="settings"><summary>Retirar unidad</summary><div className="detail-body">
              <ReasonForm label="Confirmar retiro" busy={action.pending} submit={reason=>void action.run('shared-mobility/maintenance',{vehicleId:current.id,action:'retire',reason})}/></div></details>}
          </div>}
          <Feedback action={action}/>
          <h3>Incidencias</h3>{data.incidents.filter(i=>i.vehicleId===current.id).map(i=><Row key={i.id} title={i.detail} detail={dateTime(i.at)}>{i.evidence&&<img className="damage-evidence-preview" src={i.evidence} alt="Evidencia del daño reportado"/>}</Row>)}
          <h3>Operaciones de uso</h3>{data.usage.filter(u=>u.vehicleId===current.id).map(u=><Row key={u.id} title={dateTime(u.expiresAt)}><Badge state={u.state}/></Row>)}
        </div>:<Empty title="Sin unidad seleccionada"/>}
      </Panel></div></>;
    }}</Feed></div>;
}
type Operation={tripId:string;state:string;reference?:string;updatedAt:string;amount:number;captured:number};
export function Finance({format}:{format:(n:number)=>string}) {
  const feed=useFeed<Operation[]>('payments/operations',6000);
  const [selected,setSelected]=useState('');
  const action=useAction();
  return <><PageHeader section="Finanzas" title="Conciliación de pagos" description="Consulta referencias, importes y resultados del libro de laboratorio."/>
    <Panel title="Operaciones registradas"><Feed feed={feed}>{values=><>
      <DataTable label="Operaciones financieras" rows={values} columns={[
        {id:'ref',header:'Referencia',cell:({row})=><span className="breakable">{row.original.reference??row.original.tripId}</span>},
        {id:'amount',header:'Importe solicitado',cell:({row})=>format(row.original.amount)},
        {id:'state',header:'Estado',cell:({row})=><Badge state={row.original.state}/>},
        {id:'review',header:'Acciones',cell:({row})=>row.original.state==='RECONCILIATION'?<button className="text-button" onClick={()=>setSelected(row.original.tripId)}>Revisar conciliación</button>:null},
      ]}/>
      {values.some(v=>v.tripId===selected&&v.state==='RECONCILIATION')&&<div className="content-pad">
        <ReasonForm label="Conciliar con la entidad" busy={action.pending} submit={reason=>void action.run('payments/reconcile',{tripId:selected,reason},v=>action.setMessage(v.state==='RECONCILIATION'?'La entidad aún no confirma la operación.':'Conciliación confirmada.'))}/></div>}
      <div className="feedback-wrap"><Feedback action={action}/></div></>}</Feed></Panel></>;
}
const provisioning=z.object({name:z.string().trim().min(3),email:z.email(),password:z.string().min(8).max(128),role:z.string().min(1),org:z.string().regex(/^[a-z0-9-]{2,50}$/)});
export function Admin() {
  const feeds=useFeed<{name:string;ready:boolean}[]>('health',8000);
  const accounts=useFeed<(Actor&{email:string;enabled:boolean})[]>('identity/accounts',8000);
  const action=useAction();
  const {register,handleSubmit,formState:{errors},reset}=useForm<z.infer<typeof provisioning>>({resolver:zodResolver(provisioning),defaultValues:{role:'driver',org:'transit'}});
  return <><PageHeader section="Administración" title="Configuración y accesos" description="Provisiona perfiles internos y consulta la salud del laboratorio."/>
    <div className="split-grid"><Panel title="Cuentas"><Feed feed={accounts}>{users=><div className="rows">{users.map(user=><Row key={user.id} title={user.name} detail={<>{user.email} · {user.org}</>}>
      <Badge state={user.enabled?'enabled':'disabled'}/>{user.id!=='admin'&&<Confirm secondary label={user.enabled?'Deshabilitar':'Habilitar'} title="Cambiar acceso de la cuenta"
        onConfirm={()=>void action.run('identity/account-state',{email:user.email,enabled:!user.enabled})}><p>{user.name} · {user.email}</p></Confirm>}</Row>)}</div>}</Feed></Panel>
      <Panel title="Provisionar cuenta"><div className="content-pad"><Form onSubmit={handleSubmit(data=>void action.run('identity/accounts',data,()=>{reset();action.setMessage('Cuenta provisionada.');}))}>
        <Field id="account-name" label="Nombre" error={errors.name?.message}><input id="account-name" {...register('name')}/></Field>
        <Field id="account-email" label="Correo" error={errors.email?.message}><input id="account-email" type="email" {...register('email')}/></Field>
        <Field id="account-pass" label="Contraseña inicial" help="Al menos ocho caracteres." error={errors.password?.message}><input type="password" id="account-pass" autoComplete="new-password" {...register('password')}/></Field>
        <Field id="account-role" label="Rol"><select id="account-role" {...register('role')}>
          <option value="driver">Conductor</option><option value="traffic">Operador de tráfico</option><option value="provider">Proveedor</option><option value="authority">Autoridad</option>
          <option value="analyst">Analista</option><option value="finance">Finanzas</option><option value="auditor">Auditor</option><option value="admin">Administrador</option></select></Field>
        <Field id="account-org" label="Organización" help="Usa el código corto de la organización." error={errors.org?.message}><input id="account-org" {...register('org')}/></Field>
        <button className="button primary" disabled={action.pending}><ShieldCheck size={17}/> Provisionar</button>
      </Form><Feedback action={action}/></div></Panel></div>
    <Panel className="wide-panel" title="Integraciones y servicios"><Feed feed={feeds}>{states=><div className="rows">{states.map(state=><Row key={state.name} title={<><Wifi size={16}/> {state.name}</>}><Badge state={state.ready?'READY':'DEGRADED'}/></Row>)}</div>}</Feed></Panel>
  </>;
}
