import {useEffect,useState} from 'react';
import {useForm} from 'react-hook-form';
import {zodResolver} from '@hookform/resolvers/zod';
import {z} from 'zod';
import {Activity,BarChart3,Clock3,Download,Leaf,Route,ShieldCheck,Users} from 'lucide-react';
import {Line,LineChart,Bar,BarChart,CartesianGrid,ResponsiveContainer,Tooltip,XAxis,YAxis} from 'recharts';
import {api,dateTime,download,formatMoney,modeNames,useAction,useFeed,type Actor,type APIError} from './api';
import {Badge,Confirm,Empty,ErrorSummary,Feedback,Feed,Field,Form,Metric,PageHeader,Panel,Row} from './ui';
import {DataTable} from './operations';
import {MapPanel} from './map';
import type {Catalog} from './citizen';

const dates=z.object({from:z.string(),to:z.string()}).refine(d=>!d.from||!d.to||d.from<=d.to,{path:['to'],message:'La fecha final debe ser igual o posterior a la inicial.'});
function period(from:string,to:string) {
  const result:Record<string,string>={};
  if(from) result.from=new Date(from+'T00:00:00-04:00').toISOString();
  if(to) result.to=new Date(new Date(to+'T00:00:00-04:00').getTime()+86400000).toISOString();
  return result;
}
function query(input:Record<string,string>) {return '?'+new URLSearchParams(Object.entries(input).filter(([,v])=>v)).toString();}
const number=(value:number|null,max=1)=>value===null?'Sin datos':new Intl.NumberFormat('es-BO',{maximumFractionDigits:max}).format(value);
type Indicator={asOf:string;flow:number|null;punctuality:number|null;avoidedKg:number|null;occupancy:number|null;
  range:{from:string;to:string};trend:{start:string;flow:number;positions:number;occupancy:number|null}[];granularity:'hour'|'day';
  coverage:{arrivals:number;positions:number;occupancy:number};series:{corridor:string;mode:string;flow:number;arrivals:number;occ:number|null}[];
  method:{toleranceSeconds:number;flow:string;emissions:string;occupancy:string}};
const indicatorFilter=z.object({from:z.string(),to:z.string(),mode:z.string(),corridor:z.string()})
  .refine(d=>!d.from||!d.to||d.from<=d.to,{path:['to'],message:'La fecha final debe ser igual o posterior a la inicial.'});
