import {useEffect,useState} from 'react';
import {Link as NavLink,useNavigate} from 'react-router-dom';
import {useForm} from 'react-hook-form';
import {zodResolver} from '@hookform/resolvers/zod';
import {z} from 'zod';
import {QRCodeSVG} from 'qrcode.react';
import {ArrowDownUp,ArrowRight,Bike,Bus,CarFront,Check,ChevronRight,Clock3,Coins,Footprints,Leaf,LocateFixed,MapPin,Route as RouteIcon,ScanLine,Search,TrainFront,TriangleAlert,Wallet as WalletIcon,Zap} from 'lucide-react';
import {api,dateTime,download,formatMoney,localTime,modeNames,useAction,useFeed,type Actor} from './api';
import {Badge,Confirm,Empty,ErrorSummary,Feedback,Feed,Field,Form,PageHeader,Panel,Row} from './ui';
import {MapPanel,Mode,type Link,type Point,type Vehicle} from './map';
import {RecentTopupsPanel,type WalletData} from './topup';

export type Catalog={points:Point[];links:Link[];source:string};
export type Live={vehicles:Vehicle[];arrivals:{serviceId:string;stopId:string;observedAt:string;mode:string;delaySec:number}[];asOf:string;freshSeconds:number};
type Option={quoteId:string;minutes:number;price:number;co2:number;expiresAt:string;fareVersion:number;legs:Link[];reservation:number};
type Trip={id:string;status:string;funds:string;fareVersion:number;version:number;actual:number;estimated:number;startedAt:string;closedAt?:string;
  receipt?:string;locationAllowed:boolean;sharedPermit?:string;option?:Option;verified:{leg:string;mode:string;channel:string;price:number;at:string}[]};
type Trips={current:Trip|null;history:Trip[]};
type Shared={id:string;name:string;mode:string;station:string;battery:number;state:string;organization:string;stationName:string};
type Reservation={id:string;vehicleId:string;tripId:string;state:string;expiresAt:string;destination?:string;fault?:boolean;price?:number};
const tripsPath='routing/trips';
const travelIcons={bus:Bus, metro:TrainFront, bicycle:Bike, scooter:Bike, walk:Footprints, carpool:CarFront};
const transferCount=(legs:Link[])=>{
  const vehicles=legs.filter(leg=>leg.mode!=='walk').map(leg=>leg.serviceId??leg.mode);
  return vehicles.filter((id,index)=>index>0&&vehicles[index-1]!==id).length;
};
function TravelIcon({mode}:{mode:string}) {
  const Icon=travelIcons[mode as keyof typeof travelIcons]??RouteIcon;
  return <span className={'travel-icon travel-'+mode}><Icon size={17} aria-hidden="true"/></span>;
}
const planner=z.object({origin:z.string().min(1,'Elige un origen.'),destination:z.string().min(1,'Elige un destino.'),via:z.string(),
  criteria:z.enum(['fastest','cheapest','cleanest']),departure:z.string(),modes:z.array(z.string()).min(1,'Selecciona al menos un modo.')})
  .refine(data=>!data.origin||data.origin!==data.destination,{path:['destination'],message:'El destino debe ser distinto del origen.'})
  .refine(data=>!data.via||![data.origin,data.destination].includes(data.via),{path:['via'],message:'La parada intermedia debe ser distinta del origen y del destino.'});

