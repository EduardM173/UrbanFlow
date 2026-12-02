import {useState} from 'react';
import {Link as NavLink,useNavigate} from 'react-router-dom';
import {toast} from 'sonner';
import {
  ArrowLeft,Check,ClipboardList,Coins,CreditCard,FlaskConical,Home,Info,Lock,
  Plus,PlusCircle,RefreshCw,ShieldCheck,Wallet as WalletIcon,
} from 'lucide-react';
import {dateTime,formatMoney,useAction,useFeed} from './api';
import {Badge,Empty,Feedback,Feed,Panel,Row} from './ui';

export type TopupRecord={
  id:string;amount:number;currency:'BOB';method:'lab';
  state:'PENDING'|'CONFIRMED';reference?:string;createdAt:string;updatedAt:string;
};
export type WalletData={
  owner:string;available:number;reserved:number;topups:TopupRecord[];
};

const PRESETS=[2000,5000,10000,20000] as const;

function parseCents(raw:string) {
  const normalized=raw.replace(/\s+/g,'').replace(',','.');
  if(!/^\d*(\.\d{0,2})?$/.test(normalized)) return null;
  const num=Number(normalized);
  if(!Number.isFinite(num)) return 0;
  return Math.round(num*100);
}

function formatInputValue(cents:number) {
  return (cents/100).toFixed(2).replace('.',',');
}

export function RecentTopupsPanel({topups}:{topups?:TopupRecord[]}) {
  const check=useAction();
  const list=topups??[];
  return <Panel title="Recargas" description="Recarga tu billetera de laboratorio mediante el adaptador financiero de pruebas."
    action={<NavLink className="button primary" to="/app/pagos/recargar"><Plus size={16}/> Recargar saldo</NavLink>}>
    <div className="content-pad"><Feedback action={check}/></div>
    {list.length?<div className="rows">{list.map(item=><Row key={item.id}
      title={'+ '+formatMoney(item.amount)}
      detail={<>{dateTime(item.createdAt)} · {item.reference??'Esperando confirmación del adaptador'}</>}>
      <Badge state={item.state}/>
      {item.state==='PENDING'&&<button type="button" className="button secondary" disabled={check.pending}
        onClick={()=>void check.run<TopupRecord>('payments/topup-check',{topupId:item.id},res=>{
          check.setMessage(res.state==='CONFIRMED'?'Recarga confirmada y acreditada.':'La recarga sigue pendiente en el adaptador.');
        })}><RefreshCw size={15}/> Consultar estado</button>}
    </Row>)}</div>:<Empty title="Sin recargas registradas">Usa «Recargar saldo» para añadir fondos de laboratorio a tu billetera.</Empty>}
  </Panel>;
}

export function WalletOverview() {
  const feed=useFeed<WalletData>('payments/wallet',5000);
  const check=useAction();
  return <Feed feed={feed}>{data=><>
    <div className="uf-ext-wallet-stats">
      <Panel title="Saldo disponible">
        <div className="content-pad">
          <strong className="big-number"><WalletIcon/> {formatMoney(data.available)}</strong>
          <div className="uf-ext-wallet-actions">
            <NavLink className="button primary" to="/app/pagos/recargar"><Plus size={17}/> Recargar saldo</NavLink>
          </div>
        </div>
      </Panel>
      <Panel title="Fondos reservados">
        <div className="content-pad">
          <strong className="big-number"><Lock/> {formatMoney(data.reserved??0)}</strong>
          <p className="small">Importes retenidos temporalmente mientras un viaje está activo o en conciliación.</p>
        </div>
      </Panel>
      <Panel title="Canales de validación">
        <div className="content-pad">
          <p>App, QR y NFC usan el mismo viaje y el mismo saldo de tu billetera.</p>
          <div className="uf-ext-wallet-actions">
            <NavLink className="button secondary" to="/app/viajes">Ver recibos e historial</NavLink>
          </div>
        </div>
      </Panel>
    </div>
    <Panel className="wide-panel" title="Recargas recientes" description="Operaciones autorizadas o pendientes con el adaptador financiero de laboratorio.">
      <div className="content-pad"><Feedback action={check}/></div>
      {data.topups?.length?<div className="rows">{data.topups.map(item=><Row key={item.id}
        title={'+ '+formatMoney(item.amount)}
        detail={<>{dateTime(item.createdAt)} · {item.reference??'Esperando confirmación del adaptador'}</>}>
        <Badge state={item.state}/>
        {item.state==='PENDING'&&<button type="button" className="button secondary" disabled={check.pending}
          onClick={()=>void check.run<TopupRecord>('payments/topup-check',{topupId:item.id},res=>{
            check.setMessage(res.state==='CONFIRMED'?'Recarga confirmada y acreditada.':'La recarga sigue pendiente en el adaptador.');
          })}><RefreshCw size={15}/> Consultar estado</button>}
      </Row>)}</div>:<Empty title="Sin recargas registradas">Usa «Recargar saldo» para añadir fondos de laboratorio a tu billetera.</Empty>}
    </Panel>
  </>}</Feed>;
}

