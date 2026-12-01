export const withinInterface=(text:string)=>Buffer.byteLength(text,'utf8')<=256;
export const delayEligible=(delay:number)=>delay>300;
