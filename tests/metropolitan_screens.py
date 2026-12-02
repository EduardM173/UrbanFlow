"""Visual smoke check for Metropolitan screens 04–07; shared Selenium environment."""
from selenium import webdriver
from selenium.webdriver.common.by import By
from selenium.webdriver.chrome.service import Service
from selenium.webdriver.support.ui import WebDriverWait
import time
options=webdriver.ChromeOptions()
options.binary_location=r'C:\Program Files\BraveSoftware\Brave-Browser\Application\brave.exe'
options.add_argument('--headless=new')
driver=webdriver.Chrome(options=options,service=Service())
wait=WebDriverWait(driver,20)
try:
 for account,pages in [('ciudadano',[('/app/pagos','04-billetera'),('/app/movilidad','05-movilidad')]),('conductor',[('/conductor/servicio','06-conductor')]),('trafico',[('/trafico/centro','07-trafico')])]:
  driver.execute_cdp_cmd('Emulation.setDeviceMetricsOverride',{'width':1600,'height':1000,'deviceScaleFactor':1,'mobile':False})
  for attempt in range(3):
   driver.get('http://127.0.0.1:4173/ingresar')
   try:
    wait.until(lambda d:d.find_elements(By.ID,'email'));break
   except Exception:
    if attempt==2:raise
  driver.find_element(By.ID,'email').send_keys(account+'@urbanflow.test')
  driver.find_element(By.ID,'password').send_keys('UrbanFlow!2026')
  driver.find_element(By.CSS_SELECTOR,'.auth-body button.primary').click()
  wait.until(lambda d:d.find_elements(By.CSS_SELECTOR,'.account-button'))
  for path,name in pages:
   driver.get('http://127.0.0.1:4173'+path)
   wait.until(lambda d:d.find_elements(By.CSS_SELECTOR,'.panel'))
   time.sleep(1)
   if name=='05-movilidad':
    wait.until(lambda d:d.find_elements(By.XPATH,"//button[text()='Ver unidad']"))[0].click()
    driver.find_element(By.CSS_SELECTOR,'.vehicle-types button:nth-of-type(2)').click()
    assert driver.find_element(By.CSS_SELECTOR,'.vehicle-types button:nth-of-type(2)').get_attribute('aria-pressed')=='true'
    driver.find_element(By.CSS_SELECTOR,'.vehicle-types button').click()
   driver.save_screenshot('docs/evidencias/'+name+'.png')
   for width in [1600,768,360]:
    driver.execute_cdp_cmd('Emulation.setDeviceMetricsOverride',{'width':width,'height':1000,'deviceScaleFactor':1,'mobile':False})
    assert not driver.execute_script('return document.documentElement.scrollWidth>innerWidth'),(name,width,'horizontal overflow')
   assert not driver.find_elements(By.CSS_SELECTOR,'.callout.danger'),name
   print(name,'passed at 1600, 768, 360',flush=True)
   driver.execute_cdp_cmd('Emulation.setDeviceMetricsOverride',{'width':1600,'height':1000,'deviceScaleFactor':1,'mobile':False})
  driver.find_element(By.CSS_SELECTOR,'.account-button').click()
  wait.until(lambda d:next((b for b in d.find_elements(By.TAG_NAME,'button') if b.text=='Cerrar sesión'),False)).click()
  wait.until(lambda d:d.find_elements(By.ID,'email'))
finally:driver.quit()