export function Indicators() {
  const catalog=useFeed<Catalog>('routing/catalog');
  const forecasts=useFeed<{forecasts:{corridor:string;score:number;current:number;targetAt:string;predictedAt:string}[]}>('prediction/forecasts',10000);
  const [filters,setFilters]=useState<Record<string,string>>({});
  const [exporting,setExporting]=useState(false);
  const [error,setError]=useState('');
  const [attempt,setAttempt]=useState(0);
  const [compare,setCompare]=useState(false);
  const feed=useFeed<Indicator>('audit-analytics/indicators'+query(filters),6500);
  const range=feed.data?.range;
  const end=range?Math.floor(Date.parse(range.from)/60000)*60000:0;
  const comparison={...filters,from:new Date(range?end-(Date.parse(range.to)-end):0).toISOString(),to:new Date(end).toISOString()};
  const previous=useFeed<Indicator>('audit-analytics/indicators'+query(comparison),undefined,compare&&Boolean(range));
  const {register,handleSubmit,formState:{errors},reset}=useForm<z.infer<typeof indicatorFilter>>({resolver:zodResolver(indicatorFilter),
    defaultValues:{from:'',to:'',mode:'',corridor:''},shouldFocusError:false});
  async function exportReport() {
    setExporting(true);setError('');
    try {download('urbanflow-indicadores',await api('audit-analytics/kpi-export'+query(filters)));}
    catch(cause) {setError((cause as APIError).message);}
    finally {setExporting(false);}
  }
  return <div className="municipal-page"><PageHeader section="Análisis municipal" title="Indicadores de movilidad" description="Evalúa el desempeño de la red a partir de observaciones operativas.">
    <button className="button secondary" disabled={exporting||!feed.data} onClick={()=>void exportReport()}><Download size={17}/> Exportar indicadores</button></PageHeader>
    <Panel title="Período y cobertura" description="El intervalo predeterminado abarca las últimas 24 horas. Fechas en hora de Bolivia.">
      <div className="content-pad"><Form onSubmit={handleSubmit(d=>setFilters({...period(d.from,d.to),mode:d.mode,corridor:d.corridor}),()=>setAttempt(n=>n+1))}>
        <ErrorSummary errors={{'kpi-to':errors.to?.message}} attempt={attempt}/>
        <div className="filter-fields">
          <Field id="kpi-from" label="Desde"><input id="kpi-from" type="date" {...register('from')}/></Field>
          <Field id="kpi-to" label="Hasta" error={errors.to?.message}><input id="kpi-to" type="date" {...register('to')} aria-invalid={Boolean(errors.to)}/></Field>
          <Field id="kpi-corridor" label="Corredor"><select id="kpi-corridor" {...register('corridor')}><option value="">Todos</option>
            {['centro','este','norte','ribera','sur','oeste'].map(v=><option key={v} value={v}>{v[0].toUpperCase()+v.slice(1)}</option>)}</select></Field>
          <Field id="kpi-mode" label="Modo"><select id="kpi-mode" {...register('mode')}><option value="">Todos</option>
            {Object.entries(modeNames).map(([v,t])=><option key={v} value={v}>{t}</option>)}</select></Field></div>
        <div className="actions"><button className="button primary">Aplicar filtros</button><button type="button" className="button quiet" onClick={()=>{reset();setFilters({});}}>Limpiar</button>
          <label className="checkbox-line"><input type="checkbox" checked={compare} onChange={e=>setCompare(e.target.checked)}/> Comparar con el período anterior</label></div>
      </Form>{error&&<p role="alert" className="field-error">{error}</p>}</div>
    </Panel>
    <Feed feed={feed}>{data=><>
      <div className="metric-grid wide-panel">
        <Metric label="Flujo por corredor" value={number(data.flow,0)} unit={data.flow===null?undefined:'pasos'} detail={data.method.flow} icon={<Route size={19}/>}/>
        <Metric label="Puntualidad" value={number(data.punctuality)} unit={data.punctuality===null?undefined:'%'} detail={data.coverage.arrivals+' llegadas evaluables'} icon={<Clock3 size={19}/>}/>
        <Metric label="Emisiones evitadas" value={number(data.avoidedKg,2)} unit={data.avoidedKg===null?undefined:'kg CO₂'} detail={data.method.emissions} icon={<Leaf size={19}/>}/>
        <Metric label="Ocupación media" value={number(data.occupancy)} unit={data.occupancy===null?undefined:'personas'} detail={data.coverage.occupancy+' observaciones válidas'} icon={<Users size={19}/>}/>
      </div>
      <p className="callout info">Datos de laboratorio · Los valores no corresponden a operación real. Ausencia de datos no significa cero.</p><div className="municipal-charts"><Panel title="Flujo vehicular por intervalo"><div className="chart"><ResponsiveContainer width="100%" height={270} minWidth={0}><LineChart data={data.trend.map(p=>({...p,label:new Date(p.start).toLocaleTimeString('es-BO',{hour:'2-digit',minute:'2-digit'})}))}><CartesianGrid strokeDasharray="3 3"/><XAxis dataKey="label" tick={{fontSize:11}}/><YAxis width={40}/><Tooltip/><Line name="Pasos observados" dataKey="flow" stroke="#075ae8" strokeWidth={3}/></LineChart></ResponsiveContainer></div></Panel><Panel title="Flujo observado" description={'Consulta '+dateTime(data.asOf)}>
        {data.series.length?<div className="chart"><ResponsiveContainer width="100%" height={270} minWidth={0}>
          <BarChart data={data.series.map(s=>({...s,label:s.corridor+' · '+modeNames[s.mode]}))}><CartesianGrid strokeDasharray="3 3" vertical={false}/>
            <XAxis dataKey="label" tick={{fontSize:12}}/><YAxis allowDecimals={false} width={35}/><Tooltip/><Bar name="Pasos observados" dataKey="flow" fill="#2563eb" radius={[6,6,0,0]}/></BarChart>
        </ResponsiveContainer></div>:<Empty title="Sin observaciones para el período">Amplía el período o espera nuevos datos.</Empty>}
      </Panel><Panel title="Observaciones por corredor" description={data.coverage.positions+' posiciones recibidas'}>
        <DataTable label="Datos del gráfico por corredor" rows={data.series} columns={[{accessorKey:'corridor',header:'Corredor'},
          {id:'mode',header:'Modo',cell:({row})=>modeNames[row.original.mode]},{accessorKey:'flow',header:'Pasos'},
          {id:'occ',header:'Ocupación',cell:({row})=>number(row.original.occ)}]}/>
      </Panel><MapPanel illustrated points={catalog.data?.points} links={catalog.data?.links} title="Corredores de la red"/></div>
      <Panel title="Predicción de congestión a 30 minutos" description="Estimaciones del modelo de laboratorio; consulta la fecha de cálculo."><Feed feed={forecasts}>{prediction=>prediction.forecasts.length?<div className="rows">{prediction.forecasts.filter(p=>!filters.corridor||p.corridor===filters.corridor).map(p=><Row key={p.corridor} title={p.corridor} detail={'Calculado '+dateTime(p.predictedAt)+' · Horizonte '+dateTime(p.targetAt)}><span className="tag neutral">{Math.round(p.current*100)}% observado</span><span className="tag info">{Math.round(p.score*100)}% previsto</span></Row>)}</div>:<Empty title="Sin predicciones disponibles">Se necesitan observaciones recientes de la red.</Empty>}</Feed></Panel><Panel className="wide-panel" title="Serie temporal de la red" description={data.granularity==='hour'?'Agrupación por hora':'Agrupación por día'}>
        <DataTable label="Serie histórica de observaciones" rows={data.trend??[]} columns={[
          {id:'time',header:'Inicio del intervalo',cell:({row})=>dateTime(row.original.start)},
          {accessorKey:'positions',header:'Posiciones'}, {accessorKey:'flow',header:'Pasos'},
          {id:'occ',header:'Ocupación media',cell:({row})=>number(row.original.occupancy)},
        ]}/>
      </Panel>
      {compare&&<Panel className="wide-panel" title="Comparación con el período anterior" description="Con los mismos corredores y modos, en un intervalo de igual duración.">
        <div className="content-pad"><Feed feed={previous}>{prior=><div className="summary-grid">
          <div><small>Período de referencia</small><strong>{dateTime(prior.range.from)} – {dateTime(prior.range.to)}</strong></div>
          <div><small>Pasos, actual / anterior</small><strong>{number(data.flow,0)} / {number(prior.flow,0)}</strong></div>
          <div><small>Puntualidad %, actual / anterior</small><strong>{number(data.punctuality)} / {number(prior.punctuality)}</strong></div>
          <div><small>Ocupación, actual / anterior</small><strong>{number(data.occupancy)} / {number(prior.occupancy)}</strong></div>
        </div>}</Feed></div>
      </Panel>}
    </>}</Feed>
  </div>;
}
const paidModes=['bus','metro','scooter','bicycle','carpool'] as const;
const amount=z.string().regex(/^\d{1,4}([.,]\d{1,2})?$/,'Introduce un importe con hasta dos decimales.').refine(value=>Number(value.replace(',','.'))<=1000,'Máximo Bs 1.000.');
const toCents=(value:string)=>Math.round(Number(value.replace(',','.'))*100);
const fareForm=z.object({bus:amount,metro:amount,scooter:amount,bicycle:amount,carpool:amount,discount:amount,
  transferMinutes:z.string().regex(/^\d{1,3}$/,'Indica la duración en minutos.').refine(v=>Number(v)<=180,'Máximo 180 minutos.'),
  effectiveAt:z.string(),reason:z.string().trim().min(8,'Explica el motivo en al menos ocho caracteres.').max(300)});
