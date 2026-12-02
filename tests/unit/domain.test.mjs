import test from 'node:test';
import assert from 'node:assert/strict';
import {defaultFare,distanceM,envelope,legPrice,points} from '../../dist/packages/contracts/index.js';
import {delayEligible,withinInterface} from '../../dist/services/traffic/rules.js';
import {predict,synthetic,train} from '../../dist/services/prediction/model.js';

test('la prioridad de retraso empieza estrictamente después de 300 segundos',()=>{
  assert.equal(delayEligible(299),false);
  assert.equal(delayEligible(300),false);
  assert.equal(delayEligible(301),true);
});
test('la interfaz de laboratorio cuenta bytes UTF-8, incluidos caracteres multibyte',()=>{
  assert.equal(withinInterface('ñ'.repeat(128)),true);
  assert.equal(withinInterface('ñ'.repeat(128)+'z'),false);
});
test('tarifa de transbordo, límite temporal y caminata gratuita',()=>{
  assert.equal(legPrice(defaultFare,'metro','bus',10),250);
  assert.equal(legPrice(defaultFare,'metro','bus',46),350);
  assert.equal(legPrice(defaultFare,'scooter','metro',6),300);
  assert.equal(legPrice(defaultFare,'walk','scooter'),0);
});
test('entrenamiento temporal determinista supera el baseline de su fixture',()=>{
  const samples=synthetic();
  const a=train(samples,'sintético');
  const b=train(samples,'sintético');
  assert.equal(a.version,b.version);
  assert.equal(a.mae,b.mae);
  assert.ok(a.mae<a.baselineMae);
  assert.ok(predict(a,{speed:4,occupancy:.85})>predict(a,{speed:38,occupancy:.2}));
  assert.equal(Date.parse(samples[40].targetAt)-Date.parse(samples[40].at),1800000);
});
test('el geocercado distingue paradas y rechaza eventos sin contrato',()=>{
  assert.equal(distanceM(points[0],points[0]),0);
  assert.ok(distanceM(points[0],points[1])>65);
  assert.equal(envelope.safeParse({eventType:'VehiclePositionUpdated'}).success,false);
});