export function Planner({actor}:{actor?:Actor}) {
  const catalog=useFeed<Catalog>('routing/catalog');
  const live=useFeed<Live>('telemetry/live',12000);
  const current=useFeed<Trips>(tripsPath,7000,Boolean(actor));
  const navigate=useNavigate();
  const action=useAction();
  const startup=useAction();
  const [routes,setRoutes]=useState<Option[]|null>(null);
  const [selected,setSelected]=useState<Option|null>(null);
  const [attempt,setAttempt]=useState(0);
  const [choosing,setChoosing]=useState<'origin'|'destination'>('origin');
  const [consent,setConsent]=useState(false);
  const {register,handleSubmit,formState:{errors},watch,setValue}=useForm<z.infer<typeof planner>>({resolver:zodResolver(planner),
    defaultValues:{origin:'central',destination:'civico',via:'',criteria:'fastest',departure:'',modes:['walk','bus','metro','scooter','bicycle','carpool']},shouldFocusError:false});
  const origin=watch('origin'),destination=watch('destination');
  const change=(where:'origin'|'destination',point:Point)=>{
    setValue(where,point.id,{shouldDirty:true,shouldValidate:true});
    setChoosing(where==='origin'?'destination':'origin');
  };
  const plan=handleSubmit(({departure,via,...values})=>void action.run<{routes:Option[]}>('routing/plan',{
    ...values,via:via||undefined,departureAt:departure?new Date(departure+'-04:00').toISOString():undefined,
  },result=>{setRoutes(result.routes);setSelected(result.routes[0]??null);}),()=>setAttempt(n=>n+1));
  const begin=()=>selected&&void startup.run<Trip>('routing/start',{quoteId:selected.quoteId,locationAllowed:consent},trip=>{
    if(trip.status==='CANCELLED') startup.setMessage('La operación quedó cancelada. Consulta tu saldo en Pagos.');
    else navigate('/app/viajes');
  });
  const nodes=catalog.data?.points??[];
  const name=(id:string)=>nodes.find(p=>p.id===id)?.name??id;
  const results=routes??[];
  const modesInCatalog=Object.entries(modeNames);
  return <div className="journey-page">
    <div className="planner-grid planner-workspace">
      <Panel className="journey-panel">
        <header className="journey-title"><RouteIcon size={31}/><div><h1>Planifica tu viaje</h1><p>Encuentra una ruta multimodal por la ciudad.</p></div></header>
        <Form onSubmit={plan}>
          <ErrorSummary errors={Object.fromEntries(Object.entries(errors).map(([key,value])=>[key,value.message]))} attempt={attempt}/>
          <div className="stop-group">
            <Field id="origin" label="Origen" error={errors.origin?.message}><div className="decor-input"><LocateFixed size={18}/><select id="origin" {...register('origin')} value={origin} onFocus={()=>setChoosing('origin')} aria-invalid={Boolean(errors.origin)} aria-describedby={errors.origin?'origin-error':undefined}>
              <option value="">Elige una parada</option>{nodes.map(p=><option key={p.id} value={p.id}>{p.name}</option>)}</select></div></Field>
            <button type="button" className="icon-button swap" aria-label="Intercambiar origen y destino" onClick={()=>{setValue('origin',destination,{shouldDirty:true});setValue('destination',origin,{shouldDirty:true});}}><ArrowDownUp size={17}/></button>
            <Field id="destination" label="Destino" error={errors.destination?.message}><div className="decor-input accent-field"><MapPin size={18}/><select id="destination" {...register('destination')} value={destination} onFocus={()=>setChoosing('destination')} aria-invalid={Boolean(errors.destination)} aria-describedby={errors.destination?'destination-error':undefined}>
              <option value="">Elige una parada</option>{nodes.map(p=><option key={p.id} value={p.id}>{p.name}</option>)}</select></div></Field>
          </div>
          <Field id="via" label="Vía (opcional)" error={errors.via?.message}><div className="decor-input"><RouteIcon size={18}/><select id="via" {...register('via')} aria-invalid={Boolean(errors.via)} aria-describedby={errors.via?'via-error':undefined}>
            <option value="">Sin parada intermedia</option>{nodes.filter(p=>p.id!==origin&&p.id!==destination).map(p=><option key={p.id} value={p.id}>{p.name}</option>)}</select></div></Field>
          <Field id="departure" label="Fecha y hora de salida" help="Deja vacío para salir ahora. Hora de Bolivia."><input type="datetime-local" id="departure" {...register('departure')} aria-describedby="departure-help"/></Field>
          <fieldset className="planner-section"><legend>Criterio de búsqueda</legend><div className="criterion-list">
            {([{value:'fastest',label:'Más rápido',Icon:Zap},{value:'cheapest',label:'Menor costo',Icon:Coins},{value:'cleanest',label:'Menor CO₂',Icon:Leaf}] as const).map(({value,label,Icon})=><label key={value}>
              <input type="radio" value={value} {...register('criteria')}/><Icon size={19}/><span>{label}</span></label>)}
          </div></fieldset>
          <fieldset className="planner-section"><legend>Preferencias de transporte</legend><div className="planner-modes">
            {modesInCatalog.map(([mode,text])=><label key={mode}><input type="checkbox" value={mode} {...register('modes')}/><TravelIcon mode={mode}/>{text}</label>)}
          </div></fieldset>
          <button type="submit" className="button primary full" disabled={action.pending||!nodes.length}><Search size={18}/> Buscar rutas</button>
          <Feedback action={action}/>
        </Form>
      </Panel>
      <div className="map-column planner-results">
        {catalog.isError?<Feed feed={catalog}>{()=>null}</Feed>:<MapPanel points={nodes} links={catalog.data?.links} active={selected?.legs} vehicles={live.data?.vehicles} focused={selected?'':origin}
          endpoints={selected?.legs.length?[selected.legs[0].from,selected.legs.at(-1)!.to]:[origin,destination]}
          choose={point=>change(choosing,point)} illustrated/>}
        <Panel title="Alternativas de viaje" action={results.length>0?<span className="small">{results.length} {results.length===1?'opción':'opciones'}</span>:undefined} className="route-panel">
      {routes===null?<p className="route-placeholder">Busca rutas para comparar tiempo, costo y emisiones.</p>:results.length===0?<Empty title="No hay un recorrido con estas opciones">Cambia las paradas o permite otros modos de transporte.</Empty>:<>
        <div className="choices" aria-label="Alternativas calculadas">{results.map(route=><button type="button" className={'choice '+(selected?.quoteId===route.quoteId?'selected':'')} key={route.quoteId}
          aria-pressed={selected?.quoteId===route.quoteId} onClick={()=>setSelected(route)}>
          <span className="choice-selector" aria-hidden="true"/>
          <span className="choice-duration"><strong>{route.minutes} min</strong><small>{transferCount(route.legs)?transferCount(route.legs)+' transbordo'+(transferCount(route.legs)>1?'s':''):'Sin transbordos'}</small></span>
          <span className="choice-modes">{route.legs.filter((leg,index)=>index===0||leg.mode!==route.legs[index-1].mode).map((leg,index)=><span key={leg.id} className="choice-step">{index>0&&<ArrowRight size={14} aria-hidden="true"/>}<span><TravelIcon mode={leg.mode}/><small>{modeNames[leg.mode]}</small></span></span>)}</span>
          <span className="choice-cost"><strong>{formatMoney(route.price)}</strong><small><Leaf size={14}/> {route.co2} g CO₂</small></span>
        </button>)}</div>
        {selected&&<details className="settings route-review" open><summary>Detalle del itinerario</summary><div className="detail-body">
          <ol className="timeline">{selected.legs.map(leg=><li key={leg.id}><Mode mode={leg.mode}/><strong>{name(leg.from)} <ChevronRight size={13}/> {name(leg.to)}</strong><small>{leg.minutes} min · {formatMoney(leg.price)} · {leg.co2} g CO₂</small></li>)}</ol>
          <p className="small">Tarifa v{selected.fareVersion} · Cotización válida hasta {localTime(selected.expiresAt)}</p>
          {actor&&!current.data?.current&&<label className="checkbox-line"><input checked={consent} onChange={e=>setConsent(e.target.checked)} type="checkbox"/> Permitir ubicación temporal durante el viaje</label>}
          <Feedback action={startup}/>
          {actor?current.data?.current?<NavLink className="button secondary" to="/app/viajes">Continuar viaje activo</NavLink>:<Confirm label="Revisar e iniciar viaje" title="Revisa tu viaje antes de iniciar" onConfirm={begin} disabled={startup.pending}>
            <p>{selected.legs.length} tramos · {selected.minutes} minutos · {formatMoney(selected.price)} estimados.</p>
            <p>Se reservarán hasta {formatMoney(selected.reservation)}. Al finalizar se cobrará el valor de los tramos utilizados y se liberará el excedente.</p>
          </Confirm>:<NavLink to="/ingresar" className="button primary">Inicia sesión para viajar <ArrowRight size={16}/></NavLink>}
        </div></details>}
      </>}
        </Panel>
      </div>
    </div>
    <Panel className="wide-panel" title="Llegadas observadas" description="Registros confirmados por GPS de vehículos. La hora futura depende del servicio.">
      <Feed feed={live}>{data=>data.arrivals.length?<div className="rows">{data.arrivals.slice(0,4).map(arrival=><Row key={arrival.serviceId+arrival.stopId}
        title={name(arrival.stopId)} detail={<><Mode mode={arrival.mode}/> · {arrival.serviceId}</>}><span>{localTime(arrival.observedAt)}</span><span className="tag info">Observada</span></Row>)}</div>:
      <Empty title="La red aún no registra llegadas">Los datos aparecerán al recibir observaciones del emulador GPS.</Empty>}</Feed>
    </Panel>
  </div>;
}

