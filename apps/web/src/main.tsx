import {lazy,Suspense,useEffect,useState,type ReactNode} from 'react';
import {createRoot} from 'react-dom/client';
import {BrowserRouter,Link,NavLink,Navigate,Route,Routes,useLocation,useNavigate} from 'react-router-dom';
import {QueryClient,QueryClientProvider,useQueryClient} from '@tanstack/react-query';
import {useForm} from 'react-hook-form';
import {zodResolver} from '@hookform/resolvers/zod';
import {z} from 'zod';
import {io} from 'socket.io-client';
import {Toaster,toast} from 'sonner';
import {Activity,BarChart3,Bell,Bike,Bus,ChevronDown,Clock3,Coins,Eye,EyeOff,Info,Layers,LockKeyhole,LogOut,Mail,Menu,Route as RouteIcon,Settings,ShieldCheck,UserRound,Users,Wallet,Wifi,WifiOff,X,type LucideIcon} from 'lucide-react';
import {api,dateTime,formatMoney,labels,useAction,useFeed,type Actor} from './api';
import {Brand,Empty,ErrorSummary,Feedback,Field,Form,PageHeader,Panel} from './ui';
import {DamageScreen,Mobility,Planner,Profile,TripsScreen,Wallet as WalletScreen} from './citizen';
import {Driver,Finance,Notices,Provider,Traffic} from './operations';
import {AdminOrganizations,AdminRoles,AdminSettings,AdminUsers} from './admin';
import {TopupScreen} from './topup';
import {RegisterVehicleScreen} from './register-vehicle';
import '@fontsource-variable/inter';
import './styles.css';
import './metropolitan.css';
import './admin.css';
import './hackathon.css';

const query=new QueryClient({defaultOptions:{queries:{staleTime:2000,refetchOnWindowFocus:true}}});
const Indicators=lazy(()=>import('./municipal').then(module=>({default:module.Indicators})));
const Audit=lazy(()=>import('./municipal').then(module=>({default:module.Audit})));
const Tariffs=lazy(()=>import('./municipal').then(module=>({default:module.Tariffs})));
const home:Record<string,string>={citizen:'/app/mapa',driver:'/conductor/servicio',traffic:'/trafico/centro',provider:'/proveedor/flota',
  authority:'/municipal/indicadores',analyst:'/municipal/indicadores',finance:'/finanzas/conciliacion',auditor:'/auditoria/eventos',admin:'/admin/usuarios'};
