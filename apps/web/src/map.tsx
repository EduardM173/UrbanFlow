import {useEffect,useState} from 'react';
import {CircleMarker,MapContainer,Polyline,TileLayer,Tooltip,useMap} from 'react-leaflet';
import type {LatLngTuple} from 'leaflet';
import {Crosshair,MapPin,Radio} from 'lucide-react';
import {modeNames,localTime} from './api';
import 'leaflet/dist/leaflet.css';

export type Point={id:string;lat:number;lon:number;name:string};
export type Link={id:string;from:string;to:string;mode:string;minutes:number;co2:number;price:number;corridor:string};
export type Vehicle={vehicleId:string;serviceId:string;lat:number;lon:number;mode:string;fresh:boolean;observedAt:string;delaySec?:number;occupancy?:number;nextStopId?:string;estimatedAt?:string};
const center:LatLngTuple=[-16.497,-68.135];
const colors:Record<string,string>={bus:'#2563eb',metro:'#7c3aed',scooter:'#ea580c',bicycle:'#16803d',walk:'#64748b',carpool:'#0891b2'};
const dashes:Record<string,string>={walk:'4 6',scooter:'8 5',bicycle:'2 6'};
function Reset({revision,points}:{revision:number;points:LatLngTuple[]}) {
  const map=useMap();
  useEffect(()=>{
    map.invalidateSize();
    if(points.length>1) map.fitBounds(points,{padding:[36,36],maxZoom:15});
    else if(points[0]) map.setView(points[0],15);
    else map.setView(center,14);
  },[map,revision,points.map(p=>p.join()).join()]);
  return null;
}
export function Mode({mode}:{mode:string}) {
  return <span className="mode"><i style={{backgroundColor:colors[mode]}}/>{modeNames[mode]??mode}</span>;
}
export function MapPanel({points=[],links=[],active=[],vehicles=[],focused,choose,title='Red de movilidad'}:{
  points?:Point[];links?:Link[];active?:Link[];vehicles?:Vehicle[];focused?:string;choose?:(point:Point)=>void;title?:string;
}) {
  const [revision,setRevision]=useState(0);
  const [failed,setFailed]=useState(false);
  const [selected,setSelected]=useState<Vehicle|null>(null);
  const dict=new Map(points.map(point=>[point.id,point]));
  const coord=(id:string):LatLngTuple|undefined=>{const point=dict.get(id);return point&&[point.lat,point.lon];};
  const segments=(values:Link[],selectedRoute:boolean)=>values.map(l=>{
    const from=coord(l.from),to=coord(l.to);
    if(!from||!to) return null;
    return <Polyline key={l.id} positions={[from,to]} color={colors[l.mode]??'#2563eb'} weight={selectedRoute?6:3}
      opacity={selectedRoute?1:active.length?0.22:0.65} dashArray={dashes[l.mode]}><Tooltip>{modeNames[l.mode]} · {dict.get(l.from)?.name} – {dict.get(l.to)?.name}</Tooltip></Polyline>;
  });
  const fit=active.length?active.flatMap(l=>[coord(l.from),coord(l.to)]).filter((p):p is LatLngTuple=>Boolean(p)):points.map(p=>[p.lat,p.lon] as LatLngTuple);
  const selectedLive=vehicles.find(v=>v.vehicleId===selected?.vehicleId);
  return <section className="map-panel" aria-label={title}>
    <div className="map-caption"><span className="icon-tile"><MapPin size={18}/></span><div><strong>{title}</strong><small>Red sintética de laboratorio</small></div><button type="button" className="icon-button map-reset" onClick={()=>setRevision(n=>n+1)} aria-label="Restablecer vista"><Crosshair size={18}/></button></div>
    <MapContainer className="leaflet-map" center={center} zoom={14} scrollWheelZoom={false}>
      {!failed&&<TileLayer url="https://tile.openstreetmap.org/{z}/{x}/{y}.png" attribution="&copy; OpenStreetMap contributors" eventHandlers={{tileerror:()=>setFailed(true)}}/>}
      {segments(links,false)}{segments(active,true)}
      {points.map(point=><CircleMarker key={point.id} center={[point.lat,point.lon]} radius={focused===point.id?9:6}
        pathOptions={{color:focused===point.id?'#f59e0b':'#172554',fillColor:'#fff',fillOpacity:1,weight:3}}
        eventHandlers={{click:()=>choose?.(point)}}><Tooltip>{point.name}</Tooltip></CircleMarker>)}
      {vehicles.map(vehicle=><CircleMarker key={vehicle.vehicleId} center={[vehicle.lat,vehicle.lon]} radius={8}
        pathOptions={{color:'#fff',fillColor:vehicle.fresh?(colors[vehicle.mode]??'#2563eb'):'#64748b',fillOpacity:1,weight:2}}
        eventHandlers={{click:()=>setSelected(vehicle)}}><Tooltip>{vehicle.vehicleId} · {vehicle.fresh?'Actualizado':'Desactualizado'}</Tooltip></CircleMarker>)}
      <Reset revision={revision} points={fit}/>
    </MapContainer>
    {failed&&<p className="map-note">Base cartográfica sin conexión. Las paradas y rutas del laboratorio siguen disponibles.</p>}
    {selectedLive&&<p className="map-note"><Radio size={14}/> {selectedLive.vehicleId} · GPS {localTime(selectedLive.observedAt)} · {selectedLive.fresh?'Actualizado':'Desactualizado'}
      {selectedLive.fresh&&selectedLive.estimatedAt&&selectedLive.nextStopId&&<> · Próxima parada {dict.get(selectedLive.nextStopId)?.name} · ETA estimada {localTime(selectedLive.estimatedAt)}</>}</p>}
    <div className="map-legend">{['bus','metro','scooter','bicycle','walk'].map(mode=><Mode key={mode} mode={mode}/>)}</div>
    <details className="map-list"><summary>Paradas y vehículos en lista</summary><ul>
      {points.map(p=><li key={p.id}>{choose?<button className="text-button" onClick={()=>choose(p)}>{p.name}</button>:p.name}</li>)}
      {vehicles.map(v=><li key={v.vehicleId}>{v.vehicleId} · {modeNames[v.mode]} · {localTime(v.observedAt)} {v.fresh?'':'(desactualizado)'}</li>)}
    </ul></details>
  </section>;
}