export function TripsScreen() {
  const feed=useFeed<Trips>(tripsPath,4000);
  const catalog=useFeed<Catalog>('routing/catalog');
  const live=useFeed<Live>('telemetry/live',10000);
  const action=useAction();
  const [ticket,setTicket]=useState<{credential:string;point:string;channel:string;expiresAt:string}|null>(null);
  const [showLocation,setShowLocation]=useState(false);
  const [gpsStatus,setGpsStatus]=useState('');
  const active=feed.data?.current;
  useEffect(()=>{
    if(!active?.locationAllowed||active.status!=='ACTIVE'||!showLocation||!navigator.geolocation) return;
    const watch=navigator.geolocation.watchPosition(pos=>{
      void api('routing/location',{tripId:active.id,version:active.version,position:{lat:pos.coords.latitude,lon:pos.coords.longitude}})
        .then(()=>setGpsStatus('Posición temporal recibida.'),()=>setGpsStatus('La captura temporal no está disponible.'));
    },()=>setGpsStatus('El navegador no concedió acceso a la ubicación.'),{maximumAge:5000,timeout:12000});
    return()=>navigator.geolocation.clearWatch(watch);
  },[active?.id,active?.version,active?.status,active?.locationAllowed,showLocation]);
  const name=(id:string)=>catalog.data?.points.find(p=>p.id===id)?.name??id;
  const legs=active?.option?.legs??[];
  const verified=new Map(active?.verified.map(item=>[item.leg,item]));
  const nextLeg=legs.find(leg=>!verified.has(leg.id));
  const vehicles=live.data?.vehicles.filter(vehicle=>legs.some(leg=>leg.serviceId===vehicle.serviceId))??[];
  const currentVehicle=nextLeg?.serviceId?vehicles.find(vehicle=>vehicle.serviceId===nextLeg.serviceId&&vehicle.fresh):undefined;
  const nextEta=currentVehicle?.nextStopId===nextLeg?.to?currentVehicle?.estimatedAt:undefined;
  const remaining=legs.filter(leg=>!verified.has(leg.id)).reduce((total,leg)=>total+leg.minutes,0);
  const delay=currentVehicle?.delaySec;
  const transferStops=transferCount(legs);
  return <>
    <header className="journey-title trip-title"><Bus size={35}/><div><div className="trip-heading"><h1>{active?.status==='ACTIVE'?'Viaje en curso':'Mis viajes'}</h1>{active&&<Badge state={active.status}/>}</div>
      <p>Consulta el progreso, los transbordos y la próxima parada.</p></div></header>
    {active?.status==='ACTIVE'&&legs.length>0&&<>
      <div className="active-trip-workspace">
        <Panel title="Progreso del viaje" action={<span className="small">{verified.size} de {legs.length} tramos</span>} className="trip-progress">
          <progress aria-label="Tramos validados" value={verified.size} max={legs.length}/>
          <ol className="trip-stops">
            <li><span className="trip-stop-icon"><MapPin size={17}/></span><div><strong>{name(legs[0].from)}</strong><small>Origen · {localTime(active.startedAt)}</small></div></li>
            {legs.map((leg,index)=>{
              const recorded=verified.get(leg.id);
              const upcoming=leg.id===nextLeg?.id;
              const next=legs[index+1];
              const transfer=next&&leg.mode!=='walk'&&next.mode!=='walk'&&(leg.serviceId??leg.mode)!==(next.serviceId??next.mode);
              return <li key={leg.id} className={upcoming?'trip-stop-current':undefined}><TravelIcon mode={leg.mode}/><div>
                <small>{recorded?'Tramo validado':upcoming?'Próxima parada':!next?'Destino':transfer?'Transbordo a '+modeNames[next.mode]:modeNames[leg.mode]}</small>
                <strong>{name(leg.to)}</strong></div>
                <span className="trip-stop-time">{recorded?<><Check size={17}/> {localTime(recorded.at)}</>:upcoming&&nextEta?localTime(nextEta):null}</span>
              </li>;
            })}
          </ol>
        </Panel>
        <MapPanel points={catalog.data?.points} active={legs} vehicles={vehicles} title="Seguimiento del viaje"
          endpoints={[legs[0].from,legs.at(-1)!.to]} illustrated/>
      </div>
      <div className="trip-stats">
        <div><Clock3 size={21}/><span>Tiempo restante estimado<strong>{remaining} min</strong></span></div>
        <div><RouteIcon size={21}/><span>Transbordos<strong>{transferStops}</strong></span></div>
        <div><WalletIcon size={21}/><span>Consumo registrado<strong>{formatMoney(active.actual)}</strong></span></div>
        <div className={delay!==undefined&&delay>0?'trip-delay':undefined}><TriangleAlert size={21}/><span>Estado en ruta<strong>{delay===undefined?'Sin dato reciente':delay>0?'Retraso de '+Math.ceil(delay/60)+' min':'Sin retraso observado'}</strong></span></div>
      </div>
    </>}
    <Feed feed={feed}>{data=><>
      <Panel title={active?.status==='ACTIVE'?'Validaciones y cierre':'Viaje actual'} className="wide-panel" action={data.current&&<Badge state={data.current.status}/>}>
        {data.current?<div className="content-pad">
          <div className="review-strip"><div><small>Estado financiero</small><Badge state={data.current.funds}/></div><div><small>Consumo registrado</small><strong>{formatMoney(data.current.actual)}</strong></div><div><small>Reserva inicial · tarifa v{data.current.fareVersion}</small><strong>{formatMoney(data.current.estimated)}</strong></div></div>
          {data.current.status==='PENDING_PAYMENT'&&<Confirm label="Cancelar inicio" secondary title="Cancelar el viaje pendiente" disabled={action.pending}
            onConfirm={()=>void action.run('routing/close',{tripId:data.current!.id},()=>action.setMessage('Consulta la liberación de fondos en el historial.'))}>
            <p>El viaje no se activará y la entidad verificará si hay fondos que liberar.</p></Confirm>}
          {data.current.status==='ACTIVE'&&<><ol className="timeline journey-timeline">
            {data.current.option?.legs.map(leg=>{
              const validation=data.current?.verified.find(item=>item.leg===leg.id);
              return <li key={leg.id}><Mode mode={leg.mode}/><strong>{name(leg.from)} <ChevronRight size={14}/> {name(leg.to)}</strong>
                {validation?<span className="tag success"><Check size={15}/> Validado {localTime(validation.at)}</span>:['bicycle','scooter'].includes(leg.mode)?
                  <NavLink to="/app/movilidad" className="button secondary"><Bike size={16}/> Reservar unidad</NavLink>:<div className="actions">
                  <button disabled={action.pending} className="button secondary" onClick={()=>void action.run('routing/validate',{tripId:data.current!.id,leg:leg.id},()=>action.setMessage('Tramo validado.'))}>Validar en app</button>
                  {['QR','NFC'].map(channel=><button disabled={action.pending} key={channel} className="button quiet" onClick={()=>void action.run('routing/reader-ticket',{tripId:data.current!.id,leg:leg.id,channel},setTicket)}><ScanLine size={16}/> {channel}</button>)}
                </div>}</li>;
            })}
          </ol>
          {ticket&&<div className="callout info"><ScanLine/><div><strong>Credencial de lector {ticket.channel} · laboratorio</strong><p>Vence a las {localTime(ticket.expiresAt)} en {name(ticket.point)}.</p>
            {ticket.channel==='QR'&&<QRCodeSVG value={ticket.credential} title="Código QR temporal de validación" size={132} marginSize={3}/>}<code className="breakable">{ticket.credential}</code>
            <button className="text-button" onClick={()=>setTicket(null)}>Ocultar credencial</button></div></div>}
          {data.current.locationAllowed&&<div className="actions"><button className="button secondary" onClick={()=>setShowLocation(true)}><LocateFixed size={17}/> Activar ubicación en este navegador</button>
            <button className="button quiet" disabled={action.pending} onClick={()=>{setShowLocation(false);void action.run('routing/revoke-location',{tripId:data.current!.id},()=>{setGpsStatus('');action.setMessage('Ubicación revocada y depurada.');});}}>Revocar ubicación</button><span role="status">{gpsStatus}</span></div>}
          <div className="actions end"><Confirm label="Finalizar viaje" title="Finalizar y liquidar el consumo" onConfirm={()=>{setTicket(null);setShowLocation(false);void action.run('routing/close',{tripId:data.current!.id},result=>action.setMessage(result.status==='CLOSED_PAYMENT_PENDING'?'Viaje cerrado. Pago en conciliación.':'Consulta el resultado en tu historial.'));}} disabled={action.pending||Boolean(data.current.sharedPermit)}>
            <p>El importe registrado es {formatMoney(data.current.actual)}. Se detendrá la captura de ubicación al cerrar.</p></Confirm></div>
          {data.current.sharedPermit&&<p className="small">Devuelve o cancela la unidad compartida antes de cerrar el viaje.</p>}</>}
          <Feedback action={action}/>
        </div>:<Empty title="No tienes un viaje activo"><NavLink className="text-button" to="/app/mapa">Calcular un recorrido</NavLink></Empty>}
      </Panel>
      <Panel className="wide-panel" title="Historial y recibos">{data.history.length?<div className="rows">{data.history.map(trip=><Row key={trip.id} title={formatMoney(trip.actual)}
        detail={<>{dateTime(trip.closedAt??trip.startedAt)} · tarifa v{trip.fareVersion}</>}><Badge state={trip.status}/>
        {trip.receipt&&<button className="button secondary" onClick={()=>download('urbanflow-recibo-'+trip.id,{referencia:trip.receipt,importe:trip.actual,moneda:'BOB',tarifa:trip.fareVersion,fecha:trip.closedAt,tramos:trip.verified.map(v=>({modo:v.mode,canal:v.channel,importe:v.price}))})}>Descargar recibo</button>}</Row>)}</div>:<Empty title="Tu historial está vacío">Los viajes cerrados y los recibos aparecerán aquí.</Empty>}</Panel>
    </>}</Feed>
  </>;
}
const incidentSchema=z.object({type:z.enum(['brake','wheel','battery','body','other']),detail:z.string().trim().min(8,'Describe el daño en al menos 8 caracteres.').max(300),unsafe:z.boolean()});
export function DamageForm({vehicleId}:{vehicleId:string}) {
  const action=useAction();
  const [attempt,setAttempt]=useState(0);
  const {register,handleSubmit,formState:{errors,isDirty},reset}=useForm<z.infer<typeof incidentSchema>>({resolver:zodResolver(incidentSchema),defaultValues:{type:'other',detail:'',unsafe:false},shouldFocusError:false});
  return <Form onSubmit={handleSubmit(data=>void action.run('shared-mobility/damage',{vehicleId,...data},()=>{reset();action.setMessage('Incidencia registrada.');}),()=>setAttempt(n=>n+1))}>
    <ErrorSummary errors={{'damage-detail':errors.detail?.message}} attempt={attempt}/>
    <Field id="damage-type" label="Tipo de daño"><select id="damage-type" {...register('type')}><option value="brake">Frenos</option><option value="wheel">Ruedas</option><option value="battery">Batería</option><option value="body">Estructura</option><option value="other">Otro</option></select></Field>
    <Field id="damage-detail" label="Descripción" help="Evita incluir datos personales. Máximo 300 caracteres." error={errors.detail?.message}><textarea id="damage-detail" maxLength={300} rows={3} {...register('detail')} aria-invalid={Boolean(errors.detail)} aria-describedby={errors.detail?'damage-detail-error':'damage-detail-help'}/></Field>
    <label className="checkbox-line"><input type="checkbox" {...register('unsafe')}/> El daño impide el uso seguro</label>
    <Feedback action={action}/><div className="actions">{isDirty&&<Confirm label="Descartar cambios" title="Descartar el reporte sin enviarlo" secondary onConfirm={()=>reset()}><p>Se perderá la descripción que ingresaste.</p></Confirm>}<button className="button primary" disabled={action.pending}>Registrar incidencia</button></div>
  </Form>;
}
export function Mobility() {
  const feed=useFeed<{vehicles:Shared[];reservations:Reservation[]}>('shared-mobility/fleet',3000);
  const trips=useFeed<Trips>(tripsPath,4000);
  const catalog=useFeed<Catalog>('routing/catalog');
  const action=useAction();
  const [station,setStation]=useState('');
  const [mode,setMode]=useState('');
  const [search,setSearch]=useState('');
  const [selected,setSelected]=useState<Shared|null>(null);
  useEffect(()=>{if(!selected&&feed.data?.vehicles[0]) setSelected(feed.data.vehicles[0]);},[feed.data,selected]);
  const active=trips.data?.current;
  const names=(id?:string)=>catalog.data?.points.find(p=>p.id===id)?.name??id;
  function device(r:Reservation,command:string) {void action.run<Reservation>('shared-mobility/use',{reservationId:r.id,action:command,station:command==='LOCK'?station:undefined},result=>{
    if(result.state==='IN_USE'&&!result.fault) action.setMessage('Desbloqueo confirmado por el dispositivo de laboratorio.');
    else if(result.state==='RETURNED') action.setMessage('Bloqueo y devolución confirmados. El tramo se acreditará al viaje.');
    else if(result.state==='UNKNOWN') action.setMessage('El estado es incierto. Consulta el dispositivo antes de intentar otra maniobra.');
    else if(result.fault) action.setMessage('El dispositivo rechazó la maniobra. Revisa la reserva.');
  });}
  return <>
    <PageHeader section="Ciudadanía" title="Movilidad compartida" description="Consulta estaciones, reserva una unidad y verifica la devolución desde tu viaje."/>
    <div className="mobility-page"><p className="callout info">Entorno de demostración · Sin integración con dispositivos reales.</p><Feed feed={feed}>{data=><div className="mobility-workspace">
      <Panel title="Unidades de la red" description="La disponibilidad cambia al confirmar cada reserva.">
        <div className="filter-bar"><Field id="mobility-search" label="Buscar por estación o zona"><input id="mobility-search" value={search} onChange={e=>setSearch(e.target.value)} placeholder="Estación o vehículo"/></Field><fieldset className="vehicle-types"><legend>Tipo de vehículo</legend>{[['','Todos'],['bicycle','Bicicletas'],['scooter','Scooters']].map(([value,label])=><button key={value} type="button" aria-pressed={mode===value} className={mode===value?'selected':''} onClick={()=>setMode(value)}><TravelIcon mode={value||'walk'}/>{label}</button>)}</fieldset></div>
        <div className="rows">{data.vehicles.filter(v=>(!mode||v.mode===mode)&&(!search||(v.stationName+' '+v.name).toLowerCase().includes(search.toLowerCase()))).map(vehicle=><Row key={vehicle.id} title={vehicle.name}
          detail={<><Mode mode={vehicle.mode}/> · {vehicle.stationName} · {vehicle.battery}% batería</>}><Badge state={vehicle.state}/><button type="button" className="button secondary" onClick={()=>setSelected(vehicle)}>Ver unidad</button></Row>)}</div>
      </Panel>
      <div className="mobility-map"><MapPanel illustrated points={catalog.data?.points} vehicles={data.vehicles.flatMap(v=>{const p=catalog.data?.points.find(p=>p.id===v.station);return p?[{vehicleId:v.name,serviceId:v.id,lat:p.lat,lon:p.lon,mode:v.mode,fresh:v.state==='AVAILABLE',observedAt:new Date().toISOString()}]:[];})} focused={selected?.station} choose={p=>setSearch(p.name)} title="Disponibilidad en la red"/><Panel title="Mi reserva"><div className="content-pad"><strong>{data.reservations.some(r=>['RESERVED','IN_USE'].includes(r.state))?'Reserva en seguimiento':'No tienes reservas activas'}</strong><p>Selecciona un vehículo disponible y revisa la reserva para continuar.</p></div></Panel></div><Panel title={selected?.name??'Detalle de la unidad'} description={selected?'Revisa los datos de la unidad y el tramo asociado.':'Estado confirmado por el servicio compartido.'}>
        <div className="content-pad">
          {selected&&<><div className="vehicle-hero"><TravelIcon mode={selected.mode}/><Badge state={data.vehicles.find(v=>v.id===selected.id)?.state??selected.state}/><strong>{selected.battery}% de batería</strong></div></>}{selected&&<div className="review-strip"><div><small>Estación</small><strong>{selected.stationName}</strong></div><div><small>Proveedor</small><strong>{selected.organization}</strong></div></div>}
          {selected&&active?.status==='ACTIVE'&&!active.sharedPermit&&<Confirm label="Confirmar reserva" title={'Reservar '+selected.name} onConfirm={()=>void action.run('shared-mobility/reserve',{vehicleId:selected.id,tripId:active.id})} disabled={action.pending||data.vehicles.find(v=>v.id===selected.id)?.state!=='AVAILABLE'}><p>La reserva dura hasta ocho minutos y debe coincidir con la estación y el modo de un tramo del viaje activo.</p>
            <p>Tarifa del tramo {formatMoney(active.option?.legs.find(l=>l.mode===selected.mode&&l.from===selected.station)?.price??0)} si la unidad coincide con el itinerario.</p></Confirm>}
          {!active&&<p><NavLink className="text-button" to="/app/mapa">Planifica e inicia un viaje con un tramo compartido.</NavLink></p>}
          {data.reservations.filter(r=>['RESERVED','RESERVE_PENDING','IN_USE','UNKNOWN','LOCK_PENDING','UNLOCK_PENDING','RETURNED'].includes(r.state)).slice(0,5).map(r=><div className="reservation" key={r.id}>
            <Row title={r.vehicleId} detail={<>Vigencia {localTime(r.expiresAt)} · Destino {names(r.destination)??'Pendiente'}</>}><Badge state={r.state}/></Row>
            {r.state==='RESERVED'&&<div className="actions"><button className="button primary" disabled={action.pending} onClick={()=>device(r,'UNLOCK')}>Solicitar desbloqueo</button>
              <Confirm label="Cancelar reserva" secondary title="Liberar la unidad reservada" disabled={action.pending} onConfirm={()=>void action.run('shared-mobility/cancel',{reservationId:r.id})}><p>La unidad volverá al inventario si está en condiciones de operar.</p></Confirm></div>}
            {r.state==='IN_USE'&&<><Field id="return-station" label="Estación de devolución"><select id="return-station" value={station} onChange={e=>setStation(e.target.value)}><option value="">Selecciona estación</option>{catalog.data?.points.map(p=><option key={p.id} value={p.id}>{p.name}</option>)}</select></Field>
              <button className="button primary" disabled={action.pending||!station} onClick={()=>device(r,'LOCK')}>Solicitar bloqueo y devolver</button></>}
            {['UNKNOWN','LOCK_PENDING','UNLOCK_PENDING'].includes(r.state)&&<button className="button secondary" disabled={action.pending} onClick={()=>device(r,'CHECK')}>Consultar estado del dispositivo</button>}
            {['IN_USE','RETURNED'].includes(r.state)&&<details className="settings"><summary>Reportar daño</summary><div className="detail-body"><DamageForm vehicleId={r.vehicleId}/></div></details>}
          </div>)}
          {!selected&&data.reservations.length===0&&active&&<Empty title="Sin reservas activas">Selecciona una unidad que coincida con tu itinerario.</Empty>}
          <Feedback action={action}/>
        </div>
      </Panel>
    </div>}</Feed></div>
  </>;
}
export function Wallet() {
  const feed=useFeed<WalletData>('payments/wallet',5000);
  const trips=useFeed<Trips>(tripsPath,4000);
  const active=trips.data?.current;
  const held=Math.max(feed.data?.reserved??0,active?.funds==='AUTHORIZED'?active.estimated:0);
  return <div className="wallet-page"><h1 className="sr-only">Billetera y pago unificado</h1>
    <p className="callout info">Entorno de demostración · Sin dinero real.</p>
    <div className="wallet-summary"><Panel className="wallet-balance"><Feed feed={feed}>{data=><><div className="balance-banner"><WalletIcon size={44}/><div>Saldo disponible<strong>{formatMoney(data.available)}</strong></div></div><div className="content-pad"><Row title="Fondos reservados"><strong>{formatMoney(held)}</strong></Row><Row title="Saldo total"><strong>{formatMoney(data.available+held)}</strong></Row><div className="uf-ext-wallet-actions"><NavLink className="button primary" to="/app/pagos/recargar">Recargar saldo</NavLink></div></div></>}</Feed></Panel>
    <Panel title="Viaje en curso" action={active?<Badge state={active.status}/>:undefined}><div className="content-pad"><div className="payment-route">{active?.option?.legs.map((leg,i)=><span key={leg.id}><TravelIcon mode={leg.mode}/>{i<active.option!.legs.length-1&&<ArrowRight size={18}/>}</span>)??<Empty title="Sin viaje activo">Planifica un recorrido para usar tu billetera.</Empty>}</div><p className="callout warning">Reserva autorizada: {formatMoney(held)}</p><p>El cobro definitivo se realiza al finalizar el viaje según los tramos utilizados.</p></div></Panel></div>
    <Panel title="Métodos de validación del viaje" description="Todos los métodos se vinculan a tu billetera."><div className="validation-grid">{[['NFC','Tarjeta NFC','Validación mediante lector de laboratorio'],['QR','Código QR temporal','Válido para el tramo de tu viaje'],['APP','Validación en la app','Confirma tu acceso desde el recorrido']].map(([channel,title,description])=><div className="validation-card" key={channel}><ScanLine size={32}/><div><h3>{title}</h3><p>{description}</p><NavLink className="button secondary" to="/app/viajes">{channel==='QR'?'Mostrar QR':'Validar viaje'}</NavLink></div></div>)}</div></Panel>
    <RecentTopupsPanel topups={feed.data?.topups}/>
    <Panel title="Historial de viajes"><div className="table-scroll"><table><thead><tr><th>Fecha</th><th>Transporte utilizado</th><th>Referencia</th><th>Monto</th><th>Estado</th><th>Acciones</th></tr></thead><tbody>{trips.data?.history.map(trip=><tr key={trip.id}><td>{dateTime(trip.closedAt??trip.startedAt)}</td><td><div className="payment-route">{trip.verified.map((v,i)=><TravelIcon key={i} mode={v.mode}/>)}</div></td><td>{trip.receipt??trip.id}</td><td>{formatMoney(trip.actual)}</td><td><Badge state={trip.funds}/></td><td>{trip.receipt&&<button className="button secondary" onClick={()=>download('urbanflow-recibo-'+trip.id,{referencia:trip.receipt,importe:trip.actual,moneda:'BOB',tramos:trip.verified})}>Ver recibo</button>}</td></tr>)}</tbody></table>{!trips.data?.history.length&&<Empty title="Tu historial está vacío">Aquí aparecerán los viajes cerrados y sus recibos.</Empty>}</div></Panel>
  </div>;
}
export function Profile({actor}:{actor:Actor}) {
  return <><PageHeader section="Ciudadanía" title="Perfil y privacidad" description="Revisa tu cuenta y controla los permisos de tu viaje."/>
    <div className="split-grid"><Panel title="Mi cuenta"><div className="rows"><Row title={actor.name} detail="Perfil de ciudadanía"><Badge state="enabled"/></Row></div></Panel>
      <Panel title="Ubicación y avisos"><div className="content-pad"><p>La ubicación personal es opcional y solo se captura si la activas durante un viaje. Puedes revocarla desde el recorrido.</p><div className="actions"><NavLink className="button secondary" to="/app/viajes">Administrar ubicación</NavLink><NavLink className="button secondary" to="/avisos">Administrar avisos</NavLink></div></div></Panel></div></>;
}
