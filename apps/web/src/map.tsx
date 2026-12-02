import {useEffect,useState} from 'react';
import {Marker,Popup,CircleMarker,MapContainer,Polyline,Tooltip,ZoomControl,useMap} from 'react-leaflet';
import {divIcon,type LatLngTuple} from 'leaflet';
import {Crosshair,MapPin,Radio} from 'lucide-react';
import {modeNames,localTime} from './api';
import 'leaflet/dist/leaflet.css';

export type Point={id:string;lat:number;lon:number;name:string};
export type Link={id:string;from:string;to:string;mode:string;minutes:number;co2:number;price:number;corridor:string;serviceId?:string|null};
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
export function MapPanel({points=[],links=[],active=[],vehicles=[],focused,choose,title='Red de movilidad',endpoints,illustrated=false,sharedUnits,chooseUnit}:{
  points?:Point[];links?:Link[];active?:Link[];vehicles?:Vehicle[];focused?:string;choose?:(point:Point)=>void;title?:string;
  endpoints?:[string,string];illustrated?:boolean;sharedUnits?:{id:string;name:string;mode:string;station:string}[];chooseUnit?:(id:string)=>void;
}) {
  const [revision,setRevision]=useState(0);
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
  return <section className={'map-panel'+(illustrated?' illustrated-map':'')} aria-label={title}>
    <div className="map-caption"><span className="icon-tile"><MapPin size={18}/></span><div><strong>{illustrated&&title==='Red de movilidad'?'Red de demostración':title}</strong><small>Mapa esquemático de la red de laboratorio</small></div><button type="button" className="icon-button map-reset" onClick={()=>setRevision(n=>n+1)} aria-label="Restablecer vista"><Crosshair size={18}/></button></div>
    <MapContainer className="leaflet-map" center={center} zoom={14} scrollWheelZoom={false} zoomControl={!illustrated}>
      {illustrated&&<ZoomControl position="bottomright"/>}
      {segments(links,false)}{segments(active,true)}
      {points.map(point=>{
        const terminal=endpoints?.indexOf(point.id)??-1;
        const highlighted=terminal>=0||focused===point.id;
        return <CircleMarker key={point.id} center={[point.lat,point.lon]} radius={highlighted?8:5}
          pathOptions={{color:terminal===1?'#b45309':terminal===0?'#2563eb':'#172554',fillColor:terminal===1?'#f59e0b':'#fff',fillOpacity:1,weight:3}}
          eventHandlers={{click:()=>choose?.(point)}}><Tooltip permanent={terminal>=0} direction={terminal===1?'left':terminal===0?'right':'auto'} className={terminal>=0?'map-endpoint':undefined}>{point.name}</Tooltip></CircleMarker>;
      })}
      {sharedUnits&&points.filter(p=>sharedUnits.some(v=>v.station===p.id)).map(p=>{const units=sharedUnits.filter(v=>v.station===p.id);return <Marker key={p.id} position={[p.lat,p.lon]} icon={divIcon({className:'shared-station-marker',html:'<span>'+ (units[0].mode==='bicycle'?'B':'S')+'</span><b>'+units.length+'</b>',iconSize:[42,48],iconAnchor:[21,44]})}><Tooltip>{p.name} · {units.length} disponibles</Tooltip><Popup><strong>{p.name}</strong>{units.map(v=><button className="shared-map-choice" key={v.id} onClick={()=>chooseUnit?.(v.id)}>{v.id} · {v.mode==='bicycle'?'Bicicleta':'Scooter'}</button>)}</Popup></Marker>;})}
      {vehicles.map(vehicle=><CircleMarker key={vehicle.vehicleId} center={[vehicle.lat,vehicle.lon]} radius={8}
        pathOptions={{color:'#fff',fillColor:vehicle.fresh?(colors[vehicle.mode]??'#2563eb'):'#64748b',fillOpacity:1,weight:2}}
        eventHandlers={{click:()=>setSelected(vehicle)}}><Tooltip>{vehicle.vehicleId} · {vehicle.fresh?'Actualizado':'Desactualizado'}</Tooltip></CircleMarker>)}
      <Reset revision={revision} points={fit}/>
    </MapContainer>
    {selectedLive&&<p className="map-note"><Radio size={14}/> {selectedLive.vehicleId} · GPS {localTime(selectedLive.observedAt)} · {selectedLive.fresh?'Actualizado':'Desactualizado'}
      {selectedLive.fresh&&selectedLive.estimatedAt&&selectedLive.nextStopId&&<> · Próxima parada {dict.get(selectedLive.nextStopId)?.name} · ETA estimada {localTime(selectedLive.estimatedAt)}</>}</p>}
    <div className="map-legend">{(sharedUnits?['bicycle','scooter']:['bus','metro','scooter','bicycle','walk']).map(mode=><Mode key={mode} mode={mode}/>)}</div>
    <details className="map-list"><summary>Paradas y vehículos en lista</summary><ul>
      {points.map(p=><li key={p.id}>{choose?<button className="text-button" onClick={()=>choose(p)}>{p.name}</button>:p.name}</li>)}
      {vehicles.map(v=><li key={v.vehicleId}>{v.vehicleId} · {modeNames[v.mode]} · {localTime(v.observedAt)} {v.fresh?'':'(desactualizado)'}</li>)}
    </ul></details>
  </section>;
}

