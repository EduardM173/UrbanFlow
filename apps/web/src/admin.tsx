import {useMemo,useState,type ReactNode} from 'react';
import {useForm} from 'react-hook-form';
import {zodResolver} from '@hookform/resolvers/zod';
import {z} from 'zod';
import {Building2,Check,ChevronLeft,ChevronRight,Info,Layers,Plus,Search,Settings,ShieldCheck,UserRound,UserX,Users,Wifi,X} from 'lucide-react';
import {useAction,useFeed,type Actor} from './api';
import {Badge,Confirm,Feed,Feedback,Field,Form} from './ui';

type User=Actor&{email:string;enabled:boolean};

const roleNames:Record<string,string>={citizen:'Ciudadano',driver:'Conductor',traffic:'Operador de tráfico',provider:'Proveedor',authority:'Autoridad municipal',
  analyst:'Analista municipal',finance:'Finanzas',auditor:'Auditor regulatorio',admin:'Administrador'};
const orgNames:Record<string,string>={platform:'UrbanFlow Technologies',transit:'Operador de transporte',city:'Municipalidad',regulator:'Unidad de regulación',
  'bank-lab':'Entidad financiera','bici-sierra':'Bici Sierra','velo-ciudad':'Velo Ciudad',public:'Ciudadanía'};
const roleAccess:Record<string,string[]>={
  citizen:['Planificar viajes','Gestionar pagos','Movilidad compartida','Ver avisos'],
  driver:['Ver mi servicio','Gestionar eventos','Ver avisos'],
  traffic:['Ver eventos','Centro de control','Ver avisos'],
  provider:['Gestionar flota','Registrar incidencias','Mantenimiento'],
  authority:['Consultar indicadores','Consultar tarifas'],
  analyst:['Consultar indicadores'],
  finance:['Consultar conciliación','Conciliar pagos'],
  auditor:['Registro regulatorio','Consultar tarifas'],
  admin:['Provisionar cuentas','Habilitar accesos','Salud de servicios'],
};
const permissionNames:Record<string,string>={'tariff.publish':'Publicar tarifas'};
const roleName=(role:string)=>roleNames[role]??role;
const orgName=(org:string)=>orgNames[org]??org;
const keyPermissions=(user:{role:string;permissions:string[]})=>[...(roleAccess[user.role]??[]),...user.permissions.map(p=>permissionNames[p]??p)];
const initials=(name:string)=>name.split(/\s+/).filter(Boolean).slice(0,2).map(part=>part[0]?.toUpperCase()).join('');

function AdminHead({icon,title,description,children}:{icon:ReactNode;title:string;description:string;children?:ReactNode}) {
  return <header className="admin-head"><span className="admin-head-icon">{icon}</span><div><h1>{title}</h1><p>{description}</p></div>
    {children&&<div className="admin-head-actions">{children}</div>}</header>;
}
function Kpi({icon,tone,value,label,detail}:{icon:ReactNode;tone:'blue'|'green'|'amber';value:number;label:string;detail?:string}) {
  return <div className="kpi"><span className={'kpi-icon '+tone}>{icon}</span><div><strong>{value}</strong><span>{label}</span>{detail&&<small>{detail}</small>}</div></div>;
}
function pageList(current:number,total:number):(number|'…')[] {
  if(total<=6) return Array.from({length:total},(_,i)=>i+1);
  const nums=[...new Set([1,total,current-1,current,current+1])].filter(n=>n>=1&&n<=total).sort((a,b)=>a-b);
  const out:(number|'…')[]=[];
  nums.forEach((n,i)=>{if(i&&n-nums[i-1]>1) out.push('…');out.push(n);});
  return out;
}
function AccountsPage({children}:{children:(users:User[])=>ReactNode}) {
  const accounts=useFeed<User[]>('identity/accounts',8000);
  return <Feed feed={accounts}>{users=>children(users)}</Feed>;
}
function Stats({users}:{users:User[]}) {
  const enabled=users.filter(u=>u.enabled).length;
  return <div className="kpi-grid">
    <Kpi icon={<Users size={26}/>} tone="blue" value={enabled} label="Usuarios activos" detail={`de ${users.length} cuentas`}/>
    <Kpi icon={<Layers size={26}/>} tone="blue" value={new Set(users.map(u=>u.role)).size} label="Roles configurados"/>
    <Kpi icon={<Building2 size={26}/>} tone="green" value={new Set(users.map(u=>u.org)).size} label="Organizaciones"/>
    <Kpi icon={<UserX size={26}/>} tone="amber" value={users.length-enabled} label="Accesos deshabilitados"/>
  </div>;
}

