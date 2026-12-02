import {useEffect,useState} from 'react';
import {Link as NavLink,useNavigate} from 'react-router-dom';
import {useForm} from 'react-hook-form';
import {zodResolver} from '@hookform/resolvers/zod';
import {z} from 'zod';
import {toast} from 'sonner';
import {
  BatteryLow,Bike,Building2,Check,ClipboardList,Clock3,FlaskConical,Home,Info,
  Layers,MapPin,Radio,Settings,Tag,
} from 'lucide-react';
import {useAction,useFeed,type Actor} from './api';
import {ErrorSummary,Feedback,Feed} from './ui';

type ProviderCatalog={
  organization:string;
  organizationName:string;
  availableDevices:string[];
  stations:{id:string;name:string}[];
};

const vehicleSchema=z.object({
  code:z.string().trim().regex(/^[A-Za-z]{2,4}-\d{2,5}$/,'Usa un formato de código válido (ej. SC-052).'),
  mode:z.enum(['scooter','bicycle']),
  deviceId:z.string().min(1,'Selecciona un dispositivo de rastreo GPS.'),
  station:z.string().min(1,'Selecciona una ubicación operativa.'),
});

const vehicleTypeLabels:Record<'scooter'|'bicycle',string>={
  scooter:'Scooter eléctrico',
  bicycle:'Bicicleta eléctrica',
};

export function VerifyDevicePanel({vehicleId,deviceId}:{vehicleId:string;deviceId?:string}) {
  const action=useAction();
  return <div className="uf-ext-verify-box">
    <strong><Clock3 size={16}/> Confirmación de dispositivo requerida</strong>
    <p>La unidad <strong>{vehicleId}</strong> {deviceId?'('+deviceId+') ':''}está en estado <em>Pendiente de verificación</em> (No reservable). Confirma la conexión inicial con el emulador GPS de laboratorio para habilitarla con telemetría.</p>
    <div className="actions">
      <button type="button" className="button primary" disabled={action.pending}
        onClick={()=>void action.run('shared-mobility/verify-device',{vehicleId},()=>{
          action.setMessage('Dispositivo confirmado. La unidad ya está disponible para reservas.');
          toast.success('Unidad '+vehicleId+' verificada y disponible.');
        })}>
        <Radio size={16}/> {action.pending?'Verificando dispositivo…':'Confirmar señal del dispositivo GPS'}
      </button>
    </div>
    <Feedback action={action}/>
  </div>;
}

