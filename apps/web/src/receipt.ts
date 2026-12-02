import {dateTime,modeNames} from './api';

type ReceiptTrip={id:string;actual:number;fareVersion:number;startedAt:string;closedAt?:string;status:string;funds:string;option?:{legs:{id:string;from:string;to:string}[]};verified:{leg:string;mode:string;channel:string;price:number;at:string}[]};
const money=(cents:number)=>'Bs '+(cents/100).toLocaleString('es-BO',{minimumFractionDigits:2,maximumFractionDigits:2});
export function receiptNumber(trip:Pick<ReceiptTrip,'id'|'startedAt'>) {
  const date=new Intl.DateTimeFormat('en-CA',{timeZone:'America/La_Paz',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date(trip.startedAt)).replace(/\D/g,'');
  return 'UF-'+date+'-'+trip.id.replace(/[^a-z0-9]/gi,'').slice(-8).toUpperCase();
}
// Standard PDF fonts use WinAnsi. Hex strings keep accents intact and prevent PDF syntax injection.
const hex=(value:string)=>Array.from(value.normalize('NFC').replace(/[\u00a0\u202f]/g,' ').replace(/[–—→]/g,'-')).map(char=>{
  const code=char.codePointAt(0)!;
  return (code<=255?code:char==='€'?128:63).toString(16).padStart(2,'0');
}).join('');
const wrap=(value:string,max:number)=>{
  const lines:string[]=[];let line='';
  for(const word of value.split(/\s+/)) {if(line&&line.length+word.length+1>max){lines.push(line);line='';}line+=(line?' ':'')+word;}
  if(line)lines.push(line);return lines;
};
export function receiptPdf(trip:ReceiptTrip,points:{id:string;name:string}[]=[],links:{id:string;from:string;to:string}[]=[]):Blob {
  const pages:string[]=[];let commands='';let y=0;
  const text=(value:string,x:number,at:number,size=11,bold=false,color='0.10 0.15 0.24')=>{commands+=`BT /${bold?'F2':'F1'} ${size} Tf ${color} rg 1 0 0 1 ${x} ${at} Tm <${hex(value)}> Tj ET\n`;};
  const line=(at:number)=>{commands+=`0.86 0.89 0.94 RG 0.6 w 42 ${at} m 553 ${at} l S\n`;};
  function page() {
    if(commands)pages.push(commands);commands='';
    commands+='0.07 0.14 0.28 rg 0 742 595 100 re f\n';
    text('UrbanFlow',42,795,25,true,'1 1 1');text('Recibo de viaje',42,769,13,false,'1 1 1');
    text(receiptNumber(trip),330,791,11,true,'1 1 1');text('Pago unificado · BOB',330,770,10,false,'0.84 0.90 1');y=712;
  }
  const room=(height:number)=>{if(y-height<100)page();};
  const label=(name:string,value:string)=>{room(38);text(name,42,y,10,false,'0.34 0.40 0.49');text(value,185,y,11,true);y-=25;};
  page();
  label('Fecha del viaje',dateTime(trip.startedAt));label('Fecha de cierre',dateTime(trip.closedAt));
  label('Estado',trip.funds==='SETTLED'?'Pago confirmado':trip.funds==='RELEASED'?'Fondos liberados':'Pendiente de confirmación');
  label('Tarifa aplicada','Versión '+trip.fareVersion);y-=10;line(y);y-=27;
  text('Detalle de los tramos utilizados',42,y,14,true);y-=30;
  const names=new Map(points.map(p=>[p.id,p.name]));
  const channels:Record<string,string>={QR:'Código QR',NFC:'Tarjeta NFC',APP:'Validación en la app',DEVICE:'Dispositivo del vehículo'};
  for(const [index,item] of trip.verified.entries()) {
    const leg=trip.option?.legs.find(l=>l.id===item.leg)??links.find(l=>l.id===item.leg);
    const path=leg&&names.has(leg.from)&&names.has(leg.to)?names.get(leg.from)+' - '+names.get(leg.to):'Tramo de transporte validado';
    const route=wrap(path,69);room(55+route.length*14);
    text((index+1)+'. '+(modeNames[item.mode]??'Transporte'),42,y,11,true);text(money(item.price),460,y,11,true);y-=18;
    for(const part of route){text(part,56,y,10);y-=14;}
    text((channels[item.channel]??'Validación de viaje')+' · '+dateTime(item.at),56,y,9,false,'0.34 0.40 0.49');y-=19;line(y);y-=22;
  }
  if(!trip.verified.length){text('No se registraron tramos utilizados.',42,y);y-=32;}
  room(80);commands+=`0.92 0.96 1 rg 42 ${y-46} 511 60 re f\n`;
  text('TOTAL DEL VIAJE',58,y-9,12,true);text(money(trip.actual),420,y-12,19,true,'0.02 0.29 0.75');
  pages.push(commands);
  const objects:string[]=['','<< /Type /Catalog /Pages 2 0 R >>','','<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>','<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>'];
  const kids:number[]=[];
  pages.forEach((content,index)=>{
    content+=`BT /F1 9 Tf 0.38 0.43 0.51 rg 1 0 0 1 42 60 Tm <${hex('Comprobante de laboratorio. Sin dinero real ni valor fiscal.')}> Tj ET\n`;
    content+=`BT /F1 9 Tf 0.38 0.43 0.51 rg 1 0 0 1 490 60 Tm <${hex((index+1)+' / '+pages.length)}> Tj ET\n`;
    const pageId=objects.length;const streamId=pageId+1;kids.push(pageId);
    objects.push(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 3 0 R /F2 4 0 R >> >> /Contents ${streamId} 0 R >>`);
    objects.push(`<< /Length ${content.length} >>\nstream\n${content}endstream`);
  });
  objects[2]=`<< /Type /Pages /Count ${kids.length} /Kids [${kids.map(n=>n+' 0 R').join(' ')}] >>`;
  let pdf='%PDF-1.4\n';const offsets=[0];
  for(let i=1;i<objects.length;i++){offsets[i]=pdf.length;pdf+=`${i} 0 obj\n${objects[i]}\nendobj\n`;}
  const start=pdf.length;pdf+=`xref\n0 ${objects.length}\n0000000000 65535 f \n`;
  for(let i=1;i<objects.length;i++)pdf+=String(offsets[i]).padStart(10,'0')+' 00000 n \n';
  pdf+=`trailer\n<< /Size ${objects.length} /Root 1 0 R >>\nstartxref\n${start}\n%%EOF\n`;
  return new Blob([pdf],{type:'application/pdf'});
}
export function downloadReceipt(trip:ReceiptTrip,points:{id:string;name:string}[]=[],links:{id:string;from:string;to:string}[]=[]){
  const url=URL.createObjectURL(receiptPdf(trip,points,links));const link=document.createElement('a');link.href=url;link.download='Recibo-'+receiptNumber(trip)+'.pdf';link.click();setTimeout(()=>URL.revokeObjectURL(url),10000);
}