const provisioning=z.object({name:z.string().trim().min(3,'Introduce el nombre completo.'),email:z.email('Introduce un correo válido.'),password:z.string().min(8,'Al menos ocho caracteres.').max(128),
  role:z.string().min(1),org:z.string().regex(/^[a-z0-9-]{2,50}$/,'Usa minúsculas, números o guiones (2 a 50 caracteres).')});
function ProvisionForm({onClose}:{onClose:()=>void}) {
  const action=useAction();
  const {register,handleSubmit,formState:{errors},reset}=useForm<z.infer<typeof provisioning>>({resolver:zodResolver(provisioning),defaultValues:{role:'driver',org:'transit'}});
  return <section className="admin-card detail-card" aria-label="Provisionar cuenta">
    <header className="detail-head"><span className="detail-avatar"><Plus size={22}/></span><div><h2>Provisionar cuenta</h2><p>Crea un perfil interno con acceso inicial.</p></div>
      <button type="button" className="icon-button" onClick={onClose} aria-label="Cerrar formulario"><X size={18}/></button></header>
    <div className="detail-body"><Form onSubmit={handleSubmit(data=>void action.run('identity/accounts',data,()=>{reset();action.setMessage('Cuenta provisionada.');}))}>
      <Field id="account-name" label="Nombre" error={errors.name?.message}><input id="account-name" {...register('name')}/></Field>
      <Field id="account-email" label="Correo" error={errors.email?.message}><input id="account-email" type="email" {...register('email')}/></Field>
      <Field id="account-pass" label="Contraseña inicial" help="Al menos ocho caracteres." error={errors.password?.message}><input type="password" id="account-pass" autoComplete="new-password" {...register('password')}/></Field>
      <Field id="account-role" label="Rol"><select id="account-role" {...register('role')}>
        <option value="driver">Conductor</option><option value="traffic">Operador de tráfico</option><option value="provider">Proveedor</option><option value="authority">Autoridad</option>
        <option value="analyst">Analista</option><option value="finance">Finanzas</option><option value="auditor">Auditor</option><option value="admin">Administrador</option></select></Field>
      <Field id="account-org" label="Organización" help="Usa el código corto de la organización." error={errors.org?.message}><input id="account-org" {...register('org')}/></Field>
      <button className="button primary" disabled={action.pending}><ShieldCheck size={17}/> Provisionar</button>
    </Form><Feedback action={action}/></div>
  </section>;
}

