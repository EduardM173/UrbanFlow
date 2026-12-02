import {z} from 'zod';

export const roles = ['citizen','driver','traffic','provider','authority','analyst','finance','auditor','admin'] as const;
export type Role = typeof roles[number];
export const modes = ['walk','bus','metro','scooter','bicycle','carpool'] as const;
export type Mode = typeof modes[number];
export const id = z.string().regex(/^[a-zA-Z0-9_.:-]{1,100}$/);
export const instant = z.iso.datetime({offset:true});
export const money = z.number().int().min(0).max(100000);
export const location = z.object({lat:z.number().min(-90).max(90), lon:z.number().min(-180).max(180)});
export const topic = 'urbanflow.business.v1';
export const deadLetterTopic = 'urbanflow.dead-letter.v1';
export const events = [
  'VehiclePositionUpdated','StopArrivalObserved','VehicleDelayDetected','PaymentAuthorized','PaymentAuthorizationFailed',
  'TripStarted','TripClosed','LegValidated','PaymentSettled','PaymentSettlementFailed','TariffVersionPublished',
  'TariffVersionActivated','PriorityRequested','PriorityStateChanged','SharedVehicleReserved','ReservationExpired',
  'SharedVehicleUnlocked','SharedVehicleReturned','SharedVehicleDamageReported','SharedVehicleStatusChanged',
  'CongestionPredicted','TrafficAnomalyDetected','BusRerouted','RerouteFailed','RerouteAcknowledged',
  'NotificationDeliveryUpdated','PersonalLocationPurged','ServiceStateChanged','AccountChanged','ServiceIncidentReported',
  'WalletToppedUp','SharedVehicleRegistered',
] as const;
export const envelope = z.object({
  eventId:z.uuid(), eventType:z.enum(events), schemaVersion:z.literal(1), occurredAt:instant, producer:id,
  correlationId:id, causationId:z.uuid().nullable(), key:id, payload:z.record(z.string(),z.unknown()),
}).strict();
export type Envelope = z.infer<typeof envelope>;
export type EventType = Envelope['eventType'];
export type Actor = {id:string; name:string; role:Role; org:string; permissions:string[]};
export const points = [
  {id:'central',name:'Estación Central',lat:-16.49255,lon:-68.14708},
  {id:'museo',name:'Museo de la Ciudad',lat:-16.49316,lon:-68.13910},
  {id:'plaza',name:'Plaza Metropolitana',lat:-16.49370,lon:-68.12890},
  {id:'rio',name:'Parque del Río',lat:-16.50072,lon:-68.12460},
  {id:'civico',name:'Centro Cívico',lat:-16.50699,lon:-68.12880},
  {id:'mirador',name:'Mirador Norte',lat:-16.48780,lon:-68.13310},
  {id:'jardin',name:'Jardín Urbano',lat:-16.50050,lon:-68.13670},
] as const;
export const labVehicles = [
  {id:'bus-18',serviceId:'bus-linea-18',mode:'bus',capacity:55,source:'gps-lab', origin:'central'},
  {id:'metro-2',serviceId:'metro-linea-2',mode:'metro',capacity:140,source:'gps-lab',origin:'museo'},
] as const;
export const fareValues = z.object({bus:money,metro:money,scooter:money,bicycle:money,carpool:money,walk:z.literal(0)}).strict();
export type FareValues = z.infer<typeof fareValues>;
export type Fare = {id:string; version:number; status:string; currency:'BOB'; amounts:FareValues; discount:number; transferMinutes:number; effectiveAt:string; reason:string; actor:string; baseVersion:number};
export type Leg = {id:string; from:string; to:string; mode:Mode; minutes:number; distance:number; co2:number; corridor:string; serviceId?:string; price:number};
export type RouteOption = {legs:Leg[]; minutes:number; price:number; co2:number; id:string; quoteId?:string; expiresAt?:string; fareVersion?:number};
export const defaultFare:Fare = {
  id:'fare-1',version:1,status:'ACTIVE',currency:'BOB',amounts:{bus:250,metro:350,scooter:300,bicycle:200,carpool:750,walk:0},
  discount:100,transferMinutes:45,effectiveAt:'2026-01-01T00:00:00.000Z',reason:'Tarifa inicial sintética',actor:'seed',baseVersion:0,
};
export function legPrice(fare:Fare, mode:Mode, previous?:Mode, elapsed=0) {
  const transfer = (previous==='bus'||previous==='metro') && (mode==='bus'||mode==='metro') && elapsed<=fare.transferMinutes;
  return Math.max(0,fare.amounts[mode]-(transfer?fare.discount:0));
}
export function distanceM(a:{lat:number;lon:number},b:{lat:number;lon:number}) {
  const rad=Math.PI/180;
  const h=Math.sin((b.lat-a.lat)*rad/2)**2+Math.cos(a.lat*rad)*Math.cos(b.lat*rad)*Math.sin((b.lon-a.lon)*rad/2)**2;
  return 12742000*Math.asin(Math.min(1, Math.sqrt(h)));
}
export const serviceNames = ['identity','routing','telemetry','payments','traffic','shared-mobility','prediction','notifications','audit-analytics'] as const;
export type Service = typeof serviceNames[number];
