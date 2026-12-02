"""Verifies real receipt downloads from both screens without leaving browser downloads."""
import base64
from pathlib import Path
from selenium import webdriver
from selenium.webdriver.common.by import By
from selenium.webdriver.support.ui import WebDriverWait
options=webdriver.ChromeOptions();options.add_argument('--headless=new')
driver=webdriver.Chrome(options=options);driver.set_window_size(1600,1100);wait=WebDriverWait(driver,20)
try:
 for attempt in range(3):
  driver.get('http://127.0.0.1:4173/ingresar')
  try:wait.until(lambda d:d.find_elements(By.ID,'email'));break
  except Exception:
   if attempt==2:raise
 driver.find_element(By.ID,'email').send_keys('ciudadano@urbanflow.test')
 driver.find_element(By.ID,'password').send_keys('UrbanFlow!2026')
 driver.find_element(By.CSS_SELECTOR,'.auth-body button.primary').click()
 wait.until(lambda d:d.find_elements(By.CSS_SELECTOR,'.account-button'))
 for path in ['/app/viajes','/app/pagos']:
  driver.get('http://127.0.0.1:4173'+path)
  wait.until(lambda d:d.find_elements(By.XPATH,"//button[text()='Descargar PDF']"))
  selected=driver.execute_async_script("""const done=arguments[0];fetch('/api/v1/routing/trips').then(r=>r.json()).then(data=>{const trips=data.history.filter(t=>t.receipt);let i=trips.findIndex(t=>t.actual>0&&t.verified.length);if(i<0)i=0;done({index:i,total:trips[i].actual});});""")
  driver.execute_script("""window.receiptBlob=null;window.receiptName=null;const make=URL.createObjectURL.bind(URL);URL.createObjectURL=blob=>{if(blob.type==='application/pdf')window.receiptBlob=blob;return make(blob);};HTMLAnchorElement.prototype.click=function(){window.receiptName=this.download;};""")
  driver.find_elements(By.XPATH,"//button[text()='Descargar PDF']")[selected['index']].click()
  result=driver.execute_async_script("""const done=arguments[0];window.receiptBlob.arrayBuffer().then(buffer=>done({data:btoa(String.fromCharCode(...new Uint8Array(buffer))),name:window.receiptName}));""")
  assert result['name'].endswith('.pdf') and len(result['name'])<60
  pdf=base64.b64decode(result['data']);assert pdf.startswith(b'%PDF-1.4')
  output=Path('output/pdf');output.mkdir(parents=True,exist_ok=True)
  (output/('recibo-viaje.pdf' if path.endswith('viajes') else 'recibo-pagos.pdf')).write_bytes(pdf)
  print(path,'PDF downloaded',len(pdf),'bytes; total cents',selected['total'],flush=True)
finally:driver.quit()