type FareForm=z.infer<typeof fareForm>;
type Fare={id:string;version:number;status:string;currency:string;amounts:Record<string,number>;effectiveAt:string;reason:string;actor:string;discount:number;transferMinutes:number};
type Review={before:number;after:number;currentVersion:number;currency:string;sample:string[]};
export function Tariffs({actor}:{actor:Actor}) {
  const feed=useFeed<{current:Fare;versions:Fare[];drafts:Fare[]}>('payments/tariffs',7500);
  const action=useAction();
  const [attempt,setAttempt]=useState(0);
  const [draft,setDraft]=useState<Fare|null>(null);
  const [review,setReview]=useState<Review|null>(null);
  const [base,setBase]=useState(0);
  const [selectedVersion,setSelectedVersion]=useState<Fare|null>(null);
  const [fareSearch,setFareSearch]=useState('');
  const [fareState,setFareState]=useState('');
  const [editing,setEditing]=useState(false);
  const {register,handleSubmit,formState:{errors,isDirty},reset,watch}=useForm<FareForm>({resolver:zodResolver(fareForm),shouldFocusError:false});
  function hydrate(fare:Fare) {
    reset({...Object.fromEntries(paidModes.map(key=>[key,(fare.amounts[key]/100).toFixed(2)])) as Pick<FareForm,typeof paidModes[number]>,
      discount:(fare.discount/100).toFixed(2),transferMinutes:String(fare.transferMinutes),effectiveAt:'',reason:''});
    setReview(null);setDraft(null);setBase(fare.version);
  }
  useEffect(()=>{if(feed.data&&!base) hydrate(feed.data.current);},[feed.data?.current.version,base]);
  const values=watch();
  const [signature,setSignature]=useState('');
  const ready=review&&JSON.stringify(values)===signature;
  const hasPermission=actor.permissions.includes('tariff.publish');
  const body=(form:FareForm)=>({baseVersion:base,amounts:{...Object.fromEntries(paidModes.map(key=>[key,toCents(form[key])])),walk:0},
    discount:toCents(form.discount),transferMinutes:Number(form.transferMinutes),
    effectiveAt:form.effectiveAt?new Date(form.effectiveAt+'-04:00').toISOString():new Date().toISOString(),reason:form.reason});
  return <div className={'tariffs-page '+(editing?'fare-editing':'fare-browsing')}><PageHeader section="Política tarifaria" title={editing?'Nueva versión de tarifa':'Tarifas de movilidad'} description={editing?'Crea una versión con nuevos importes y revisa los cambios antes de publicar.':'Compara reglas y publica nuevas versiones con trazabilidad regulatoria.'}>{hasPermission&&<button className="button primary" onClick={()=>{if(!editing)hydrate(feed.data!.current);setEditing(!editing);}} disabled={!feed.data}>{editing?'Volver al catálogo':'Nueva versión'}</button>}</PageHeader>
    <p className="callout info">Los viajes activos conservan la versión aceptada al inicio · Importes de laboratorio, no tarifas oficiales.</p><Feed feed={feed}>{data=>{const selected=selectedVersion??data.current;return <><div className="fare-workspace"><Panel title="Catálogo de versiones"><div className="filter-bar"><Field id="fare-search" label="Buscar versión"><input id="fare-search" placeholder="Ej. v3" value={fareSearch} onChange={e=>setFareSearch(e.target.value)}/></Field><Field id="fare-state" label="Estado"><select id="fare-state" value={fareState} onChange={e=>setFareState(e.target.value)}><option value="">Todos</option>{['ACTIVE','SCHEDULED','DRAFT','SUPERSEDED'].map(v=><option key={v}>{v}</option>)}</select></Field></div><DataTable label="Catálogo de tarifas" rows={[...data.versions,...(hasPermission?data.drafts:[])].filter(v=>(!fareSearch||('v'+v.version).includes(fareSearch.toLowerCase()))&&(!fareState||v.status===fareState))} columns={[{id:'version',header:'Versión',cell:({row})=><button className="text-button" onClick={()=>setSelectedVersion(row.original)}>{'v'+row.original.version}</button>},{id:'date',header:'Vigencia',cell:({row})=>dateTime(row.original.effectiveAt)},{id:'state',header:'Estado',cell:({row})=><Badge state={row.original.status}/>}]}/></Panel><Panel title={'Detalle de tarifa v'+selected.version} action={<Badge state={selected.status}/>}><div className="content-pad"><div className="review-strip"><div><small>Moneda</small><strong>{selected.currency}</strong></div><div><small>Vigente desde</small><strong>{dateTime(selected.effectiveAt)}</strong></div></div><h3>Reglas de cobro por modo</h3>{Object.entries(selected.amounts).map(([mode,value])=><Row key={mode} title={modeNames[mode]??mode}><strong>{formatMoney(value)}</strong></Row>)}<h3>Regla multimodal</h3><p className="callout info">Descuento por transbordo: {formatMoney(selected.discount)} dentro de {selected.transferMinutes} minutos.</p><p>{selected.reason}</p><small>Publicado por: {selected.actor}</small>{hasPermission&&<a className="button primary full" href="#fare-editor" onClick={()=>{hydrate({...selected,version:data.current.version});setEditing(true);}}>Crear versión a partir de esta</a>}</div></Panel></div><div className="fare-current"><Panel title="Tarifa vigente" description={data.current.reason} action={<Badge state={data.current.status}/>}>
        <div className="content-pad summary-grid"><div><small>Versión</small><strong>v{data.current.version}</strong></div><div><small>Moneda</small><strong>BOB · bolivianos</strong></div>
          <div><small>Vigente desde</small><strong>{dateTime(data.current.effectiveAt)}</strong></div>
          <div><small>Descuento por transbordo</small><strong>{formatMoney(data.current.discount)}</strong></div></div>
      </Panel>
      </div><div id="fare-editor">{hasPermission&&<Panel title="Nueva versión de tarifa" description="Los viajes en curso conservan la versión que aceptaron al iniciar." className="wide-panel form-panel">
        <div className="content-pad fare-edit-grid"><Form onSubmit={handleSubmit(form=>void action.run<Review>('payments/preview',body(form),r=>{setReview(r);setDraft(null);setSignature(JSON.stringify(form));}),()=>setAttempt(n=>n+1))}>
          <ErrorSummary errors={Object.fromEntries(Object.entries(errors).map(([k,v])=>['fare-'+k,v.message]))} attempt={attempt}/>
          {base!==data.current.version&&<div className="callout warning"><Activity/><div><strong>La versión vigente cambió.</strong><button type="button" className="text-button" onClick={()=>{setBase(data.current.version);setReview(null);setDraft(null);}}>Usar la nueva versión base y mantener mis importes</button></div></div>}
          <fieldset className="field-grid"><legend>Importes por modo · BOB</legend>
            {paidModes.map(mode=><Field key={mode} id={'fare-'+mode} label={modeNames[mode]} error={errors[mode]?.message}>
              <div className="decor-input money-input"><span>Bs</span><input id={'fare-'+mode} inputMode="decimal" {...register(mode)} aria-invalid={Boolean(errors[mode])}/></div></Field>)}
            <Field id="fare-walk" label="Caminata"><input id="fare-walk" value="Bs 0,00" readOnly/></Field></fieldset>
          <fieldset className="field-grid"><legend>Transbordos y vigencia</legend>
            <Field id="fare-discount" label="Descuento por transbordo (BOB)" error={errors.discount?.message}><input id="fare-discount" inputMode="decimal" {...register('discount')}/></Field>
            <Field id="fare-transferMinutes" label="Ventana de transbordo (min)" error={errors.transferMinutes?.message}><input id="fare-transferMinutes" inputMode="numeric" {...register('transferMinutes')}/></Field>
            <Field id="fare-effectiveAt" label="Inicio de vigencia" help="Hora de Bolivia. Vacío para vigencia inmediata."><input id="fare-effectiveAt" type="datetime-local" {...register('effectiveAt')} aria-describedby="fare-effectiveAt-help"/></Field>
            <Field id="fare-base" label="Versión de referencia"><input id="fare-base" value={'v'+base} readOnly/></Field>
            <Field id="fare-reason" label="Motivo de la nueva versión" wide error={errors.reason?.message}><textarea id="fare-reason" rows={3} maxLength={300} {...register('reason')} aria-invalid={Boolean(errors.reason)}/></Field></fieldset>
          <div className="actions"><button className="button primary" disabled={action.pending||base!==data.current.version}>Calcular vista previa</button>
            {isDirty&&<Confirm label="Restablecer formulario" secondary title="Descartar cambios del formulario" onConfirm={()=>hydrate(data.current)}><p>Se restaurarán los valores vigentes de la tarifa.</p></Confirm>}</div>
        </Form>
        {!ready&&<aside className="fare-preview"><h2>Vista previa del cálculo</h2><p>Compara un viaje de ejemplo con la versión vigente y la propuesta.</p><div className="review-strip"><div><small>Versión base vigente</small><strong>v{data.current.version}</strong></div><div><small>Estado</small><strong>Borrador</strong></div></div><p>Completa los importes y el motivo, y pulsa Calcular vista previa. Si cambias un valor, vuelve a calcular antes de guardar.</p><div className="callout info">Los importes se expresan en BOB. El modelo actual cobra los modos compartidos por tramo.</div></aside>}{ready&&<div className="detail-panel flow-stack fare-preview"><h2>Vista previa del cálculo</h2><p>Ejemplo: {review.sample.map(mode=>modeNames[mode]).join(' + ')}</p><div className="review-strip"><div><small>Bus · vigente / propuesta</small><strong>{formatMoney(data.current.amounts.bus)} / {formatMoney(toCents(values.bus))}</strong></div><div><small>Metro · vigente / propuesta</small><strong>{formatMoney(data.current.amounts.metro)} / {formatMoney(toCents(values.metro))}</strong></div></div>
          <div className="review-strip"><div><small>Antes</small><strong>{formatMoney(review.before)}</strong></div><div><small>Con la nueva tarifa</small><strong>{formatMoney(review.after)}</strong></div>
            <div><small>Tramos</small><strong>{review.sample.map(s=>modeNames[s]).join(' · ')}</strong></div></div>
          <p className="callout info">Diferencia por viaje: {formatMoney(review.after-review.before)}</p>{!draft?<button className="button secondary" disabled={action.pending} onClick={()=>void action.run<Fare>('payments/draft',body(values),setDraft)}>Guardar borrador</button>:
          <Confirm label="Publicar nueva tarifa" title="Confirmar publicación de la tarifa" disabled={action.pending||base!==data.current.version}
            onConfirm={()=>void action.run<Fare>('payments/publish',{draftId:draft.id},published=>{
              setDraft(null);setReview(null);action.setMessage('Versión v'+published.version+' '+(published.status==='SCHEDULED'?'programada.':'publicada y vigente.'));
            })}><p>{values.reason}</p><p>La operación quedará registrada y los viajes activos conservarán su tarifa.</p></Confirm>}
        </div>}<Feedback action={action}/></div>
      </Panel>}</div>
      <Panel className="wide-panel" title="Historial de versiones" description="Versiones publicadas y vigencia registrada.">
        <DataTable label="Historial de tarifas" rows={data.versions} columns={[{id:'version',header:'Versión',cell:({row})=>'v'+row.original.version},{id:'state',header:'Estado',cell:({row})=><Badge state={row.original.status}/>},
          {id:'date',header:'Desde',cell:({row})=>dateTime(row.original.effectiveAt)},{accessorKey:'reason',header:'Motivo'}]}/>
        {hasPermission&&data.drafts.length>0&&<details className="settings margin-box"><summary>Borradores guardados</summary><div className="detail-body">{data.drafts.map(d=><Row key={d.id} title={d.reason} detail={dateTime(d.effectiveAt)}>
          <button className="button secondary" onClick={()=>{hydrate({...d,version:data.current.version});const form={...Object.fromEntries(paidModes.map(key=>[key,(d.amounts[key]/100).toFixed(2)])),
            discount:(d.discount/100).toFixed(2),transferMinutes:String(d.transferMinutes),reason:d.reason,effectiveAt:''} as FareForm;reset(form);setDraft(null);}}>Cargar valores</button></Row>)}</div></details>}
      </Panel>
    </>;}}</Feed>
  </div>;
}
const eventLabels:Record<string,string>={BusRerouted:'Ruta aplicada',RerouteFailed:'Desvío sin alternativa',RerouteAcknowledged:'Acuse del conductor',
  TariffVersionPublished:'Tarifa publicada',TariffVersionActivated:'Tarifa activada',NotificationDeliveryUpdated:'Entrega de aviso'};