const mobilityColors:Record<string,string>={bicycle:'#16803d',scooter:'#ea580c'};
export type MobilityUnit={id:string;name:string;mode:string;battery:number;state:string;organization:string;station:string;stationName:string;lat?:number;lon?:number};
export function MobilityMap({points=[],units=[],selectedId,onSelect,title='Unidades disponibles'}:{
  points?:Point[];units?:MobilityUnit[];selectedId?:string;onSelect?:(unit:MobilityUnit)=>void;title?:string;
}) {
  const [revision,setRevision]=useState(0);
  const dict=new Map(points.map(point=>[point.id,point]));
  const coords=(unit:MobilityUnit):LatLngTuple|undefined=>{
    if(unit.lat!==undefined&&unit.lon!==undefined) return [unit.lat,unit.lon];
    const point=dict.get(unit.station);
    return point?[point.lat,point.lon]:undefined;
  };
  const offsets=new Map<string,number>();
  const unitCoords=units.map(coords).filter((value):value is LatLngTuple=>Boolean(value));
  const fit:LatLngTuple[]=unitCoords.length?unitCoords:points.map(point=>[point.lat,point.lon] as LatLngTuple);
  const bicycle=units.filter(unit=>unit.mode==='bicycle').length;
  const scooter=units.filter(unit=>unit.mode==='scooter').length;
  return <section className="map-panel mobility-map illustrated-map" aria-label={title}>
    <div className="map-caption"><span className="icon-tile"><MapPin size={18}/></span><div><strong>{title}</strong><small>Mapa esquemático de la red de laboratorio</small></div>
      <button type="button" className="icon-button map-reset" onClick={()=>setRevision(n=>n+1)} aria-label="Restablecer vista"><Crosshair size={18}/></button></div>
    <MapContainer className="leaflet-map" center={center} zoom={14} scrollWheelZoom={false} zoomControl={false}><ZoomControl position="bottomright"/>
      {points.map(point=><CircleMarker key={point.id} center={[point.lat,point.lon]} radius={4}
        pathOptions={{color:'#94a3b8',fillColor:'#fff',fillOpacity:1,weight:2}}><Tooltip>{point.name}</Tooltip></CircleMarker>)}
      {units.map(unit=>{
        const base=coords(unit);
        if(!base) return null;
        const index=offsets.get(unit.station)??0;
        offsets.set(unit.station,index+1);
        const angle=index*2.399;
        const spread=index?0.00045:0;
        const position:[number,number]=[base[0]+Math.sin(angle)*spread,base[1]+Math.cos(angle)*spread];
        return <CircleMarker key={unit.id} center={position} radius={selectedId===unit.id?10:7}
          pathOptions={{color:'#fff',fillColor:mobilityColors[unit.mode]??'#1d63dc',fillOpacity:1,weight:2}}
          eventHandlers={{click:()=>onSelect?.(unit)}}>
          <Popup><strong>{unit.stationName}</strong>
            <div>{unit.id} · {modeNames[unit.mode]??unit.mode} · {unit.battery}%</div>
            <div>{unit.state==='AVAILABLE'?'Disponible':'Estado: '+unit.state}</div></Popup>
        </CircleMarker>;
      })}
      <Reset revision={revision} points={fit}/>
    </MapContainer>
    <div className="mobility-map-legend" aria-label="Leyenda de unidades">
      <span><i style={{background:mobilityColors.bicycle}}/>Bicicletas {bicycle}</span>
      <span><i style={{background:mobilityColors.scooter}}/>Scooters {scooter}</span>
    </div>
  </section>;
}