type NavItem={to:string;label:string;icon:LucideIcon};
const mapNav:NavItem={to:'/app/mapa',label:'Planificador de viajes',icon:RouteIcon};
const noticeNav:NavItem={to:'/avisos',label:'Notificaciones',icon:Bell};
const nav:Record<string,NavItem[]>={
  citizen:[mapNav,{to:'/app/viajes',label:'Mi viaje',icon:Bus},{to:'/app/movilidad',label:'Movilidad compartida',icon:Bike},{to:'/app/pagos',label:'Pagos',icon:Wallet},
    {to:'/app/perfil',label:'Perfil',icon:UserRound},noticeNav],
  driver:[{to:home.driver,label:'Mi servicio',icon:Bus},noticeNav],
  traffic:[{to:home.traffic,label:'Centro de control',icon:Activity},noticeNav],
  provider:[{to:home.provider,label:'Mi flota',icon:Bike}],
  authority:[{to:home.authority,label:'Indicadores',icon:BarChart3},{to:'/municipal/tarifas',label:'Tarifas',icon:Coins}],
  analyst:[{to:home.analyst,label:'Indicadores',icon:BarChart3}],
  finance:[{to:home.finance,label:'Conciliación',icon:Wallet}],
  auditor:[{to:home.auditor,label:'Registro regulatorio',icon:ShieldCheck},{to:'/municipal/tarifas',label:'Tarifas',icon:Coins}],
  admin:[{to:home.admin,label:'Usuarios y accesos',icon:Users},{to:'/admin/roles',label:'Roles y permisos',icon:ShieldCheck},{to:'/admin/organizaciones',label:'Organizaciones',icon:Layers},
    {to:'/admin/configuracion',label:'Configuración',icon:Settings}],
};
function useRealtime(actor?:Actor) {
  const client=useQueryClient();
  const [connected,setConnected]=useState(false);
  const [online,setOnline]=useState(navigator.onLine);
  useEffect(()=>{
    const socket=io({path:'/socket.io',reconnectionDelayMax:10000});
    socket.on('connect',()=>{setConnected(true);void client.invalidateQueries();});
    socket.on('disconnect',()=>setConnected(false));
    socket.on('telemetry:updated',()=>{void client.invalidateQueries({queryKey:['telemetry/live']});});
    socket.on('notice:updated',()=>{void client.invalidateQueries({queryKey:['notifications/inbox']});});
    const sync=()=>setOnline(navigator.onLine);
    window.addEventListener('online',sync);window.addEventListener('offline',sync);
    return()=>{socket.disconnect();window.removeEventListener('online',sync);window.removeEventListener('offline',sync);};
  },[client,actor?.id]);
  return {connected,online};
}
function Shell({actor,children}:{actor?:Actor;children:ReactNode}) {
  const {connected,online}=useRealtime(actor);
  const location=useLocation();
  const client=useQueryClient();
  const [expanded,setExpanded]=useState(false);
  const [account,setAccount]=useState(false);
  const [logging,setLogging]=useState(false);
  const [updated,setUpdated]=useState(()=>new Date());
  const items=actor?nav[actor.role]??[]:[mapNav];
  const canReadNotices=items.some(item=>item.to===noticeNav.to);
  useEffect(()=>{setExpanded(false);setAccount(false);},[location.pathname]);
  useEffect(()=>client.getQueryCache().subscribe(event=>{
    if(event.type==='updated'&&event.action.type==='success') setUpdated(prev=>{const now=new Date();return now.getTime()-prev.getTime()<60000&&now.getMinutes()===prev.getMinutes()?prev:now;});
  }),[client]);
  async function logout() {
    setLogging(true);
    try {
      await api('session/logout',{});
      client.clear();
      window.location.replace('/ingresar');
    } catch {toast.error('No se pudo confirmar el cierre de sesión. Intenta de nuevo.');}
    finally {setLogging(false);}
  }
  return <div className="shell">
    <a className="skip-link" href="#main">Saltar al contenido</a>
    <aside className={'sidebar '+(expanded?'expanded':'')}>
      <Link className="brand-link" to={actor?home[actor.role]:'/app/mapa'} aria-label="UrbanFlow, inicio"><Brand/></Link>
      <div className="sidebar-role">{actor?labels[actor.role]:'Consulta pública'}</div>
      <nav aria-label="Navegación principal">{items.map(({to,label,icon:Icon})=><NavLink key={to} to={to}><Icon size={19}/>{label}</NavLink>)}</nav>
      <img className="sidebar-city" src="/branding/AUTOBUSLOGONavbar.png" alt="" width="1200" height="896"/>
    </aside>
    {expanded&&<button className="backdrop" onClick={()=>setExpanded(false)} aria-label="Cerrar navegación"/>}
    <div className="shell-main">
      <header className="topbar">
        <div className="topbar-context"><button className="icon-button menu-toggle" aria-label={expanded?'Cerrar menú':'Abrir menú'} aria-expanded={expanded} onClick={()=>setExpanded(v=>!v)}>{expanded?<X/>:<Menu/>}</button>
          <Link className="brand-link topbar-brand" to={actor?home[actor.role]:'/app/mapa'}><Brand/></Link>
          <span className="topbar-env"><Info size={16}/><span>Entorno de demostración</span></span></div>
        <div className="topbar-right">
          <span className="topbar-updated"><Clock3 size={17}/><span>Última actualización: {dateTime(updated.toISOString())}</span></span>
          <span className={'connection '+(connected&&online?'online':'offline')} role="status">{connected&&online?<Wifi size={15}/>:<WifiOff size={15}/>}<span>{!online?'Sin conexión':connected?'En línea':'Actualización por consulta'}</span></span>
          {canReadNotices&&<Link to={noticeNav.to} className="icon-button topbar-notice" aria-label="Notificaciones"><Bell size={20}/></Link>}
          {actor?<div className="account"><button type="button" className="account-button" aria-expanded={account} aria-label="Menú de cuenta" onClick={()=>setAccount(v=>!v)}><span className="avatar"><UserRound size={19}/></span>
            <span className="account-text"><strong>{actor.role==='citizen'?'Ciudadano':actor.role==='admin'?'Administrador del sistema':labels[actor.role]}</strong></span><ChevronDown size={16}/></button>
            {account&&<div className="account-menu"><div className="account-identity">{actor.name}</div><button type="button" onClick={()=>void logout()} disabled={logging}><LogOut size={16}/> Cerrar sesión</button></div>}</div>:
            <Link className="button secondary" to="/ingresar">Iniciar sesión</Link>}
        </div>
      </header>
      {!online&&<div className="network-banner" role="alert"><WifiOff size={17}/> Sin conexión. Verifica el estado de tus operaciones al reconectar.</div>}
      <main id="main" tabIndex={-1} className="main-content"><Suspense fallback={<div className="skeleton" role="status" aria-label="Cargando pantalla"><span/><span/></div>}>{children}</Suspense></main>
      <footer className="footer"><span>UrbanFlow Technologies</span><span>Entorno de demostración · Hora de Bolivia</span></footer>
    </div>
    {actor?.role==='citizen'&&<nav className="bottom-nav" aria-label="Tareas principales">{items.slice(0,5).map(({to,label,icon:Icon},index)=><NavLink key={to} to={to} aria-label={label}><Icon size={20}/><span>{['Planificar','Mi viaje','Movilidad','Pagos','Perfil'][index]}</span></NavLink>)}</nav>}
  </div>;
}
const loginSchema=z.object({email:z.email('Introduce un correo válido.').max(160),password:z.string().min(8,'La contraseña requiere al menos ocho caracteres.').max(128),
  name:z.string().max(80)});
