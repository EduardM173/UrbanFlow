"""Prueba UI con el Selenium compartido. Se ejecuta desde PowerShell."""
import argparse
import json
import os
from pathlib import Path

from selenium import webdriver
from selenium.common.exceptions import StaleElementReferenceException
from selenium.webdriver.common.by import By
from selenium.webdriver.chrome.service import Service
from selenium.webdriver.support.ui import Select, WebDriverWait

parser = argparse.ArgumentParser()
parser.add_argument('--url', default='http://localhost:4173')
parser.add_argument('--evidence', default='docs/evidencias')
parser.add_argument('--driver')
parser.add_argument('--browser-binary')
parser.add_argument('--map-only', action='store_true')
args = parser.parse_args()
output = Path(args.evidence)
output.mkdir(parents=True, exist_ok=True)
options = webdriver.ChromeOptions()
if args.browser_binary:
    options.binary_location = args.browser_binary
options.add_argument('--headless=new')
options.add_argument('--disable-gpu')
options.add_argument('--window-size=1440,1000')
driver = webdriver.Chrome(options=options, service=Service(args.driver) if args.driver else Service())
wait = WebDriverWait(driver, 22, ignored_exceptions=(StaleElementReferenceException,))

def by_id(name):
    return driver.find_element(By.ID, name)

def assert_local_map():
    assert driver.find_elements(By.CSS_SELECTOR, '.leaflet-overlay-pane path')
    assert not driver.find_elements(By.CSS_SELECTOR, '.leaflet-tile')
    assert driver.execute_script(
        "return performance.getEntriesByType('resource').every(r => new URL(r.name).origin === location.origin)"
    ), 'El planificador solicitó un recurso externo al servidor de UrbanFlow.'

def button(text):
    return wait.until(lambda d: next((el for el in d.find_elements(By.TAG_NAME, 'button') if el.text.strip() == text and el.is_enabled() and el.is_displayed()), False))

def heading(text):
    wait.until(lambda d: d.execute_script("return document.querySelector('h1')?.textContent.trim()") == text)

def sign_in(handle):
    driver.get(args.url + '/ingresar')
    heading('Iniciar sesión')
    by_id('email').send_keys(handle + '@urbanflow.test')
    by_id('password').send_keys(os.environ.get('UF_DEMO_PASSWORD', 'UrbanFlow!2026'))
    button('Iniciar sesión').click()

def logout():
    wait.until(lambda d: d.find_element(By.CSS_SELECTOR, '.account-button')).click()
    button('Cerrar sesión').click()
    heading('Iniciar sesión')

def contrast(hex_a, hex_b):
    def luminance(color):
        channels = [int(color[i:i + 2], 16) / 255 for i in (0, 2, 4)]
        linear = [c / 12.92 if c <= 0.04045 else ((c + .055) / 1.055) ** 2.4 for c in channels]
        return sum(c * w for c, w in zip(linear, (.2126, .7152, .0722)))
    a, b = sorted((luminance(hex_a), luminance(hex_b)), reverse=True)
    return (a + .05) / (b + .05)

