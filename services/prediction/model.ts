import {createHash} from 'node:crypto';
import {z} from 'zod';
import {GetObjectCommand,S3Client} from '@aws-sdk/client-s3';

const feature=z.strictObject({at:z.iso.datetime(),corridor:z.string().min(1),speed:z.number().min(0).max(120),occupancy:z.number().min(0).max(1),
  target:z.number().min(0).max(1),targetAt:z.iso.datetime()});
export type Feature=z.infer<typeof feature>;
type Model={weights:number[];mae:number;baselineMae:number;training:number;evaluation:number;version:string;source:string;lastAt:string};
const clamp=(n:number)=>Math.max(0,Math.min(1,n));
const vector=(s:Pick<Feature,'speed'|'occupancy'>)=>[1,clamp(1-s.speed/45),s.occupancy];
const raw=(weights:number[],sample:Pick<Feature,'speed'|'occupancy'>)=>vector(sample).reduce((sum,x,i)=>sum+x*weights[i],0);
export const predict=(model:Model,sample:Pick<Feature,'speed'|'occupancy'>)=>clamp(raw(model.weights,sample));
export function synthetic():Feature[] {
  return Array.from({length:1200},(_,i)=>{
    const at=Date.UTC(2026,9,1)+i*30*60000;
    const wave=(Math.sin(i/15)+1)/2;
    const speed=8+32*(1-wave)+(i%5)*0.2;
    const occupancy=clamp(0.12+0.71*wave+(i%11-5)/100);
    const target=clamp(0.06+0.83*(1-speed/45)+0.17*occupancy+0.035*Math.sin(i/3));
    return {at:new Date(at).toISOString(),targetAt:new Date(at+1800000).toISOString(),corridor:['centro','este','norte'][i%3],speed,occupancy,target};
  });
}
export function train(values:Feature[],source:string):Model {
  const features=values.map(row=>feature.parse(row)).sort((a,b)=>Date.parse(a.at)-Date.parse(b.at));
  if(features.length<100||features.some(f=>Date.parse(f.targetAt)-Date.parse(f.at)!==1800000)) throw new Error('INVALID_HISTORY');
  const split=Math.floor(features.length*0.8);
  const border=Date.parse(features[split].at);
  const training=features.slice(0,split).filter(f=>Date.parse(f.targetAt)<border);
  const testing=features.slice(split);
  if(training.length<50||testing.length<10) throw new Error('INVALID_TEMPORAL_SPLIT');
  const weights=[0,0,0];
  for(let epoch=0;epoch<1100;epoch++) {
    const delta=[0,0,0];
    for(const item of training) {
      const error=raw(weights,item)-item.target;
      vector(item).forEach((x,i)=>{delta[i]+=error*x;});
    }
    delta.forEach((g,i)=>{weights[i]-=0.2*g/training.length;});
  }
  const average=training.reduce((sum,item)=>sum+item.target,0)/training.length;
  function mae(f:(input:Feature)=>number) {return testing.reduce((sum,item)=>sum+Math.abs(f(item)-item.target),0)/testing.length;}
  const version='reg-v1-'+createHash('sha256').update(JSON.stringify(features)).digest('hex').slice(0,12);
  return {weights,mae:mae(sample=>clamp(raw(weights,sample))),baselineMae:mae(()=>average),training:training.length,
    evaluation:testing.length,source,version,lastAt:features.at(-1)!.at};
}
export async function loadModel() {
  const bucket=process.env.UF_S3_BUCKET;
  const key=process.env.UF_S3_KEY;
  if(!bucket&&!key) return train(synthetic(),'dataset sintético reproducible');
  if(!bucket||!key) throw new Error('INCOMPLETE_S3_CONFIGURATION');
  const s3=new S3Client({});
  const object=await s3.send(new GetObjectCommand({Bucket:bucket,Key:key}),{abortSignal:AbortSignal.timeout(20000)});
  if(!object.Body||(object.ContentLength??Infinity)>10*1024*1024) throw new Error('INVALID_HISTORY_SIZE');
  const rows=(await object.Body.transformToString()).split('\n').filter(Boolean).map(line=>feature.parse(JSON.parse(line)));
  return train(rows,'S3 autorizado '+(object.VersionId??object.ETag??'sin versión de objeto'));
}