export function RegisterVehicleScreen({actor}:{actor:Actor}) {
  const catalog=useFeed<ProviderCatalog>('shared-mobility/provider-catalog',10000);
  const navigate=useNavigate();
  const action=useAction();
  const [attempt,setAttempt]=useState(0);

  const form=useForm<z.infer<typeof vehicleSchema>>({
    resolver:zodResolver(vehicleSchema),
    defaultValues:{code:'SC-052',mode:'scooter',deviceId:'',station:'central'},
    shouldFocusError:false,
  });

  const {register,handleSubmit,watch,setValue,formState:{errors}}=form;
  const code=watch('code');
  const mode=watch('mode');
  const deviceId=watch('deviceId');
  const station=watch('station');

  const devices=catalog.data?.availableDevices??[];
  const stations=catalog.data?.stations??[];
  const orgName=catalog.data?.organizationName??actor.org;

  useEffect(()=>{
    if(!devices.length) return;
    if(!deviceId||!devices.includes(deviceId)) {
      const prefix=mode==='scooter'?'GPS-SC-':'GPS-BC-';
      const preferred=devices.find(d=>d.startsWith(prefix))??devices[0];
      setValue('deviceId',preferred,{shouldValidate:false});
    }
  },[devices,deviceId,mode,setValue]);

  useEffect(()=>{
    if(stations.length&&!stations.some(s=>s.id===station)) {
      setValue('station',stations[0].id,{shouldValidate:false});
    }
  },[stations,station,setValue]);

  const stationName=stations.find(s=>s.id===station)?.name??'Sin seleccionar';
  const normalizedCode=code.trim().toUpperCase()||'—';

  const onSubmit=handleSubmit(data=>{
    void action.run<{id:string}>('shared-mobility/register-vehicle',{
      code:data.code.trim().toUpperCase(),
      mode:data.mode,
      deviceId:data.deviceId,
      station:data.station,
    },created=>{
      toast.success('Unidad '+created.id+' registrada en estado Pendiente de verificación.');
      navigate('/proveedor/flota?selected='+encodeURIComponent(created.id));
    });
  },()=>setAttempt(n=>n+1));

  return <div className="uf-ext-page">
    <nav className="uf-ext-crumb" aria-label="Ruta de navegación">
      <NavLink to="/proveedor/flota"><Home size={15}/></NavLink>
      <span>/</span>
      <NavLink to="/proveedor/flota">Mi flota</NavLink>
      <span>/</span>
      <span className="current">Registrar vehículo</span>
    </nav>

    <header className="uf-ext-header">
      <div className="uf-ext-title-wrap">
        <span className="uf-ext-icon-box"><Bike size={25}/></span>
        <div>
          <div className="uf-ext-title-row">
            <h1>Registrar vehículo</h1>
            <span className="uf-ext-demo-pill"><FlaskConical size={13}/> Demostración</span>
          </div>
          <p>Incorpora una nueva unidad a tu flota para su operación en la plataforma.</p>
        </div>
      </div>

      <div className="uf-ext-scope-note" role="note">
        <Info size={17}/>
        <span>Extensión propuesta para F08 (Gestión de flota propia). Los campos son una configuración mínima de demostración.</span>
      </div>
    </header>

    <Feed feed={catalog}>{()=><form className="uf-ext-grid" onSubmit={onSubmit} noValidate>
      <div className="uf-ext-col">
        <ErrorSummary errors={{
          'veh-code':errors.code?.message,
          'veh-mode':errors.mode?.message,
          'veh-device':errors.deviceId?.message,
          'veh-station':errors.station?.message,
        }} attempt={attempt}/>

        <section className="uf-ext-card">
          <div className="uf-ext-card-head">
            <span className="uf-ext-card-icon blue"><Layers size={20}/></span>
            <div>
              <h2>Identificación de la unidad</h2>
              <p>Datos básicos para su registro en la flota.</p>
            </div>
          </div>

          <div className="uf-ext-form-rows">
            <div className="uf-ext-form-row">
              <label className="uf-ext-form-label" htmlFor="veh-code">Código de unidad<span className="req">*</span></label>
              <div>
                <div className="uf-ext-input-wrap">
                  <Tag size={16}/>
                  <input id="veh-code" placeholder="SC-052" maxLength={16} {...register('code')}
                    aria-invalid={Boolean(errors.code)} aria-describedby={errors.code?'veh-code-error':undefined}/>
                </div>
                {errors.code&&<span id="veh-code-error" className="field-error">{errors.code.message}</span>}
              </div>
              <span className="uf-ext-hint"><Info size={14}/> Identificador único dentro de su flota.</span>
            </div>

            <div className="uf-ext-form-row">
              <label className="uf-ext-form-label" htmlFor="veh-mode">Tipo de vehículo<span className="req">*</span></label>
              <div>
                <div className="uf-ext-input-wrap">
                  <Bike size={16}/>
                  <select id="veh-mode" {...register('mode')} aria-invalid={Boolean(errors.mode)}>
                    <option value="scooter">Scooter eléctrico</option>
                    <option value="bicycle">Bicicleta eléctrica</option>
                  </select>
                </div>
                {errors.mode&&<span className="field-error">{errors.mode.message}</span>}
              </div>
              <span className="uf-ext-hint"><Info size={14}/> Tipo de unidad que se integrará al servicio.</span>
            </div>

            <div className="uf-ext-form-row">
              <label className="uf-ext-form-label" htmlFor="veh-org">Organización</label>
              <div className="uf-ext-input-wrap">
                <Building2 size={16}/>
                <select id="veh-org" value={orgName} disabled aria-readonly="true">
                  <option value={orgName}>{orgName}</option>
                </select>
              </div>
              <span className="uf-ext-hint"><Info size={14}/> Organización propietaria de la unidad.</span>
            </div>
          </div>
        </section>

        <section className="uf-ext-card">
          <div className="uf-ext-card-head">
            <span className="uf-ext-card-icon blue"><Settings size={20}/></span>
            <div>
              <h2>Configuración operativa</h2>
              <p>Parámetros para su seguimiento y operación.</p>
            </div>
          </div>

          <div className="uf-ext-form-rows">
            <div className="uf-ext-form-row">
              <label className="uf-ext-form-label" htmlFor="veh-device">Dispositivo de rastreo<span className="req">*</span></label>
              <div>
                <div className="uf-ext-input-wrap">
                  <Radio size={16}/>
                  <select id="veh-device" {...register('deviceId')} aria-invalid={Boolean(errors.deviceId)}>
                    {!devices.length&&<option value="">Sin dispositivos disponibles</option>}
                    {devices.map(dev=><option key={dev} value={dev}>{dev}</option>)}
                  </select>
                </div>
                {errors.deviceId&&<span className="field-error">{errors.deviceId.message}</span>}
              </div>
              <span className="uf-ext-hint"><Info size={14}/> Seleccione el dispositivo GPS asignado.</span>
            </div>

            <div className="uf-ext-form-row">
              <label className="uf-ext-form-label" htmlFor="veh-station">Ubicación operativa<span className="req">*</span></label>
              <div>
                <div className="uf-ext-input-wrap">
                  <MapPin size={16}/>
                  <select id="veh-station" {...register('station')} aria-invalid={Boolean(errors.station)}>
                    {stations.map(st=><option key={st.id} value={st.id}>{st.name}</option>)}
                  </select>
                </div>
                {errors.station&&<span className="field-error">{errors.station.message}</span>}
              </div>
              <span className="uf-ext-hint"><Info size={14}/> Punto base o estación de operación.</span>
            </div>

            <div className="uf-ext-form-row">
              <span className="uf-ext-form-label">Batería</span>
              <div className="uf-ext-pills">
                <span className="uf-ext-pill slate"><BatteryLow size={15}/> Sin telemetría aún</span>
              </div>
              <span className="uf-ext-hint"><Info size={14}/> El nivel se mostrará cuando el dispositivo confirme la unidad.</span>
            </div>

            <div className="uf-ext-form-row">
              <span className="uf-ext-form-label">Estado inicial<span className="req">*</span></span>
              <div className="uf-ext-pills">
                <span className="uf-ext-pill amber"><Clock3 size={14}/> Pendiente de verificación</span>
                <span className="uf-ext-pill slate">No reservable</span>
              </div>
              <span className="uf-ext-hint"><Info size={14}/> La unidad se habilitará una vez confirmada por el dispositivo.</span>
            </div>
          </div>
        </section>
      </div>

      <aside className="uf-ext-col">
        <section className="uf-ext-card">
          <div className="uf-ext-card-head">
            <span className="uf-ext-card-icon blue"><ClipboardList size={20}/></span>
            <div>
              <h2>Resumen y validaciones</h2>
              <p>Revise la información antes de registrar la unidad.</p>
            </div>
          </div>

          <div className="uf-ext-kv-list">
            <div className="uf-ext-kv">
              <span className="uf-ext-kv-label"><Bike size={15}/> Unidad</span>
              <span className="uf-ext-kv-val">{normalizedCode}</span>
            </div>
            <div className="uf-ext-kv">
              <span className="uf-ext-kv-label"><Tag size={15}/> Tipo</span>
              <span className="uf-ext-kv-val">{vehicleTypeLabels[mode]}</span>
            </div>
            <div className="uf-ext-kv">
              <span className="uf-ext-kv-label"><Building2 size={15}/> Organización</span>
              <span className="uf-ext-kv-val">{orgName}</span>
            </div>
            <div className="uf-ext-kv">
              <span className="uf-ext-kv-label"><MapPin size={15}/> Ubicación operativa</span>
              <span className="uf-ext-kv-val">{stationName}</span>
            </div>
            <div className="uf-ext-kv">
              <span className="uf-ext-kv-label"><Radio size={15}/> Dispositivo de rastreo</span>
              <span className="uf-ext-kv-val">{deviceId||'Sin seleccionar'}</span>
            </div>
            <div className="uf-ext-kv">
              <span className="uf-ext-kv-label"><BatteryLow size={15}/> Batería</span>
              <span className="uf-ext-kv-val">Sin telemetría aún</span>
            </div>
            <div className="uf-ext-kv">
              <span className="uf-ext-kv-label"><Clock3 size={15}/> Estado inicial</span>
              <span className="uf-ext-pill amber">Pendiente de verificación</span>
            </div>
          </div>

          <div className="uf-ext-summary-callout">
            <Info size={18}/>
            <div>
              <strong>Confirmación de dispositivo requerida</strong>
              La unidad se registrará en estado «Pendiente de verificación». Se hará disponible para reservas y operación una vez que el dispositivo GPS confirme la conexión y el reporte de la unidad.
            </div>
          </div>

          <Feedback action={action}/>

          <div className="uf-ext-btn-pair">
            <button type="submit" className="uf-ext-btn-primary" disabled={action.pending||!devices.length}>
              <Check size={17}/>
              <span>{action.pending?'Registrando…':'Registrar vehículo'}</span>
            </button>
            <button type="button" className="uf-ext-btn-secondary" onClick={()=>navigate('/proveedor/flota')}>
              Cancelar
            </button>
          </div>
        </section>
      </aside>
    </form>}</Feed>
  </div>;
}