type Entry={auditId:string;eventType:string;occurredAt:string;entityId:string;actorId:string;result:string;reason:string|null;correlationId:string;before:unknown;after:unknown;evidence:unknown};
type AuditRow={seq:number;entry:Entry;hash:string};
type AuditResponse={range:{from:string;to:string};rows:AuditRow[];total:number};
type AuditFilters=z.infer<typeof auditFilters>;
const auditFilters=z.object({from:z.string(),to:z.string(),type:z.string(),entity:z.string(),actor:z.string(),correlation:z.string()})
  .refine(d=>!d.from||!d.to||d.from<=d.to,{path:['to'],message:'La fecha final debe ser igual o posterior a la inicial.'});
function calendarQuarter(date=new Date()) {
  const year=date.getFullYear(), start=Math.floor(date.getMonth()/3)*3;
  const local=(date:Date)=>[date.getFullYear(),String(date.getMonth()+1).padStart(2,'0'),String(date.getDate()).padStart(2,'0')].join('-');
  return {from:local(new Date(year,start,1)),to:local(new Date(year,start+3,0))};
}
export function Audit() {
  const quarter=calendarQuarter();
  const [filters,setFilters]=useState<Record<string,string>>(period(quarter.from,quarter.to));
  const [page,setPage]=useState(1);
  const [record,setRecord]=useState<AuditRow|null>(null);
  const [attempt,setAttempt]=useState(0);
  const [verify,setVerify]=useState<null|{valid:boolean;records:number;missing?:string[]}>(null);
  const action=useAction();
  const feed=useFeed<AuditResponse>('audit-analytics/audit'+query({...filters,page:String(page)}),10000);
  useEffect(()=>{if(!record&&feed.data?.rows[0]) setRecord(feed.data.rows[0]);},[feed.data,record]);
  const causal=useFeed<AuditResponse>('audit-analytics/case?correlation='+encodeURIComponent(record?.entry.correlationId??''),undefined,Boolean(record));
  const {register,handleSubmit,formState:{errors},reset}=useForm<AuditFilters>({resolver:zodResolver(auditFilters),defaultValues:{...quarter,type:'',entity:'',actor:'',correlation:''},shouldFocusError:false});
  async function reconcile() {
    try {
      const result=await api('audit-analytics/reconciliation');
      setVerify({...result.integrity,missing:result.missing});
    } catch(cause) {action.setError(cause as APIError);}
  }
  return <div className="audit-page"><PageHeader section="Regulación y trazabilidad" title="Auditoría de decisiones" description="Consulta cambios de ruta y tarifas con su evidencia y cadena causal.">
    <button className="button secondary" onClick={()=>void reconcile()}><ShieldCheck size={17}/> Verificar y conciliar</button></PageHeader>
    {verify&&<div className={'callout '+(verify.valid&&verify.missing?.length===0?'success':'warning')} role="status"><ShieldCheck/><div>
      <strong>{verify.valid?'Cadena íntegra':'Se detectó una discrepancia en la cadena'} · {verify.records} registros</strong>
      <p>{verify.missing?.length?verify.missing.length+' decisiones o publicaciones sin evidencia proyectada.':'Las decisiones contrastadas tienen evidencia proyectada.'}</p></div></div>}
    <Panel title="Filtros del trimestre" description="Consulta el trimestre actual o define un intervalo y un tipo de evidencia.">
      <div className="content-pad"><Form onSubmit={handleSubmit(values=>{const {from,to,...rest}=values;setFilters({...period(from,to),...rest});setPage(1);setRecord(null);},()=>setAttempt(n=>n+1))}>
        <ErrorSummary errors={{'audit-to':errors.to?.message}} attempt={attempt}/>
        <div className="filter-fields">
          <Field id="audit-from" label="Desde"><input id="audit-from" type="date" {...register('from')}/></Field>
          <Field id="audit-to" label="Hasta" error={errors.to?.message}><input id="audit-to" type="date" {...register('to')} aria-invalid={Boolean(errors.to)}/></Field>
          <Field id="audit-type" label="Tipo de evidencia"><select id="audit-type" {...register('type')}><option value="">Todos</option>{Object.entries(eventLabels).map(([k,v])=><option value={k} key={k}>{v}</option>)}</select></Field>
        </div>
        <details className="settings"><summary>Identificadores y correlación</summary><div className="detail-body filter-fields">
          <Field id="audit-entity" label="Entidad"><input id="audit-entity" {...register('entity')}/></Field>
          <Field id="audit-actor" label="Actor"><input id="audit-actor" {...register('actor')}/></Field>
          <Field id="audit-correlation" label="Correlación"><input id="audit-correlation" {...register('correlation')}/></Field>
        </div></details>
        <div className="actions"><button className="button primary">Aplicar filtros</button><button type="button" className="button quiet" onClick={()=>{reset();setFilters(period(quarter.from,quarter.to));setPage(1);setRecord(null);}}>Restaurar trimestre</button></div>
      </Form></div></Panel>
    <div className="audit-summary"><div><strong>{feed.data?.total??0}</strong><span>Registros del período</span></div><div><strong>{verify?verify.records:'—'}</strong><span>{verify?.valid?'Cadena íntegra':'Verificación disponible'}</span></div><div><strong>{verify?.missing?.length??'—'}</strong><span>Pendientes de conciliación</span></div><p>Datos de demostración · Sin información de pasajeros.</p></div><div className="audit-workspace"><Panel className="wide-panel" title="Registro regulatorio" description={feed.data?feed.data.total+' coincidencias con los filtros aplicados':undefined}
      action={<Confirm label="Exportar evidencia" title="Exportar resultados filtrados" secondary disabled={action.pending||!feed.data} onConfirm={()=>void action.run('audit-analytics/export',Object.fromEntries(Object.entries(filters).filter(([,v])=>v)),value=>download('urbanflow-auditoria',value))}>
        <p>{feed.data?.total??0} registros. El archivo incluye período, filtros, verificación y referencia de exportación.</p></Confirm>}>
      <Feed feed={feed}>{data=><><DataTable label="Registro regulatorio" rows={data.rows} columns={[
        {id:'date',header:'Fecha y hora',cell:({row})=>dateTime(row.original.entry.occurredAt)},{id:'kind',header:'Evidencia',cell:({row})=>eventLabels[row.original.entry.eventType]??row.original.entry.eventType},
        {id:'entity',header:'Entidad',cell:({row})=>row.original.entry.entityId},{id:'result',header:'Resultado',cell:({row})=><Badge state={row.original.entry.result??'PENDING'}/>},
        {id:'detail',header:'Detalle',cell:({row})=><button className="text-button" onClick={()=>setRecord(row.original)}>Ver registro</button>},
      ]}/><div className="content-pad actions"><button className="button secondary" disabled={page===1} onClick={()=>setPage(p=>p-1)}>Anterior</button><span>Página {page}</span>
        <button className="button secondary" disabled={page*25>=data.total} onClick={()=>setPage(p=>p+1)}>Siguiente</button></div></>}</Feed>
      <div className="feedback-wrap"><Feedback action={action}/></div>
    </Panel>
    {record&&<Panel className="wide-panel" title={eventLabels[record.entry.eventType]??record.entry.eventType} description={record.entry.reason??'Detalle y correlación del registro'}>
      <div className="content-pad flow-stack"><div className="review-strip"><div><small>Actor</small><strong>{record.entry.actorId}</strong></div><div><small>Correlación</small><code className="breakable">{record.entry.correlationId}</code></div></div>
        <div className="field-grid"><div><h3>Antes</h3><pre>{JSON.stringify(record.entry.before,null,2)}</pre></div><div><h3>Después</h3><pre>{JSON.stringify(record.entry.after,null,2)}</pre></div></div>
        <h3>Datos de evidencia</h3><pre>{JSON.stringify(record.entry.evidence,null,2)}</pre><h3>Cadena causal</h3>
        <Feed feed={causal}>{results=><div className="rows">{[...results.rows].reverse().map(r=><Row key={r.seq} title={eventLabels[r.entry.eventType]} detail={dateTime(r.entry.occurredAt)}><Badge state={r.entry.result??'PENDING'}/></Row>)}</div>}</Feed>
      </div>
    </Panel>}{!record&&<Panel title="Detalle del evento"><Empty title="Selecciona un registro">Consulta el motivo, el antes y después y la cadena causal del evento.</Empty></Panel>}</div>
  </div>;
}
