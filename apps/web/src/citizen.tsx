import {useEffect,useState} from 'react';
import {Link as NavLink,useNavigate,useSearchParams} from 'react-router-dom';
import {useForm} from 'react-hook-form';
import {zodResolver} from '@hookform/resolvers/zod';
import {z} from 'zod';
import {QRCodeSVG} from 'qrcode.react';
import {ArrowDownUp,ArrowRight,Bell,Battery,Bike,Bus,CarFront,Check,ChevronRight,Clock3,Coins,Footprints,Info,LayoutGrid,Leaf,LocateFixed,MapPin,Route as RouteIcon,ScanLine,Search,TrainFront,TriangleAlert,UserRound,Wallet as WalletIcon,Zap} from 'lucide-react';
import {api,dateTime,download,formatMoney,localTime,modeNames,useAction,useFeed,type Actor} from './api';
import {Badge,Confirm,Empty,ErrorSummary,Feedback,Feed,Field,Form,PageHeader,Panel,Row} from './ui';
import {MapPanel,MobilityMap,Mode,type Link,type Point,type Vehicle} from './map';
import {RecentTopupsPanel,type WalletData} from './topup';
import './profile.css';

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
  return <span className={'travel-icon travel-'+mode}>{mode==='scooter'?<svg viewBox="0 0 32 32" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="2.5"><circle cx="7" cy="26" r="3"/><circle cx="26" cy="26" r="3"/><path d="M7 23h14L26 5h-7M25 8l-3 12"/></svg>:<Icon size={17} aria-hidden="true"/>}</span>;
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
  return <div className="journey-page route-planning"><header className="shared-heading"><span className="icon-tile"><MapPin size={30}/></span><div><h1>Planificar ruta</h1><p>Define tu origen, destino y preferencias para encontrar la mejor ruta.</p></div></header>
    <div className="planner-grid planner-workspace">
      <Panel className="journey-panel">

        <Form onSubmit={plan}>
          <ErrorSummary errors={Object.fromEntries(Object.entries(errors).map(([key,value])=>[key,value.message]))} attempt={attempt}/>
          <div className="stop-group">
            <Field id="origin" label="Origen" error={errors.origin?.message}><div className="decor-input"><LocateFixed size={18}/><select id="origin" {...register('origin')} value={origin} onFocus={()=>setChoosing('origin')} aria-invalid={Boolean(errors.origin)} aria-describedby={errors.origin?'origin-error':undefined}>
              <option value="">Elige una parada</option>{nodes.map(p=><option key={p.id} value={p.id}>{p.name}</option>)}</select></div></Field>
            <button type="button" className="icon-button swap" aria-label="Intercambiar origen y destino" onClick={()=>{setValue('origin',destination,{shouldDirty:true});setValue('destination',origin,{shouldDirty:true});}}><ArrowDownUp size={17}/></button>
            <Field id="destination" label="Destino" error={errors.destination?.message}><div className="decor-input accent-field"><MapPin size={18}/><select id="destination" {...register('destination')} value={destination} onFocus={()=>setChoosing('destination')} aria-invalid={Boolean(errors.destination)} aria-describedby={errors.destination?'destination-error':undefined}>
              <option value="">Elige una parada</option>{nodes.map(p=><option key={p.id} value={p.id}>{p.name}</option>)}</select></div></Field>
          </div>
          <button type="button" className="button secondary full" onClick={()=>{setChoosing('origin');document.querySelector('.map-column')?.scrollIntoView({behavior:'smooth',block:'center'});}}>Seleccionar en el mapa: {choosing==='origin'?'origen':'destino'}</button><details className="route-via"><summary>Agregar parada intermedia (opcional)</summary><Field id="via" label="Vía (opcional)" error={errors.via?.message}><div className="decor-input"><RouteIcon size={18}/><select id="via" {...register('via')} aria-invalid={Boolean(errors.via)} aria-describedby={errors.via?'via-error':undefined}>
            <option value="">Sin parada intermedia</option>{nodes.filter(p=>p.id!==origin&&p.id!==destination).map(p=><option key={p.id} value={p.id}>{p.name}</option>)}</select></div></Field></details>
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
      {routes===null?<div className="route-placeholder"><RouteIcon size={28}/><div><strong>Busca rutas para comparar tiempo, costo y emisiones.</strong><p>Selecciona tus preferencias y presiona Buscar rutas.</p></div></div>:results.length===0?<Empty title="No hay un recorrido con estas opciones">Cambia las paradas o permite otros modos de transporte.</Empty>:<>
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
  const [evidence,setEvidence]=useState<string>();
  const [fileError,setFileError]=useState('');
  const {register,handleSubmit,formState:{errors,isDirty},reset}=useForm<z.infer<typeof incidentSchema>>({resolver:zodResolver(incidentSchema),defaultValues:{type:'other',detail:'',unsafe:false},shouldFocusError:false});
  return <Form onSubmit={handleSubmit(data=>void action.run('shared-mobility/damage',{vehicleId,...data,evidence},()=>{reset();setEvidence(undefined);action.setMessage('Incidencia registrada.');}),()=>setAttempt(n=>n+1))}>
    <ErrorSummary errors={{'damage-detail':errors.detail?.message}} attempt={attempt}/>
    <Field id="damage-type" label="Tipo de daño"><select id="damage-type" {...register('type')}><option value="brake">Frenos</option><option value="wheel">Ruedas</option><option value="battery">Batería</option><option value="body">Estructura</option><option value="other">Otro</option></select></Field>
    <Field id="damage-detail" label="Descripción" help="Evita incluir datos personales. Máximo 300 caracteres." error={errors.detail?.message}><textarea id="damage-detail" maxLength={300} rows={3} {...register('detail')} aria-invalid={Boolean(errors.detail)} aria-describedby={errors.detail?'damage-detail-error':'damage-detail-help'}/></Field>
    <label className="checkbox-line"><input type="checkbox" {...register('unsafe')}/> El daño impide el uso seguro</label>
    <Field id="damage-evidence" label="Evidencia (opcional)" help="PNG o JPEG, máximo 64 KB. Evita rostros y datos personales." error={fileError}><input id="damage-evidence" type="file" accept="image/png,image/jpeg" onChange={e=>{setEvidence(undefined);setFileError('');const file=e.target.files?.[0];if(!file)return;if(file.size>65536||!['image/png','image/jpeg'].includes(file.type)){setFileError('Elige una imagen PNG o JPEG de hasta 64 KB.');e.target.value='';return;}const reader=new FileReader();reader.onload=()=>setEvidence(String(reader.result));reader.readAsDataURL(file);}}/></Field>{evidence&&<img className="damage-evidence-preview" src={evidence} alt="Evidencia del daño seleccionada"/>}
    <Feedback action={action}/><div className="actions">{isDirty&&<Confirm label="Descartar cambios" title="Descartar el reporte sin enviarlo" secondary onConfirm={()=>reset()}><p>Se perderá la descripción que ingresaste.</p></Confirm>}<button className="button primary" disabled={action.pending||Boolean(fileError)}>Registrar incidencia</button></div>
  </Form>;
}
export function DamageScreen() {
  const [params]=useSearchParams();
  const vehicleId=params.get('vehicle')??'';
  const feed=useFeed<{vehicles:Shared[];reservations:Reservation[]}>('shared-mobility/fleet',4000);
  const selected=feed.data?.vehicles.find(v=>v.id===vehicleId);
  const eligible=feed.data?.reservations.some(r=>r.vehicleId===vehicleId&&['IN_USE','RETURNED','UNKNOWN'].includes(r.state));
  return <div className="damage-screen"><NavLink to="/app/movilidad" className="text-button">Movilidad / Reportar daños</NavLink><header className="shared-heading"><span className="icon-tile"><TriangleAlert size={30}/></span><div><h1>Reportar daños</h1><p>Informa un problema con una unidad de movilidad compartida.</p></div></header><Feed feed={feed}>{()=>selected&&eligible?<div className="damage-layout"><div><Panel title="Vehículo seleccionado"><div className="damage-vehicle"><SharedIllustration mode={selected.mode}/><div><h2>{selected.id}</h2><p>{modeNames[selected.mode]} · {providerLabel(selected.organization)}</p><p>{selected.stationName} · {selected.battery}% batería</p></div></div></Panel><Panel title="Detalles del daño"><div className="content-pad"><DamageForm vehicleId={vehicleId}/></div></Panel></div><Panel title="¿Qué sucede después?"><div className="content-pad"><ol className="timeline"><li><strong>El proveedor recibe el reporte.</strong></li><li>Evalúa el daño y determina si requiere mantenimiento.</li><li>La disponibilidad se actualiza según el resultado de la evaluación.</li></ol><p className="callout warning">Si el vehículo no es seguro, no lo utilices.</p><p className="callout info">Marcar el daño como inseguro puede retirar la unidad de disponibilidad. Los pagos anteriores no cambian.</p><NavLink className="button secondary full" to="/app/movilidad">Volver a movilidad</NavLink></div></Panel></div>:<Empty title="Selecciona una unidad que hayas utilizado"><NavLink to="/app/movilidad">Volver a movilidad</NavLink></Empty>}</Feed></div>;
}
const providerNames:Record<string,string>={'velo-ciudad':'MoviRed','bici-sierra':'EcoBici'};
const providerLabel=(org:string)=>providerNames[org]??org;
const batteryTone=(battery:number)=>battery>=50?'':battery>=20?'warn':'low';
const fleetFilters=[{value:'',label:'Todos',Icon:LayoutGrid},{value:'bicycle',label:'Bicicletas',Icon:Bike},{value:'scooter',label:'Scooters',Icon:Zap}] as const;
function FleetCard({vehicle,selected,onSelect}:{vehicle:Shared;selected:boolean;onSelect:()=>void}) {
  const tone=batteryTone(vehicle.battery);
  return <button type="button" className={'fleet-card shared-unit '+(selected?'selected':'')} aria-pressed={selected} onClick={onSelect}>
    <span className="fleet-card-top">
      <span className="fleet-code"><strong>{vehicle.id}</strong><small>{providerLabel(vehicle.organization)} · {vehicle.stationName}</small></span>
      {vehicle.state==='AVAILABLE'?<span className="badge success"><i/>Disponible</span>:<Badge state={vehicle.state}/>}
    </span>
    <span className="fleet-battery">
      <span className="battery-label"><span><Battery size={14}/> Batería</span><strong>{vehicle.battery}%</strong></span>
      <span className="battery-track"><span className={'battery-fill '+tone} style={{width:Math.max(0,Math.min(100,vehicle.battery))+'%'}}/></span>
    </span>
  </button>;
}
const openReservationStates=['RESERVED','RESERVE_PENDING','IN_USE','UNKNOWN','LOCK_PENDING','UNLOCK_PENDING'];
function SharedIllustration({mode}:{mode:string}) {
  if(mode==='bicycle') return <svg viewBox="0 0 240 160" aria-label="Bicicleta" role="img"><g fill="none" strokeWidth="7" strokeLinecap="round" strokeLinejoin="round"><g stroke="#263449"><circle cx="50" cy="112" r="34"/><circle cx="190" cy="112" r="34"/></g><path stroke="#159447" d="M50 112 85 51 122 112H50l51-61 89 61-29-83h23M85 51h66M73 42h28"/><path stroke="#263449" d="m122 112 12 13h13"/></g></svg>;
  return <svg viewBox="0 0 240 160" aria-label="Scooter" role="img"><g strokeLinecap="round" strokeLinejoin="round"><circle cx="48" cy="133" r="18" fill="#233045"/><circle cx="48" cy="133" r="9" fill="#929ba8"/><circle cx="195" cy="133" r="18" fill="#233045"/><circle cx="195" cy="133" r="9" fill="#929ba8"/><path d="M49 123h122l23-96" fill="none" stroke="#e78a16" strokeWidth="10"/><path d="m194 27 5-12h-29m7 108H68" fill="none" stroke="#253348" strokeWidth="9"/><path d="m194 27-17 70" stroke="#404e61" strokeWidth="6"/><path d="M179 122q16-20 31 2" fill="none" stroke="#263449" strokeWidth="6"/></g></svg>;
}
export function Mobility() {
  const feed=useFeed<{vehicles:Shared[];reservations:Reservation[]}>('shared-mobility/fleet',3000);
  const trips=useFeed<Trips>(tripsPath,3000);
  const catalog=useFeed<Catalog>('routing/catalog');
  const action=useAction();
  const [mode,setMode]=useState('');
  const [search,setSearch]=useState('');
  const [selectedId,setSelectedId]=useState('');
  const [destination,setDestination]=useState('');
  const [review,setReview]=useState<{vehicleId:string;option?:Option;leg:Link}|null>(null);
  const normalize=(value:string)=>value.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().trim();
  const vehicles=feed.data?.vehicles??[];
  const visible=vehicles.filter(v=>v.state==='AVAILABLE'&&v.battery>=15&&(!mode||v.mode===mode)&&(!search||normalize(v.stationName+' '+v.name+' '+v.id).includes(normalize(search))));
  const selected=visible.find(v=>v.id===selectedId)??visible[0];
  const active=trips.data?.current?.status==='ACTIVE'?trips.data.current:null;
  const reservations=(feed.data?.reservations??[]).filter(r=>openReservationStates.includes(r.state));
  const past=(feed.data?.reservations??[]).filter(r=>!openReservationStates.includes(r.state));
  const name=(id?:string)=>catalog.data?.points.find(p=>p.id===id)?.name??id??'Pendiente';
  const outgoing=catalog.data?.links.filter(l=>selected&&l.from===selected.station&&l.mode===selected.mode)??[];
  const pendingLeg=active?.option?.legs.find(l=>selected&&l.mode===selected.mode&&l.from===selected.station&&!active.verified.some(v=>v.leg===l.id));
  useEffect(()=>{setReview(null);setDestination('');},[selected?.id,active?.id,mode,search]);
  async function prepare() {
    if(!selected) return;
    if(active&&pendingLeg) {setReview({vehicleId:selected.id,leg:pendingLeg});return;}
    const leg=outgoing.find(l=>l.to===destination)??outgoing[0];
    if(!leg) return;
    await action.run<{routes:Option[]}>('routing/plan',{origin:selected.station,destination:leg.to,criteria:'fastest',modes:[selected.mode]},result=>{
      const option=result.routes.find(o=>o.legs.some(l=>l.from===selected.station&&l.mode===selected.mode));
      if(option) setReview({vehicleId:selected.id,option,leg:option.legs.find(l=>l.from===selected.station&&l.mode===selected.mode)!});
      else action.setMessage('No hay una ruta disponible desde esta estación. Prueba otra unidad.');
    });
  }
  async function reserve() {
    if(!review||!selected||review.vehicleId!==selected.id) return;
    let trip=active;
    if(!trip&&review.option) trip=await action.run<Trip>('routing/start',{quoteId:review.option.quoteId,locationAllowed:false})??null;
    if(trip?.status!=='ACTIVE') return;
    await action.run<Reservation>('shared-mobility/reserve',{vehicleId:selected.id,tripId:trip.id},()=>{setReview(null);action.setMessage('Reserva confirmada. Ya puedes solicitar el desbloqueo en Mi reserva.');});
  }
  function device(r:Reservation,command:string) {void action.run<Reservation>('shared-mobility/use',{reservationId:r.id,action:command,station:command==='LOCK'?r.destination:undefined},result=>{
    action.setMessage(result.state==='RETURNED'?'Devolución y bloqueo confirmados. El tramo se acredita a tu viaje.':result.state==='IN_USE'&&!result.fault?'Desbloqueo confirmado. Dirígete a '+name(result.destination)+'.':result.state==='UNKNOWN'?'Estado incierto. Consulta el dispositivo antes de repetir la maniobra.':result.fault?'El dispositivo rechazó la maniobra. Consulta el estado antes de continuar.':'Estado de la reserva actualizado.');
  });}
  return <div className="shared-screen"><header className="shared-heading"><span className="icon-tile"><Bike size={30}/></span><div><h1>Movilidad compartida</h1><p>Encuentra una bicicleta o scooter disponible.</p></div><p className="callout info">Entorno de demostración · Sin dispositivos reales.</p></header>
    <Feed feed={feed}>{()=> <div className="shared-layout"><Panel className="shared-search-panel"><div className="content-pad"><Field id="mobility-search" label="Buscar por estación o zona"><div className="shared-search"><Search size={18}/><input id="mobility-search" value={search} onChange={e=>setSearch(e.target.value)} placeholder="Estación o vehículo"/>{search&&<button className="icon-button" aria-label="Limpiar búsqueda" onClick={()=>setSearch('')}>×</button>}</div></Field><fieldset className="vehicle-types"><legend>Tipo de vehículo</legend>{[['','Todos'],['bicycle','Bicicletas'],['scooter','Scooters']].map(([value,label])=><button key={value} aria-pressed={mode===value} className={mode===value?'selected':''} onClick={()=>setMode(value)}><TravelIcon mode={value||'carpool'}/>{label}</button>)}</fieldset><h2 className="shared-list-title">Vehículos disponibles ({visible.length})</h2><div className="shared-unit-list">{visible.map(v=><FleetCard key={v.id} vehicle={v} selected={selected?.id===v.id} onSelect={()=>setSelectedId(v.id)}/>)}{!visible.length&&<Empty title="Sin vehículos disponibles">Cambia la estación o el tipo de vehículo.<button className="text-button" onClick={()=>{setMode('');setSearch('');}}>Limpiar filtros</button></Empty>}</div></div></Panel>
    <div className="shared-center"><MobilityMap points={catalog.data?.points} units={visible} selectedId={selected?.id} onSelect={v=>setSelectedId(v.id)} title="Disponibilidad por estación"/><Panel title="Mi reserva"><div className="content-pad">{!reservations.length?<Empty title="No tienes reservas activas">Selecciona un vehículo disponible y revisa la reserva para continuar.</Empty>:reservations.map(r=><div key={r.id} className="shared-reservation"><Row title={r.vehicleId} detail={'Devolución en '+name(r.destination)}><Badge state={r.state}/></Row>{r.state==='RESERVED'&&<><p>Reservado hasta {localTime(r.expiresAt)}.</p><div className="actions"><button className="button primary" disabled={action.pending} onClick={()=>device(r,'UNLOCK')}>Solicitar desbloqueo</button><Confirm label="Cancelar reserva" secondary title="Liberar la unidad" disabled={action.pending} onConfirm={()=>void action.run('shared-mobility/cancel',{reservationId:r.id})}><p>La unidad volverá a estar disponible.</p></Confirm></div></>}{r.state==='IN_USE'&&<><p>Estación de devolución: <strong>{name(r.destination)}</strong></p><Confirm label="Bloquear y devolver" title="Confirmar devolución" disabled={action.pending} onConfirm={()=>device(r,'LOCK')}><p>Confirma que estás en {name(r.destination)}. El lector de laboratorio verificará el bloqueo.</p></Confirm><NavLink className="button secondary" to={'/app/movilidad/danos?vehicle='+encodeURIComponent(r.vehicleId)}>Reportar daños</NavLink></>}{['UNKNOWN','UNLOCK_PENDING','LOCK_PENDING','RESERVE_PENDING'].includes(r.state)&&<button className="button secondary" disabled={action.pending} onClick={()=>device(r,'CHECK')}>Consultar estado de la reserva</button>}</div>)}</div></Panel></div>
    <Panel className="shared-detail">{selected?<div className="content-pad"><div className="shared-detail-title"><TravelIcon mode={selected.mode}/><div><h2>{selected.id}</h2><p>{providerLabel(selected.organization)}</p></div><Badge state={selected.state}/></div><div className="shared-vehicle-overview"><SharedIllustration mode={selected.mode}/><div><p><strong>▰ {selected.battery}% de batería</strong></p><p><MapPin size={18}/>{selected.stationName}</p><small>Ubicación de estación · Red de laboratorio</small></div></div><div className="shared-fare"><h3>Tarifa estimada</h3><strong>{pendingLeg?formatMoney(pendingLeg.price):review?.vehicleId===selected.id?formatMoney(review.leg.price):outgoing.length?'Se calcula al revisar':'Sin tramo disponible'}</strong><p>Por tramo compartido · Según versión tarifaria aceptada.</p></div>{!active&&outgoing.length>0&&<Field id="shared-destination" label="Estación de devolución"><select id="shared-destination" value={destination||outgoing[0]?.to} onChange={e=>{setDestination(e.target.value);setReview(null);}}>{outgoing.map(l=><option key={l.id} value={l.to}>{name(l.to)}</option>)}</select></Field>}
    <button className="button primary full" disabled={action.pending||trips.isPending||reservations.length>0||Boolean(active&&(!pendingLeg||active.sharedPermit))||(!active&&!outgoing.length)} onClick={()=>void prepare()}>Revisar reserva</button>{active&&!pendingLeg&&<p className="callout warning">Esta unidad no coincide con un tramo pendiente de tu viaje. Elige un vehículo de la estación y tipo indicados en Mi viaje.</p>}{reservations.length>0&&<p className="callout info">Ya tienes una reserva en curso. Continúa desde Mi reserva.</p>}{review&&review.vehicleId===selected.id&&<div className="shared-review"><h3>Revisión de la reserva</h3><p>{selected.stationName} → {name(review.leg.to)}</p><strong>{formatMoney(review.option?.reservation??review.leg.price)}</strong><p>{active?'La reserva se vincula a tu viaje activo.':'Se iniciará un viaje y se reservarán fondos en tu billetera de laboratorio.'} La unidad se reserva durante 8 minutos.</p><Confirm label="Confirmar reserva" title={'Reservar '+selected.id} disabled={action.pending} onConfirm={()=>void reserve()}><p>{selected.stationName} → {name(review.leg.to)}</p><p>Importe reservado: {formatMoney(review.option?.reservation??review.leg.price)}. Confirma antes de desbloquear.</p></Confirm></div>}
    <p className="callout info">La reserva se confirma antes de desbloquear. El cobro se integra en tu viaje.</p></div>:<Empty title="Selecciona una unidad">No hay vehículos que coincidan con los filtros.</Empty>}</Panel></div>}</Feed><Feedback action={action}/>{past.length>0&&<details className="settings shared-history"><summary>Historial de reservas ({past.length})</summary><div className="detail-body">{past.map(r=><Row key={r.id} title={r.vehicleId} detail={'Destino '+name(r.destination)}><Badge state={r.state}/>{r.state==='RETURNED'&&<NavLink className="button secondary" to={'/app/movilidad/danos?vehicle='+encodeURIComponent(r.vehicleId)}>Reportar daños</NavLink>}</Row>)}</div></details>}</div>;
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
  const initials=actor.name.split(/\s+/).filter(Boolean).slice(0,2).map(part=>part[0]?.toUpperCase()).join('');
  const shortcuts=[{to:'/app/viajes',icon:Bus,title:'Mi viaje',text:'Consulta tu viaje en curso y tu historial.'},
    {to:'/app/movilidad',icon:Bike,title:'Movilidad compartida',text:'Reservas de bicicletas y scooters.'},
    {to:'/app/pagos',icon:WalletIcon,title:'Pagos',text:'Saldo, cargos y recibos de tus viajes.'}];
  return <div className="admin-page profile-page">
    <header className="admin-head"><span className="admin-head-icon"><UserRound size={28}/></span><div><h1>Perfil y privacidad</h1><p>Revisa tu cuenta y controla los permisos de tu viaje.</p></div></header>
    <div className="profile-grid">
      <section className="admin-card detail-card" aria-label="Mi cuenta">
        <header className="detail-head"><span className="detail-avatar">{initials||<UserRound size={22}/>}</span><div><h2>{actor.name}</h2><p>Perfil de ciudadanía</p></div><Badge state="enabled"/></header>
        <dl className="detail-list">
          <div><dt>Rol</dt><dd>Ciudadanía</dd></div>
          <div><dt>Organización</dt><dd>Acceso público</dd></div>
          <div><dt>Estado de acceso</dt><dd><Badge state="enabled"/></dd></div>
          <div><dt>Zona horaria</dt><dd>Hora de Bolivia (La Paz)</dd></div>
        </dl>
      </section>
      <section className="admin-card" aria-label="Ubicación y avisos">
        <header className="admin-card-head"><h2>Ubicación y avisos</h2></header>
        <ul className="privacy-list">
          <li><span className="kpi-icon blue"><LocateFixed size={20}/></span><div><strong>Ubicación personal</strong><p>Es opcional y solo se captura si la activas durante un viaje. Puedes revocarla desde el recorrido.</p></div>
            <NavLink className="button secondary" to="/app/viajes">Administrar ubicación</NavLink></li>
          <li><span className="kpi-icon amber"><Bell size={20}/></span><div><strong>Avisos de movilidad</strong><p>Revisa las notificaciones sobre tus viajes y la red.</p></div>
            <NavLink className="button secondary" to="/avisos">Administrar avisos</NavLink></li>
        </ul>
      </section>
    </div>
    <nav className="shortcut-grid" aria-label="Accesos rápidos">{shortcuts.map(({to,icon:Icon,title,text})=><NavLink key={to} to={to} className="shortcut">
      <span className="kpi-icon blue"><Icon size={20}/></span><div><strong>{title}</strong><small>{text}</small></div><ChevronRight size={18}/></NavLink>)}</nav>
    <aside className="gov-note" role="note"><Info size={19}/><p><strong>Tu privacidad:</strong> UrbanFlow solo usa tu ubicación mientras un viaje está activo y con tu permiso. Todos los datos de este entorno son sintéticos.</p></aside>
  </div>;
}
