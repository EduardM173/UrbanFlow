# UrbanFlow

UrbanFlow es un laboratorio de movilidad urbana con cuatro recorridos de aceptación. La red, las cuentas, las tarifas y las operaciones financieras son sintéticas. El sitio usa Metropolitan, con interfaces en español por rol.

## Arranque local en Windows

Ejecuta los comandos desde el directorio del proyecto con Docker Desktop activo. Node 24.12.0 y npm 11.6.2 vienen en la imagen. No se requiere instalar dependencias en Windows.

    Copy-Item .env.example .env
    .\scripts\start.ps1
    .\scripts\seed.ps1

Si ya existe un archivo .env, conserva sus valores. Abre [UrbanFlow](http://localhost:4173/app/mapa) o [inicio de sesión](http://localhost:4173/ingresar). Para detener los contenedores y conservar sus datos ejecuta:

    .\scripts\stop.ps1

Compose publica únicamente el gateway en 127.0.0.1:4173. Puedes cambiar UF_WEB_PORT si ese puerto está ocupado. Los servicios HTTP escuchan en 3000 dentro de la red. PostgreSQL y TimescaleDB usan 5432 en sus respectivos contenedores, Neo4j usa 7687 y Redpanda usa 9092. Los motores conservan datos en volúmenes propios. [Definición de Compose](docker-compose.yml)

## Cuentas de laboratorio

Contraseña inicial compartida de laboratorio, salvo que se cambie antes de sembrar identidad: **UrbanFlow!2026**.

| Rol | Correo | Inicio |
|---|---|---|
| Ciudadanía | ciudadano@urbanflow.test | /app/mapa |
| Ciudadanía, cuenta de contraste | viajero@urbanflow.test | /app/mapa |
| Conducción | conductor@urbanflow.test | /conductor/servicio |
| Centro de tráfico | trafico@urbanflow.test | /trafico/centro |
| Proveedor Velo Ciudad | proveedor@urbanflow.test | /proveedor/flota |
| Proveedor Bici Sierra | proveedor2@urbanflow.test | /proveedor/flota |
| Autoridad con permiso de publicación | autoridad@urbanflow.test | /municipal/indicadores |
| Autoridad con acceso de consulta | autoridad2@urbanflow.test | /municipal/indicadores |
| Analista | analista@urbanflow.test | /municipal/indicadores |
| Entidad financiera | finanzas@urbanflow.test | /finanzas/conciliacion |
| Auditoría | auditor@urbanflow.test | /auditoria/eventos |
| Administración | admin@urbanflow.test | /admin/configuracion |

## Demostración y pruebas

- Ejecuta las pruebas unitarias con .\scripts\test.ps1. La suite de aceptación, .\scripts\demo.ps1, consume parte de los datos iniciales del laboratorio. Para repetirla con semillas iniciales, levanta un proyecto Compose nuevo y asigna un puerto libre a UF_WEB_PORT. Ejecuta docker compose -p urbanflow-demo2 exec -T web npm run integration. Los volúmenes del primer proyecto se conservan.
- En el mapa esquemático local, calcula Estación Central → Centro Cívico. Compara por tiempo, costo o CO₂ y selecciona bus, metro, scooter y caminata. Confirma la reserva de saldo. Usa el conductor para iniciar el servicio y consulta el centro de tráfico para observar los estados de laboratorio. La capa base se dibuja en el navegador y funciona sin un proveedor de mosaicos.
- Para transmitir un recorrido GPS sintético durante 24 segundos ejecuta docker compose exec -T web node emulators/gps.mjs 24. Para los eventos de llegada, inicia antes el servicio de bus asignado al conductor.
- Para QR y NFC, solicita una credencial temporal en «Mis viajes». Invoca el lector externo con la modalidad, punto y valor devueltos. Por ejemplo, docker compose exec -T web node emulators/reader.mjs QR central CREDENCIAL. NFC utiliza el mismo contrato y un lector emulado. La credencial se usa en el punto indicado y expira.
- Devuelve o cancela la unidad antes de cerrar. Conciliación permite consultar el resultado del emulador financiero. La UI muestra el recibo de los cargos confirmados.
- Autoridad publica versiones después de revisar una simulación. Auditoría verifica la cadena, concilia decisiones con publicaciones y exporta JSON del trimestre.
- La carga configurable usa .\scripts\load.ps1 -Count 600 -OfferedRate 50001. La tasa solicitada es presión de entrada al generador. El resultado incluye la tasa efectivamente procesada, errores y demora de proyección.
- La prueba visual reutiliza el Selenium compartido. Ejecuta & "$env:USERPROFILE\.codex\tools\selenium-env\Scripts\python.exe" tests\browser.py. Puedes pasar --driver con la ruta a un ChromeDriver compatible.

## Contratos e informe

- [Arquitectura, carátula y decisiones](docs/ARQUITECTURA.md)
- [Matriz de aceptación y verificación](docs/TRAZABILIDAD.md)
- [Estado para el informe](docs/ESTADO_INFORME.md)
- [Datos históricos y privacidad](docs/DATOS.md)
- [Repositorio UrbanFlow](https://github.com/EduardM173/UrbanFlow)

OpenAPI de cada servicio está disponible en /api/v1/{servicio}/openapi. El contrato de eventos versionados vive en [packages/contracts](packages/contracts/index.ts). La predicción consume un fixture reproducible por defecto. Configura UF_S3_BUCKET, UF_S3_KEY y el acceso de lectura estándar del AWS SDK para usar un histórico autorizado compatible con el esquema de [datos](docs/DATOS.md). Web Push usa las variables UF_VAPID_PUBLIC, UF_VAPID_PRIVATE y UF_VAPID_SUBJECT.

La pasarela financiera, el lector NFC, el candado y el controlador usan simuladores aislados. El adaptador semafórico interpreta únicamente mensajes del laboratorio y limita a 256 bytes la solicitud y la respuesta. La operación sobre NTCIP y 4G municipal, las pruebas con dinero, las autorizaciones del histórico y el despliegue AWS requieren sus dependencias externas.

## Entrega y demostración

- [Verificación final de los cuatro MVP](docs/VERIFICACION_FINAL_MVP.md)
- [Guion de demostración por perfiles](docs/GUION_DEMO.md)
