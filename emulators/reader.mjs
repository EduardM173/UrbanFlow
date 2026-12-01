import {randomUUID} from 'node:crypto';

const [channel,point,credential]=process.argv.slice(2);
if(!['QR','NFC'].includes(channel)||!point||!credential) {
  console.error('Uso: node emulators/reader.mjs QR|NFC parada credencial_temporal');
  process.exit(2);
}
const response=await fetch((process.env.UF_TEST_URL??'http://web:3000')+'/api/v1/routing/reader-validate',{
  method:'POST',headers:{'content-type':'application/json','x-uf-source':process.env.UF_READER_SECRET??'urbanflow-lab-reader-key','idempotency-key':randomUUID()},
  body:JSON.stringify({channel,point,credential}),
});
const {channel:validated,mode,at,message}=await response.json();
if(!response.ok) {
  console.error(message??'El lector no recibió confirmación.');
  process.exit(1);
}
console.log({channel:validated,mode,at});
