"""Regression: shared reservation lifecycle, damage report, route planner, tariff review."""
from selenium import webdriver
from selenium.common.exceptions import StaleElementReferenceException
from selenium.webdriver.common.by import By
from selenium.webdriver.chrome.service import Service
from selenium.webdriver.support.ui import WebDriverWait
from selenium.webdriver.support.ui import Select
import time,uuid
opt=webdriver.ChromeOptions();opt.binary_location=r'C:\Program Files\BraveSoftware\Brave-Browser\Application\brave.exe';opt.add_argument('--headless=new')
d=webdriver.Chrome(options=opt,service=Service());d.execute_cdp_cmd('Emulation.setDeviceMetricsOverride',{'width':1600,'height':1000,'deviceScaleFactor':1,'mobile':False});w=WebDriverWait(d,25,ignored_exceptions=(StaleElementReferenceException,))
def call(path,body=None):
 r=d.execute_async_script('''const [path,body,done]=arguments;fetch('/api/v1/'+path,{method:body===null?'GET':'POST',headers:{'Content-Type':'application/json','idempotency-key':crypto.randomUUID()},body:body===null?undefined:JSON.stringify(body)}).then(async r=>done({status:r.status,data:await r.json()})).catch(e=>done({status:0,data:String(e)}));''',path,body)
 assert r['status']<300,r
 return r['data']
def button(text):return w.until(lambda d:next((b for b in d.find_elements(By.TAG_NAME,'button') if b.text.strip()==text and b.is_displayed() and b.is_enabled()),False))
def confirm(text):
 button(text).click();w.until(lambda d:d.find_elements(By.CSS_SELECTOR,'[role=alertdialog]'));d.find_element(By.CSS_SELECTOR,'[role=alertdialog] .button.primary').click()
def capture(name):
 d.execute_cdp_cmd('Emulation.setDeviceMetricsOverride',{'width':1600,'height':1000,'deviceScaleFactor':1,'mobile':False})
 d.save_screenshot('docs/evidencias/'+name+'.png')
 for width in [1600,768,360]:
  d.execute_cdp_cmd('Emulation.setDeviceMetricsOverride',{'width':width,'height':1000,'deviceScaleFactor':1,'mobile':False})
  assert not d.execute_script('return document.documentElement.scrollWidth>innerWidth'),(name,width)
 d.execute_cdp_cmd('Emulation.setDeviceMetricsOverride',{'width':1600,'height':1000,'deviceScaleFactor':1,'mobile':False})
try:
 for attempt in range(3):
  d.get('http://127.0.0.1:4173/ingresar')
  try:
   w.until(lambda d:d.find_elements(By.ID,'email'));break
  except Exception:
   if attempt==2:raise
 email='movilidad-'+uuid.uuid4().hex[:8]+'@urbanflow.test'
 call('identity/register',{'name':'Prueba movilidad','email':email,'password':'UrbanFlow!2026'})
 call('identity/login',{'email':email,'password':'UrbanFlow!2026'})
 d.get('http://127.0.0.1:4173/app/movilidad');w.until(lambda d:d.find_elements(By.CSS_SELECTOR,'.shared-unit'))
 # Only available units and synchronized filtering.
 d.find_element(By.CSS_SELECTOR,'.vehicle-types button:nth-of-type(2)').click()
 assert all('BC-' in b.text for b in d.find_elements(By.CSS_SELECTOR,'.shared-unit'))
 d.find_element(By.CSS_SELECTOR,'.vehicle-types button:nth-of-type(3)').click()
 units=d.find_elements(By.CSS_SELECTOR,'.shared-unit');assert units
 units[0].click();vehicle=d.find_element(By.CSS_SELECTOR,'.shared-detail h2').text
 assert 'GPS' not in d.find_element(By.CSS_SELECTOR,'.shared-center').text
 assert 'NaN' not in d.find_element(By.TAG_NAME,'body').text
 capture('05-movilidad-corregida')
 d.find_element(By.CSS_SELECTOR,'.vehicle-types button:nth-of-type(2)').click()
 w.until(lambda d:d.find_elements(By.CSS_SELECTOR,'.shared-unit'))[0].click()
 vehicle=d.find_element(By.CSS_SELECTOR,'.shared-detail h2').text
 button('Revisar reserva').click();w.until(lambda d:d.find_elements(By.CSS_SELECTOR,'.shared-review'))
 confirm('Confirmar reserva');button('Solicitar desbloqueo')
 assert len(call('shared-mobility/fleet')['reservations'])==1
 button('Solicitar desbloqueo').click();button('Bloquear y devolver')
 confirm('Bloquear y devolver');w.until(lambda d:'No tienes reservas activas' in d.find_element(By.CSS_SELECTOR,'.shared-center').text)
 trip=w.until(lambda d:next((t for t in [call('routing/trips')['current']] if t and t['verified']),False))
 assert trip['verified'][0]['channel']=='DEVICE'
 call('routing/close',{'tripId':trip['id']})
 print('reserve -> unlock -> return -> verified leg -> close passed',flush=True)
 d.get('http://127.0.0.1:4173/app/movilidad/danos?vehicle='+vehicle);w.until(lambda d:d.find_elements(By.ID,'damage-detail'))
 d.find_element(By.ID,'damage-detail').send_keys('Prueba de reporte: rayadura visible en la estructura.')
 Select(d.find_element(By.ID,'damage-type')).select_by_value('body')
 d.execute_script('''const raw=atob('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aWZkAAAAASUVORK5CYII=');const bytes=Uint8Array.from(raw,c=>c.charCodeAt(0));const dt=new DataTransfer();dt.items.add(new File([bytes],'evidencia.png',{type:'image/png'}));const input=document.getElementById('damage-evidence');input.files=dt.files;input.dispatchEvent(new Event('change',{bubbles:true}));''')
 w.until(lambda d:d.find_elements(By.CSS_SELECTOR,'.damage-evidence-preview'))
 capture('17-reportar-danos');button('Registrar incidencia').click();w.until(lambda d:'Incidencia registrada.' in d.find_element(By.TAG_NAME,'body').text)
 print('structured damage + image evidence passed',flush=True)
 d.get('http://127.0.0.1:4173/app/mapa');w.until(lambda d:d.find_elements(By.ID,'origin'))
 capture('13-planificar-ruta');button('Buscar rutas').click();w.until(lambda d:d.find_elements(By.CSS_SELECTOR,'.choice'))
 print('route search passed',flush=True)
 call('identity/login',{'email':'autoridad@urbanflow.test','password':'UrbanFlow!2026'})
 d.get('http://127.0.0.1:4173/municipal/tarifas');button('Nueva versión').click();w.until(lambda d:d.find_element(By.ID,'fare-reason').is_displayed())
 d.find_element(By.ID,'fare-reason').send_keys('Revisión visual de formulario sin publicar cambios.')
 bus=d.find_element(By.ID,'fare-bus');bus.clear();bus.send_keys('3.25')
 button('Calcular vista previa').click();w.until(lambda d:'Diferencia por viaje:' in d.find_element(By.TAG_NAME,'body').text)
 capture('18-crear-tarifa');print('tariff review + responsive screens passed',flush=True)
finally:
 try:
  fleet=call('shared-mobility/fleet')
  for r in fleet['reservations']:
   if r['state']=='RESERVED':call('shared-mobility/cancel',{'reservationId':r['id']})
   elif r['state']=='IN_USE':call('shared-mobility/use',{'reservationId':r['id'],'action':'LOCK','station':r['destination']})
 except Exception:pass
 d.quit()