function Login({registering=false}:{registering?:boolean}) {
  const client=useQueryClient();
  const navigate=useNavigate();
  const action=useAction();
  const [show,setShow]=useState(false);
  const [attempt,setAttempt]=useState(0);
  const schema=loginSchema.refine(data=>!registering||data.name.trim().length>=3,{path:['name'],message:'Introduce tu nombre.'});
  const form=useForm<z.infer<typeof loginSchema>>({resolver:zodResolver(schema),defaultValues:{email:'',password:'',name:''},shouldFocusError:false});
  const {register,handleSubmit,formState:{errors}}=form;
  async function submit(data:z.infer<typeof loginSchema>) {
    if(registering) {
      const created=await action.run('identity/register',data);
      if(!created) return;
    }
    await action.run<Actor>('identity/login',{email:data.email,password:data.password},actor=>{
      client.setQueryData(['session'],actor);navigate(home[actor.role]??'/app/mapa',{replace:true});
    });
    form.setValue('password','');
  }
  return <main className="auth">
    <aside className="auth-art" aria-label="UrbanFlow, red multimodal">
      <Link to="/app/mapa" className="brand-link"><Brand/></Link>
      <div className="auth-art-content"><h2>La ciudad, más conectada.</h2><p>Planifica, viaja y conecta con la movilidad urbana.</p></div>
    </aside>
    <div className="auth-left">
      <div className="auth-body"><h1>{registering?'Crea tu cuenta':'Iniciar sesión'}</h1>
        <p className="lead">{registering?'Accede a viajes, pagos y avisos de movilidad.':'Accede a tu cuenta de UrbanFlow.'}</p>
        <Form onSubmit={handleSubmit(submit,()=>setAttempt(n=>n+1))}>
          <ErrorSummary errors={{name:errors.name?.message,email:errors.email?.message,password:errors.password?.message}} attempt={attempt}/>
          {registering&&<Field id="name" label="Nombre completo" error={errors.name?.message}><input id="name" autoComplete="name" {...register('name')} aria-invalid={Boolean(errors.name)} aria-describedby={errors.name?'name-error':undefined}/></Field>}
          <Field id="email" label="Correo electrónico" error={errors.email?.message}><div className="decor-input auth-input"><Mail size={21}/><input id="email" type="email" autoComplete="username" placeholder="nombre@correo.com" {...register('email')} aria-invalid={Boolean(errors.email)} aria-describedby={errors.email?'email-error':undefined}/></div></Field>
          <Field id="password" label="Contraseña" error={errors.password?.message}><div className="decor-input auth-input password"><LockKeyhole size={21}/><input id="password" placeholder="Ingresa tu contraseña" type={show?'text':'password'} autoComplete={registering?'new-password':'current-password'} {...register('password')} aria-invalid={Boolean(errors.password)} aria-describedby={errors.password?'password-error':undefined}/>
            <button type="button" className="auth-show" onClick={()=>setShow(v=>!v)} aria-label={show?'Ocultar contraseña':'Mostrar contraseña'}>{show?<EyeOff size={18}/>:<Eye size={18}/>}<span>{show?'Ocultar':'Mostrar'}</span></button></div></Field>
          <Feedback action={action}/><button className="button primary full" disabled={action.pending}>{registering?'Crear cuenta':'Iniciar sesión'}</button>
        </Form>
        <p className="auth-link">{registering?'¿Ya tienes cuenta?':'¿No tienes una cuenta?'} <Link to={registering?'/ingresar':'/registro'}>{registering?'Inicia sesión':'Crear cuenta ciudadana'}</Link></p>
        <Link to="/app/mapa" className="text-button auth-explore">Explorar rutas sin iniciar sesión</Link>
      </div><div className="auth-foot">UrbanFlow Technologies</div></div>
  </main>;
}
function Forbidden({actor}:{actor:Actor}) {
  return <><PageHeader title="Acceso restringido" description="Tu perfil no tiene permiso para abrir esta pantalla."/><Panel><Empty title="Vuelve a tu área de trabajo"><Link className="button secondary" to={home[actor.role]}>Volver al inicio</Link></Empty></Panel></>;
}
function App() {
  const session=useFeed<Actor>('session',undefined);
  const actor=session.data;
  const wait=session.isPending;
  const guarded=(roles:string[],content:(user:Actor)=>ReactNode)=>{
    if(wait) return <div className="full-loading">Verificando sesión…</div>;
    if(!actor) return session.isError&&session.error.status!==401?<Shell><PageHeader title="Sesión sin verificar" description={session.error.message}/><button className="button primary" onClick={()=>void session.refetch()}>Reintentar</button></Shell>:<Navigate to="/ingresar" replace/>;
    return <Shell actor={actor}>{roles.includes(actor.role)?content(actor):<Forbidden actor={actor}/>}</Shell>;
  };
  return <Routes>
    <Route path="/" element={<Navigate to={actor?home[actor.role]:'/app/mapa'} replace/>}/>
    <Route path="/ingresar" element={actor?<Navigate to={home[actor.role]} replace/>:<Login key="login"/>}/>
    <Route path="/registro" element={actor?<Navigate to={home[actor.role]} replace/>:<Login registering key="register"/>}/>
    <Route path="/app/mapa" element={actor&&actor.role!=='citizen'?guarded(['citizen'],()=>null):<Shell actor={actor}><Planner actor={actor}/></Shell>}/>
    <Route path="/app/viajes" element={guarded(['citizen'],()=> <TripsScreen/>)}/>
    <Route path="/app/movilidad" element={guarded(['citizen'],()=> <Mobility/>)}/>
    <Route path="/app/movilidad/danos" element={guarded(['citizen'],()=> <DamageScreen/>)}/>
    <Route path="/app/pagos" element={guarded(['citizen'],()=> <WalletScreen/>)}/>
    <Route path="/app/pagos/recargar" element={guarded(['citizen'],()=> <TopupScreen/>)}/>
    <Route path="/app/perfil" element={guarded(['citizen'],user=> <Profile actor={user}/>)}/>
    <Route path="/conductor/servicio" element={guarded(['driver'],()=> <Driver/>)}/>
    <Route path="/trafico/centro" element={guarded(['traffic'],()=> <Traffic/>)}/>
    <Route path="/proveedor/flota" element={guarded(['provider'],user=> <Provider actor={user}/>)}/>
    <Route path="/proveedor/flota/registrar" element={guarded(['provider'],user=> <RegisterVehicleScreen actor={user}/>)}/>
    <Route path="/municipal/indicadores" element={guarded(['authority','analyst'],()=> <Indicators/>)}/>
    <Route path="/municipal/tarifas" element={guarded(['authority','auditor'],user=> <Tariffs actor={user}/>)}/>
    <Route path="/finanzas/conciliacion" element={guarded(['finance'],()=> <Finance format={formatMoney}/>)}/>
    <Route path="/admin/usuarios" element={guarded(['admin'],user=> <AdminUsers actor={user}/>)}/>
    <Route path="/admin/roles" element={guarded(['admin'],()=> <AdminRoles/>)}/>
    <Route path="/admin/organizaciones" element={guarded(['admin'],()=> <AdminOrganizations/>)}/>
    <Route path="/admin/configuracion" element={guarded(['admin'],()=> <AdminSettings/>)}/>
    <Route path="/auditoria/eventos" element={guarded(['auditor'],()=> <Audit/>)}/>
    <Route path="/avisos" element={guarded(['citizen','driver','traffic'],user=> <Notices driver={user.role==='driver'}/>)}/>
    <Route path="*" element={<Shell actor={actor}><PageHeader title="Página no encontrada" description="Revisa el enlace o vuelve a tu inicio."/><Link className="button primary" to={actor?home[actor.role]:'/app/mapa'}><RouteIcon size={18}/> Volver al inicio</Link></Shell>}/>
  </Routes>;
}
createRoot(document.getElementById('root')!).render(<QueryClientProvider client={query}><BrowserRouter><App/><Toaster richColors position="bottom-right"/></BrowserRouter></QueryClientProvider>);