export function TopupScreen() {
  const feed=useFeed<WalletData>('payments/wallet',5000);
  const navigate=useNavigate();
  const action=useAction();
  const check=useAction();
  const [rawAmount,setRawAmount]=useState('50,00');
  const [amountError,setAmountError]=useState('');
  const [lastTopup,setLastTopup]=useState<TopupRecord|null>(null);

  const parsed=parseCents(rawAmount);
  const cents=parsed!==null?parsed:0;
  const available=feed.data?.available??0;
  const reserved=feed.data?.reserved??0;
  const projected=available+cents;
  const validAmount=cents>=100&&cents<=100000;

  function choosePreset(value:number) {
    setRawAmount(formatInputValue(value));
    setAmountError('');
  }

  function stepAmount(deltaCents:number) {
    const next=Math.min(100000,Math.max(100,cents+deltaCents));
    setRawAmount(formatInputValue(next));
    setAmountError('');
  }

  function handleChange(value:string) {
    if(value===''||/^\d*([.,]\d{0,2})?$/.test(value)) {
      setRawAmount(value);
      setAmountError('');
    }
  }

  async function submit(e:React.FormEvent) {
    e.preventDefault();
    if(cents<100) {
      setAmountError('Introduce un monto mínimo de Bs 1,00.');
      return;
    }
    if(cents>100000) {
      setAmountError('El monto máximo por operación de laboratorio es Bs 1.000,00.');
      return;
    }
    setAmountError('');
    await action.run<TopupRecord>('payments/topup',{amount:cents,method:'lab'},res=>{
      setLastTopup(res);
      if(res.state==='CONFIRMED') {
        const msg='Recarga de '+formatMoney(res.amount)+' confirmada ('+(res.reference??res.id)+').';
        action.setMessage(msg);
        toast.success(msg);
      } else {
        const msg='La recarga quedó pendiente. Consulta su estado antes de reintentar.';
        action.setMessage(msg);
        toast.info(msg);
      }
    });
  }

  const pendingTopups=(feed.data?.topups??[]).filter(t=>t.state==='PENDING');

  return <div className="uf-ext-page">
    <nav className="uf-ext-crumb" aria-label="Ruta de navegación">
      <NavLink to="/app/mapa"><Home size={15}/></NavLink>
      <span>/</span>
      <NavLink to="/app/pagos">Pagos</NavLink>
      <span>/</span>
      <span className="current">Recargar saldo</span>
    </nav>

    <header className="uf-ext-header">
      <div className="uf-ext-title-wrap">
        <span className="uf-ext-icon-box"><WalletIcon size={25}/></span>
        <div>
          <h1>Recargar saldo</h1>
          <p>Añade saldo a tu billetera para realizar pagos de transporte en la plataforma.</p>
        </div>
      </div>
    </header>

    <div className="uf-ext-banner" role="note">
      <Info size={18}/>
      <span><strong>Entorno de laboratorio · No se procesa dinero real.</strong> La recarga simula una autorización verificada mediante el adaptador financiero de pruebas.</span>
    </div>

    <form className="uf-ext-grid" onSubmit={submit} noValidate>
      <div className="uf-ext-col">
        <section className="uf-ext-card">
          <div className="uf-ext-card-head">
            <span className="uf-ext-card-icon amber"><Coins size={20}/></span>
            <div>
              <h2>Importe de recarga</h2>
              <p>Selecciona un importe o introduce otro.</p>
            </div>
          </div>

          <div className="field">
            <label htmlFor="topup-amount">Monto a recargar</label>
            <div className="uf-ext-money-box">
              <span className="uf-ext-money-prefix">Bs</span>
              <input
                id="topup-amount"
                className="uf-ext-money-input"
                inputMode="decimal"
                value={rawAmount}
                onChange={e=>handleChange(e.target.value)}
                onBlur={()=>{if(cents>0) setRawAmount(formatInputValue(cents));}}
                aria-invalid={Boolean(amountError)}
                aria-describedby={amountError?'topup-amount-error':undefined}
              />
              <div style={{display:'grid',borderLeft:'1px solid #cbd5e1'}}>
                <button type="button" aria-label="Aumentar monto" style={{border:0,background:'#f8fafc',padding:'0 10px',fontSize:11,color:'#334155'}} onClick={()=>stepAmount(1000)}>▲</button>
                <button type="button" aria-label="Disminuir monto" style={{border:0,borderTop:'1px solid #e2e8f0',background:'#f8fafc',padding:'0 10px',fontSize:11,color:'#334155'}} onClick={()=>stepAmount(-1000)}>▼</button>
              </div>
            </div>
            {amountError&&<span id="topup-amount-error" className="field-error">{amountError}</span>}
          </div>

          <div className="uf-ext-chips" role="group" aria-label="Importes rápidos">
            {PRESETS.map(preset=>{
              const active=cents===preset;
              return <button type="button" key={preset} className={'uf-ext-chip '+(active?'selected':'')}
                aria-pressed={active} onClick={()=>choosePreset(preset)}>
                {active&&<Check size={15}/>}
                <span>{formatMoney(preset)}</span>
              </button>;
            })}
          </div>
        </section>

        <section className="uf-ext-card">
          <div className="uf-ext-card-head">
            <span className="uf-ext-card-icon blue"><CreditCard size={20}/></span>
            <div>
              <h2>Medio de recarga</h2>
              <p>Selecciona el método para autorizar la recarga.</p>
            </div>
          </div>

          <label className="uf-ext-method-card">
            <input type="radio" name="method" value="lab" checked readOnly/>
            <span className="uf-ext-method-icon"><FlaskConical size={20}/></span>
            <span className="uf-ext-method-text">
              <strong>Pago de laboratorio</strong>
              <small>Autorización mediante el adaptador financiero de pruebas.</small>
            </span>
          </label>
        </section>
      </div>

      <aside className="uf-ext-col">
        <section className="uf-ext-card">
          <div className="uf-ext-card-head">
            <span className="uf-ext-card-icon blue"><ClipboardList size={20}/></span>
            <div>
              <h2>Resumen de recarga</h2>
              <p>Revisa los detalles antes de confirmar la operación.</p>
            </div>
          </div>

          <Feed feed={feed}>{()=><>
            <div className="uf-ext-kv-list">
              <div className="uf-ext-kv">
                <span className="uf-ext-kv-label"><WalletIcon size={16}/> Saldo disponible actual</span>
                <span className="uf-ext-kv-val">{formatMoney(available)}</span>
              </div>
              <div className="uf-ext-kv">
                <span className="uf-ext-kv-label" title="Fondos reservados por viajes activos o liquidaciones en curso">
                  <Lock size={16}/> Fondos reservados <Info size={14}/>
                </span>
                <span className="uf-ext-kv-val">{formatMoney(reserved)}</span>
              </div>
              <div className="uf-ext-kv">
                <span className="uf-ext-kv-label"><PlusCircle size={16}/> Importe de recarga</span>
                <span className="uf-ext-kv-val positive">+ {formatMoney(cents)}</span>
              </div>
            </div>

            <div className="uf-ext-highlight blue">
              <span className="uf-ext-highlight-left">
                <Coins size={20}/>
                <span>Saldo disponible tras confirmación<small>(proyectado)</small></span>
              </span>
              <strong>{formatMoney(projected)}</strong>
            </div>

            <div className="uf-ext-highlight amber">
              <span className="uf-ext-highlight-left">
                <CreditCard size={19}/>
                <span>Total a autorizar</span>
              </span>
              <strong>{formatMoney(cents)}</strong>
            </div>

            <button type="submit" className="uf-ext-btn-primary" disabled={action.pending||!validAmount}>
              <ShieldCheck size={18}/>
              <span>{action.pending?'Autorizando recarga…':'Confirmar recarga de '+formatMoney(cents)}</span>
            </button>

            <button type="button" className="uf-ext-btn-secondary" onClick={()=>navigate('/app/pagos')}>
              <ArrowLeft size={16}/>
              <span>Volver a mi billetera</span>
            </button>

            <Feedback action={action}/>

            {lastTopup&&lastTopup.state==='CONFIRMED'&&<div className="callout success" role="status">
              <Check size={17}/>
              <div>
                <strong>Operación acreditada</strong>
                <p className="small">Referencia {lastTopup.reference} · Nuevo saldo {formatMoney(available)}.</p>
              </div>
            </div>}

            {pendingTopups.length>0&&<div className="uf-ext-verify-box">
              <strong><RefreshCw size={16}/> Tienes {pendingTopups.length} recarga(s) pendiente(s)</strong>
              <p>Consulta el estado confirmado por el adaptador antes de enviar una nueva solicitud.</p>
              {pendingTopups.map(p=><div key={p.id} className="actions">
                <span className="small">{formatMoney(p.amount)} · {dateTime(p.createdAt)}</span>
                <button type="button" className="button secondary" disabled={check.pending}
                  onClick={()=>void check.run<TopupRecord>('payments/topup-check',{topupId:p.id},res=>{
                    check.setMessage(res.state==='CONFIRMED'?'Recarga confirmada y saldo actualizado.':'Aún sin confirmación del adaptador.');
                  })}>Consultar estado</button>
              </div>)}
              <Feedback action={check}/>
            </div>}

            <div className="uf-ext-foot-note">
              <Info size={16}/>
              <span>El saldo se actualizará cuando se confirme la operación. Si queda pendiente, consulta su estado antes de reintentar.</span>
            </div>
          </>}</Feed>
        </section>
      </aside>
    </form>
  </div>;
}