try:
    if args.map_only:
        driver.get(args.url + '/app/mapa')
        heading('Planificar ruta')
        wait.until(lambda d: len(Select(by_id('origin')).options) > 2)
        button('Buscar rutas').click()
        wait.until(lambda d: 'Detalle del itinerario' in d.find_element(By.TAG_NAME, 'body').text)
        assert_local_map()
        driver.save_screenshot(str(output / '04-mapa-esquematico.png'))
        print(json.dumps({'result': 'passed', 'public_plan': True, 'route_layers': True, 'external_tiles': False}))
        raise SystemExit(0)
    driver.get(args.url + '/ingresar')
    heading('Iniciar sesión')
    button('Iniciar sesión').click()
    wait.until(lambda d: 'Revisa los campos marcados' in d.find_element(By.TAG_NAME, 'body').text)
    wait.until(lambda d: d.execute_script("return document.activeElement.getAttribute('role')") == 'alert')
    driver.get(args.url + '/ingresar')
    heading('Iniciar sesión')
    driver.save_screenshot(str(output / '01-login-metropolitan.png'))
    sign_in('ciudadano')
    heading('Planificar ruta')
    wait.until(lambda d: len(Select(by_id('origin')).options) > 2)
    Select(by_id('destination')).select_by_value('central')
    button('Buscar rutas').click()
    wait.until(lambda d: 'El destino debe ser distinto del origen.' in d.find_element(By.TAG_NAME, 'body').text)
    Select(by_id('destination')).select_by_value('civico')
    driver.find_element(By.CSS_SELECTOR,'.route-via summary').click()
    Select(by_id('via')).select_by_value('museo')
    button('Buscar rutas').click()
    wait.until(lambda d: 'Detalle del itinerario' in d.find_element(By.TAG_NAME, 'body').text)
    assert len(driver.find_elements(By.CSS_SELECTOR, '.timeline li')) >= 2
    assert 'Museo de la Ciudad' in driver.find_element(By.CSS_SELECTOR, '.route-review .timeline').text
    assert_local_map()
    driver.execute_cdp_cmd('Network.enable', {})
    driver.execute_cdp_cmd('Network.setBlockedURLs', {'urls': [args.url + '/api/v1/routing/plan']})
    button('Buscar rutas').click()
    wait.until(lambda d: 'Se perdió la conexión.' in d.find_element(By.TAG_NAME, 'body').text)
    assert Select(by_id('destination')).first_selected_option.get_attribute('value') == 'civico'
    driver.execute_cdp_cmd('Network.setBlockedURLs', {'urls': []})
    button('Buscar rutas').click()
    wait.until(lambda d: 'Se perdió la conexión.' not in d.find_element(By.TAG_NAME, 'body').text)
    viewports = []
    for width in (1440, 1280, 768, 360):
        driver.execute_cdp_cmd('Emulation.setDeviceMetricsOverride', {'width': width, 'height': 1000 if width > 768 else 840, 'deviceScaleFactor': 1, 'mobile': False})
        wait.until(lambda d: d.execute_script('return window.innerWidth') == width)
        button('Buscar rutas')
        assert driver.execute_script('return document.documentElement.scrollWidth <= window.innerWidth + 1'), width
        assert by_id('origin').is_displayed() and by_id('destination').is_displayed()
        if width in (1440, 360):
            driver.save_screenshot(str(output / ('02-planificador-%d.png' % width)))
        viewports.append(width)
    driver.execute_cdp_cmd('Emulation.clearDeviceMetricsOverride', {})
    created_trip = False
    if driver.find_elements(By.XPATH, "//button[normalize-space()='Revisar e iniciar viaje']"):
        button('Revisar e iniciar viaje').click()
        wait.until(lambda d: d.find_elements(By.XPATH, "//*[@role='alertdialog']//button[normalize-space()='Revisar e iniciar viaje']"))[0].click()
        created_trip = True
    else:
        driver.get(args.url + '/app/viajes')
    heading('Viaje en curso')
    wait.until(lambda d: d.find_element(By.CSS_SELECTOR, '.trip-progress progress'))
    assert_local_map()
    driver.save_screenshot(str(output / '05-viaje-en-curso.png'))
    if created_trip:
        button('Validar en app').click()
        wait.until(lambda d: d.find_element(By.CSS_SELECTOR, '.trip-progress progress').get_attribute('value') == '1')
        button('Finalizar viaje').click()
        wait.until(lambda d: d.find_elements(By.XPATH, "//*[@role='alertdialog']//button[normalize-space()='Finalizar viaje']"))[0].click()
        heading('Mis viajes')
    driver.get(args.url + '/auditoria/eventos')
    heading('Acceso restringido')
    logout()
    sign_in('auditor')
    heading('Auditoría de decisiones')
    button('Aplicar filtros').click()
    wait.until(lambda d: 'Registro regulatorio' in d.find_element(By.TAG_NAME, 'body').text)
    if driver.find_elements(By.CSS_SELECTOR, '.table-scroll tbody tr'):
        button('Ver registro').click()
        wait.until(lambda d: 'Cadena causal' in d.find_element(By.TAG_NAME, 'body').text)
    driver.save_screenshot(str(output / '03-auditoria-metropolitan.png'))
    roles = {'ciudadano': 'Planificar ruta', 'auditor': 'Auditoría de decisiones'}
    for handle, label in (
        ('conductor', 'Mi servicio'), ('trafico', 'Centro de tráfico'), ('proveedor', 'Mi flota'),
        ('autoridad', 'Indicadores de movilidad'), ('analista', 'Indicadores de movilidad'),
        ('finanzas', 'Conciliación de pagos'), ('admin', 'Administración del sistema'),
    ):
        logout()
        sign_in(handle)
        heading(label)
        assert driver.find_element(By.CSS_SELECTOR, '.topbar').value_of_css_property('background-color') in (
            'rgba(18, 35, 72, 1)', 'rgb(18, 35, 72)',
        )
        roles[handle] = label
        if handle == 'analista':
            wait.until(lambda d: 'Serie temporal de la red' in d.find_element(By.TAG_NAME, 'body').text)
            driver.find_element(By.XPATH, "//label[contains(normalize-space(.),'Comparar con el período anterior')]/input").click()
            wait.until(lambda d: 'Pasos, actual / anterior' in d.find_element(By.TAG_NAME, 'body').text)
    for handle, path, title in (
        ('ciudadano','/app/perfil','Perfil y privacidad'),
        ('ciudadano','/app/pagos/recargar','Recargar saldo'),
        ('proveedor','/proveedor/flota/registrar','Registrar vehículo'),
    ):
        logout()
        sign_in(handle)
        wait.until(lambda d:d.find_elements(By.CSS_SELECTOR,'.account-button'))
        driver.get(args.url+path)
        heading(title)
        for width in (1440,768,360):
            driver.execute_cdp_cmd('Emulation.setDeviceMetricsOverride', {'width':width,'height':1000,'deviceScaleFactor':1,'mobile':False})
            assert driver.execute_script('return document.documentElement.scrollWidth <= innerWidth+1'),(title,width)
        driver.execute_cdp_cmd('Emulation.clearDeviceMetricsOverride', {})
    contrasts = {
        'white_blue': round(contrast('ffffff', '2563eb'), 2),
        'navy_amber': round(contrast('172554', 'f59e0b'), 2),
        'secondary_white': round(contrast('475569', 'ffffff'), 2),
    }
    assert min(contrasts.values()) >= 4.5
    print(json.dumps({'result': 'passed', 'viewport_widths': viewports, 'contrast_ratios': contrasts, 'roles': roles, 'evidence': str(output)}))
finally:
    driver.quit()