const PAGE=8;
function UsersView({users,actor}:{users:User[];actor:Actor}) {
  const action=useAction();
  const [search,setSearch]=useState('');
  const [role,setRole]=useState('');
  const [state,setState]=useState('');
  const [page,setPage]=useState(1);
  const [selectedId,setSelectedId]=useState('');
  const [creating,setCreating]=useState(false);
  const filtered=useMemo(()=>{
    const q=search.trim().toLowerCase();
    return users.filter(u=>(!q||u.name.toLowerCase().includes(q)||u.email.toLowerCase().includes(q))&&(!role||u.role===role)&&(!state||(state==='enabled')===u.enabled));
  },[users,search,role,state]);
  const pages=Math.max(1,Math.ceil(filtered.length/PAGE));
  const current=Math.min(page,pages);
  const visible=filtered.slice((current-1)*PAGE,current*PAGE);
  const selected=filtered.find(u=>u.id===selectedId)??filtered[0];
  const from=filtered.length?(current-1)*PAGE+1:0;
  const roleOptions=[...new Set(users.map(u=>u.role))];
  return <>
    <AdminHead icon={<Settings size={28}/>} title="Administración del sistema" description="Gestiona usuarios, accesos y configuración general.">
      <button type="button" className="button primary" onClick={()=>setCreating(v=>!v)} aria-expanded={creating}><Plus size={17}/> Nuevo usuario</button>
    </AdminHead>
    <Stats users={users}/>
    <div className="admin-grid">
      <section className="admin-card" aria-label="Usuarios">
        <div className="admin-toolbar">
          <label className="admin-search"><Search size={18}/><input type="search" value={search} placeholder="Buscar usuario por nombre o correo" aria-label="Buscar usuario por nombre o correo" onChange={e=>{setSearch(e.target.value);setPage(1);}}/></label>
          <label className="inline-filter"><span>Rol:</span><select value={role} onChange={e=>{setRole(e.target.value);setPage(1);}}><option value="">Todos</option>
            {roleOptions.map(r=><option key={r} value={r}>{roleName(r)}</option>)}</select></label>
          <label className="inline-filter"><span>Estado:</span><select value={state} onChange={e=>{setState(e.target.value);setPage(1);}}><option value="">Todos</option>
            <option value="enabled">Habilitada</option><option value="disabled">Deshabilitada</option></select></label>
        </div>
        <div className="table-scroll user-table" tabIndex={0} aria-label="Cuentas de usuario">
          <table><caption className="sr-only">Cuentas de usuario</caption>
            <thead><tr><th scope="col">Nombre</th><th scope="col">Correo</th><th scope="col">Rol</th><th scope="col">Organización</th><th scope="col">Estado</th></tr></thead>
            <tbody>{visible.map(user=><tr key={user.id} className={user.id===selected?.id?'selected':''} onClick={()=>{setSelectedId(user.id);setCreating(false);}}>
              <td><button type="button" className="user-pick" aria-pressed={user.id===selected?.id} onClick={()=>{setSelectedId(user.id);setCreating(false);}}><UserRound size={17}/><strong>{user.name}</strong></button></td>
              <td className="breakable">{user.email}</td><td>{roleName(user.role)}</td><td>{orgName(user.org)}</td><td><Badge state={user.enabled?'enabled':'disabled'}/></td></tr>)}
              {!visible.length&&<tr><td colSpan={5} className="table-empty">No hay usuarios que coincidan con los filtros.</td></tr>}</tbody></table>
        </div>
        <footer className="pager"><span>Mostrando {from} – {from?from+visible.length-1:0} de {filtered.length} usuarios</span>
          {pages>1&&<nav aria-label="Paginación"><button type="button" aria-label="Página anterior" disabled={current===1} onClick={()=>setPage(current-1)}><ChevronLeft size={17}/></button>
            {pageList(current,pages).map((n,i)=>n==='…'?<span key={'gap'+i} className="pager-gap">…</span>:<button type="button" key={n} aria-current={n===current?'page':undefined} className={n===current?'active':''} onClick={()=>setPage(n)}>{n}</button>)}
            <button type="button" aria-label="Página siguiente" disabled={current===pages} onClick={()=>setPage(current+1)}><ChevronRight size={17}/></button></nav>}</footer>
      </section>
      <div className="admin-side">
        {creating?<ProvisionForm onClose={()=>setCreating(false)}/>:selected?<section className="admin-card detail-card" aria-label="Detalle de usuario">
          <header className="detail-head"><span className="detail-avatar">{initials(selected.name)||<UserRound size={22}/>}</span>
            <div><h2>{selected.name}</h2><p>{roleName(selected.role)}</p></div><Badge state={selected.enabled?'enabled':'disabled'}/></header>
          <dl className="detail-list">
            <div><dt>Datos básicos</dt><dd><span><small>Nombre:</small> {selected.name}</span><span><small>Correo:</small> <span className="breakable">{selected.email}</span></span></dd></div>
            <div><dt>Rol asignado</dt><dd>{roleName(selected.role)}</dd></div>
            <div><dt>Organización</dt><dd>{orgName(selected.org)} <small>({selected.org})</small></dd></div>
            <div><dt>Estado de acceso</dt><dd><Badge state={selected.enabled?'enabled':'disabled'}/></dd></div>
            <div><dt>Permisos clave</dt><dd className="chips">{keyPermissions(selected).map(p=><span key={p} className="perm-chip"><Check size={13}/>{p}</span>)}</dd></div>
          </dl>
          <div className="detail-actions">
            {selected.id!==actor.id?<Confirm secondary label={selected.enabled?'Deshabilitar':'Habilitar'} title="Cambiar acceso de la cuenta"
              onConfirm={()=>void action.run('identity/account-state',{email:selected.email,enabled:!selected.enabled})}><p>{selected.name} · {selected.email}</p></Confirm>
              :<small className="quiet-text">Tu propia cuenta se administra por otro operador.</small>}
          </div>
          <Feedback action={action}/>
        </section>:<section className="admin-card detail-card"><div className="detail-body"><p className="quiet-text">Selecciona un usuario para ver su detalle.</p></div></section>}
        <aside className="gov-note" role="note"><Info size={19}/><p><strong>Seguridad y gobernanza:</strong> los cambios de acceso generan eventos de cuenta y el principio de mínimo privilegio rige la asignación de roles. Tu propia cuenta no puede deshabilitarse desde esta pantalla.</p></aside>
      </div>
    </div>
  </>;
}
export function AdminUsers({actor}:{actor:Actor}) {
  return <div className="admin-page"><AccountsPage>{users=><UsersView users={users} actor={actor}/>}</AccountsPage></div>;
}

