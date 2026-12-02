"""Prueba VAPID con una suscripción temporal del navegador de laboratorio."""
import json
import os
import subprocess
import uuid

from selenium import webdriver
from selenium.webdriver.common.by import By
from selenium.webdriver.support.ui import WebDriverWait

host = os.environ.get('UF_TEST_URL', 'http://localhost:4173')
options = webdriver.ChromeOptions()
options.add_argument('--headless=new')
options.add_argument('--disable-gpu')
driver = webdriver.Chrome(options=options)
driver.set_script_timeout(55)
wait = WebDriverWait(driver, 22)
try:
    driver.get(host + '/ingresar')
    driver.find_element(By.ID, 'email').send_keys('viajero@urbanflow.test')
    driver.find_element(By.ID, 'password').send_keys(os.environ.get('UF_DEMO_PASSWORD', 'UrbanFlow!2026'))
    driver.find_element(By.CSS_SELECTOR, 'button[type=submit], .auth-body button.primary').click()
    wait.until(lambda d: d.current_url.endswith('/app/mapa'))
    driver.execute_cdp_cmd('Browser.grantPermissions', {'origin': host, 'permissions': ['notifications']})
    state = driver.execute_async_script("""
        const finish = arguments[arguments.length-1];
        let stage='configuration',finished=false;
        const done=value=>{if(!finished){finished=true;clearTimeout(timer);finish(value);}};
        const timer=setTimeout(()=>done({active:false,error:'Tiempo agotado en '+stage}),45000);
        (async () => {
          const endpoint = '/api/v1/notifications/';
          const response = await fetch(endpoint + 'inbox');
          const config = await response.json();
          if(!config.pushAvailable) throw new Error('VAPID no configurado');
          stage='service-worker registration';
          const reg = await navigator.serviceWorker.register('/sw.js');
          stage='service-worker activation';
          await navigator.serviceWorker.ready;
          const raw = config.vapidKey.replace(/-/g,'+').replace(/_/g,'/');
          const key = Uint8Array.from(atob(raw+'='.repeat((4-raw.length%4)%4)), v=>v.charCodeAt(0));
          stage='external push subscription';
          const sub = await reg.pushManager.subscribe({applicationServerKey:key,userVisibleOnly:true});
          const {endpoint:pushEndpoint,keys}=sub.toJSON();
          const created = await fetch(endpoint+'subscription',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({endpoint:pushEndpoint,keys})});
          if(!created.ok) throw new Error((await created.json()).message || 'Suscripción rechazada');
          return {active:true};
        })().then(done,e=>done({active:false,error:e.message}));
    """)
    if not state.get('active'):
        print(json.dumps({'result': 'provider-not-verified', 'browser': state.get('error', 'unknown')}))
        raise SystemExit(2)
    try:
        trip = driver.execute_async_script("""
            const done = arguments[arguments.length-1];
            const send = async (name,data) => {
              const res = await fetch('/api/v1/routing/'+name,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(data)});
              if(!res.ok) throw new Error((await res.json()).message);
              return res.json();
            };
            send('plan',{origin:'central',destination:'museo',criteria:'fastest',modes:['bus']})
              .then(data=>send('start',{quoteId:data.routes[0].quoteId,locationAllowed:false})).then(done,e=>done({error:e.message}));
        """)
        assert trip.get('status') == 'ACTIVE', trip.get('error')
        reference = str(uuid.uuid4())
        event = {
            'eventId': reference, 'eventType': 'VehicleDelayDetected', 'schemaVersion': 1, 'producer': 'lab-recovery-test',
            'correlationId': reference, 'key': 'bus-linea-18', 'causationId': None, 'payload': {'active': False},
        }
        expression = """
          const {Kafka}=require('kafkajs');
          (async()=>{
            const event=JSON.parse(process.argv[1]); event.occurredAt=new Date().toISOString();
            const kafka=new Kafka({brokers:[process.env.KAFKA_BROKERS],clientId:'urbanflow-push-check'});
            const producer=kafka.producer();
            await producer.connect();
            try {await producer.send({topic:'urbanflow.business.v1',messages:[{key:event.key,value:JSON.stringify(event)}]});}
            finally {await producer.disconnect();}
          })().catch(e=>{console.error(e.name);process.exitCode=1;});
        """
        subprocess.run(['docker', 'compose', 'exec', '-T', 'web', 'node', '-e', expression, json.dumps(event)], check=True)
        notice = wait.until(lambda d: d.execute_async_script("""
            const [event,done]=arguments;
            fetch('/api/v1/notifications/inbox').then(r=>r.json()).then(x=>{
              const notice=x.items.find(item=>item.eventId===event);
              done(notice && ['SENT_TO_PROVIDER','FAILED'].includes(notice.delivery) ? notice : false);
            }).catch(()=>done(false));
        """, reference))
        delivery = notice['delivery']
        displayed = driver.execute_async_script("""
            const [id,done]=arguments, until=Date.now()+8000;
            async function find() {
              const worker=await navigator.serviceWorker.ready;
              if((await worker.getNotifications({tag:id})).length) done(true);
              else if(Date.now()>=until) done(false);
              else setTimeout(find,250);
            }
            find().catch(()=>done(false));
        """, notice['id']) if delivery == 'SENT_TO_PROVIDER' else False
        print(json.dumps({'result': ('passed' if delivery == 'SENT_TO_PROVIDER' else 'provider-not-verified'),
                          'delivery': delivery, 'browser_notification_observed': displayed}))
        if delivery != 'SENT_TO_PROVIDER':
            raise SystemExit(2)
    finally:
        driver.execute_async_script("""
            const [id,done]=arguments;
            const request=(url,body)=>fetch(url,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(body)});
            Promise.allSettled([
              request('/api/v1/notifications/unsubscribe',{}),
              navigator.serviceWorker.ready.then(reg=>reg.pushManager.getSubscription()).then(sub=>sub?.unsubscribe()),
              id ? request('/api/v1/routing/close',{tripId:id}) : Promise.resolve()
            ]).then(()=>done(true));
        """, locals().get('trip', {}).get('id'))
finally:
    driver.quit()
