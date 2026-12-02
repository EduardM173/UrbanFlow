import neo4j from 'neo4j-driver';
import {distanceM,points,legPrice,type Fare,type Leg,type Mode,type RouteOption} from '../../packages/contracts/index.js';
import {required} from '../../packages/platform/http.js';

const corridors=[
  ['central','museo','bus',9,'centro','bus-linea-18'],
  ['central','mirador','bus',9,'norte','bus-linea-18'],
  ['mirador','museo','bus',8,'norte','bus-linea-18'],
  ['museo','plaza','metro',6,'este','metro-linea-2'],
  ['plaza','rio','scooter',6,'ribera'],
  ['rio','civico','walk',8,'ribera'],
  ['plaza','civico','walk',21,'ribera'],
  ['central','museo','walk',24,'centro'],
  ['central','jardin','bicycle',17,'oeste'],
  ['jardin','civico','walk',18,'sur'],
  ['plaza','mirador','walk',16,'norte'],
] as const;
const factors:Record<Mode,number>={walk:0,bus:85,metro:29,scooter:15,bicycle:0,carpool:105};
const driver=neo4j.driver(process.env.NEO4J_URI??'bolt://neo4j:7687',neo4j.auth.basic('neo4j',required('UF_NEO_PASSWORD')),{disableLosslessIntegers:true,maxConnectionPoolSize:8});
export async function seedGraph() {
  await driver.verifyConnectivity();
  await driver.executeQuery('CREATE CONSTRAINT uf_stop IF NOT EXISTS FOR (s:Stop) REQUIRE s.id IS UNIQUE');
  await driver.executeQuery('UNWIND $points AS point MERGE (s:Stop {id:point.id}) SET s += point',{points});
  const edges=corridors.map(([from,to,mode,minutes,corridor,serviceId])=>{
    const distance=Math.round(distanceM(points.find(p=>p.id===from)!,points.find(p=>p.id===to)!)*1.16);
    return {id:from+'-'+to+'-'+mode,from,to,mode,minutes,corridor,serviceId:serviceId??null,distance,co2:Math.round(factors[mode]*distance/1000)};
  });
  const reverse=edges.filter(edge=>edge.mode==='scooter'||edge.mode==='bicycle').map(edge=>({...edge,id:edge.to+'-'+edge.from+'-'+edge.mode,from:edge.to,to:edge.from}));
  await driver.executeQuery('UNWIND $edges AS edge MATCH (a:Stop {id:edge.from}), (b:Stop {id:edge.to}) MERGE (a)-[l:CONNECTION {id:edge.id}]->(b) SET l += edge',{edges:[...edges,...reverse]});
}
export async function network() {
  const {records}=await driver.executeQuery('MATCH (a:Stop) OPTIONAL MATCH (a)-[r:CONNECTION]->(:Stop) RETURN a,collect(properties(r)) AS links ORDER BY a.id');
  return {points:records.map(r=>r.get('a').properties),links:records.flatMap(r=>r.get('links'))};
}
export async function paths(from:string,to:string,allowed:Mode[],disabled:string[]=[],blockedCorridor='',busOnly?:string,via?:string):Promise<Leg[][]> {
  const {records}=await driver.executeQuery(
    'MATCH p=(a:Stop {id:$from})-[:CONNECTION*1..7]->(b:Stop {id:$to}) '+
    'WHERE all(n IN nodes(p) WHERE single(m IN nodes(p) WHERE n=m)) '+
    'AND ($via IS NULL OR any(n IN nodes(p) WHERE n.id=$via)) '+
    'AND all(r IN relationships(p) WHERE r.mode IN $allowed AND NOT r.id IN $disabled AND r.corridor <> $blocked '+
    'AND ($busOnly IS NULL OR r.serviceId=$busOnly)) '+
    'RETURN [r IN relationships(p) | properties(r)] AS legs LIMIT 200',
    {from,to,allowed,disabled,blocked:blockedCorridor,busOnly:busOnly??null,via:via??null});
  return records.map(record=>record.get('legs'));
}
export function quote(legs:Leg[],fare:Fare):RouteOption {
  let previous:Leg|undefined;
  return legs.reduce<RouteOption>((route,leg)=>{
    const price=legPrice(fare,leg.mode,previous?.mode,previous?.minutes??0);
    previous=leg;
    route.legs.push({...leg,price});
    route.minutes+=leg.minutes;
    route.price+=price;
    route.co2+=leg.co2;
    route.id=route.legs.map(item=>item.id).join('|');
    return route;
  },{id:'',legs:[],minutes:0,price:0,co2:0});
}