export function AdminRoles() {
  return <div className="admin-page"><AccountsPage>{users=><>
    <AdminHead icon={<ShieldCheck size={28}/>} title="Roles y permisos" description="Consulta qué puede hacer cada rol y cuántas cuentas lo usan."/>
    <Stats users={users}/>
    <div className="role-grid">{Object.keys(roleAccess).map(role=>{
      const members=users.filter(u=>u.role===role);
      const extra=[...new Set(members.flatMap(u=>u.permissions))].map(p=>permissionNames[p]??p);
      return <section className="admin-card role-card" key={role}><header><span className="kpi-icon blue"><ShieldCheck size={20}/></span><div><h2>{roleName(role)}</h2>
        <p>{members.length} {members.length===1?'cuenta':'cuentas'} · {members.filter(u=>u.enabled).length} {members.filter(u=>u.enabled).length===1?'habilitada':'habilitadas'}</p></div></header>
        <div className="chips">{[...roleAccess[role],...extra].map(p=><span key={p} className="perm-chip"><Check size={13}/>{p}</span>)}</div></section>;})}</div>
  </>}</AccountsPage></div>;
}

export function AdminOrganizations() {
  return <div className="admin-page"><AccountsPage>{users=>{
    const codes=[...new Set(users.map(u=>u.org))];
    return <>
      <AdminHead icon={<Building2 size={28}/>} title="Organizaciones" description="Entidades con cuentas internas y los roles que operan en cada una."/>
      <Stats users={users}/>
      <section className="admin-card"><div className="table-scroll user-table" tabIndex={0} aria-label="Organizaciones">
        <table><caption className="sr-only">Organizaciones</caption><thead><tr><th scope="col">Organización</th><th scope="col">Código</th><th scope="col">Cuentas</th><th scope="col">Roles</th></tr></thead>
          <tbody>{codes.map(code=>{const members=users.filter(u=>u.org===code);return <tr key={code}><td><strong>{orgName(code)}</strong></td><td><code>{code}</code></td>
            <td>{members.filter(u=>u.enabled).length} de {members.length} habilitadas</td><td>{[...new Set(members.map(u=>roleName(u.role)))].join(', ')}</td></tr>;})}</tbody></table></div></section>
    </>;}}</AccountsPage></div>;
}

export function AdminSettings() {
  const feeds=useFeed<{name:string;ready:boolean}[]>('health',8000);
  return <div className="admin-page">
    <AdminHead icon={<Settings size={28}/>} title="Configuración" description="Estado de las integraciones y servicios del laboratorio."/>
    <section className="admin-card"><header className="admin-card-head"><h2>Integraciones y servicios</h2></header>
      <Feed feed={feeds}>{states=><div className="service-grid">{states.map(state=><div className="service" key={state.name}><span className="kpi-icon blue"><Wifi size={18}/></span><strong>{state.name}</strong><Badge state={state.ready?'READY':'DEGRADED'}/></div>)}</div>}</Feed></section>
    <aside className="gov-note" role="note"><Info size={19}/><p><strong>Entorno de demostración:</strong> los datos y servicios corresponden al laboratorio. La hora mostrada es la de Bolivia.</p></aside>
  </div>;
}
