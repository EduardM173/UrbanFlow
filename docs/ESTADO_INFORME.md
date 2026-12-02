# Estado para el informe

**1 de diciembre de 2026, hora de Bolivia** · [Repositorio UrbanFlow](https://github.com/EduardM173/UrbanFlow)

Se comprobó el arranque con volúmenes nuevos. Los procesos son Gateway, identidad, rutas, telemetría, pagos, tráfico, movilidad compartida, predicción, notificaciones y auditoría/analítica. La web usa React 19, Vite 7, Socket.IO y Metropolitan. El backend usa Node 24.12.0, NestJS 11.1.11 con Express y Prisma 6.19.0. Los motores son PostgreSQL 16.11, TimescaleDB 2.23.1 sobre PostgreSQL 16, Neo4j 5.26.18 y Redpanda 26.3.1. El gateway se publica por el puerto local 4173 y los motores permanecen en la red de Compose.

CHUNO se ubicó en el directorio vecino «1er Hackaton». Se aplicó el patrón de servicios empaquetados con Compose, con código, contratos y cuentas propios. NestJS con Express y Metropolitan sustituyen las hipótesis iniciales de stack y estilo. La llegada observada se registra con GPS y geocerca. La ETA posterior se identifica como estimación.

## Evidencia de laboratorio

| Hito | Resultado observado | Evidencia |
|---|---|---|
| MVP 1 | Cinco alternativas en la consulta de aceptación. La combinación bus, metro, scooter y caminata tomó 29 minutos estimados y 137 g CO₂. GPS de bus y metro deduplicado. El recibo consolidó QR, NFC, app y dispositivo por Bs 8,00, con cargo único. | [Aceptación](evidencias/aceptacion.txt) |
| MVP 2 | Umbral estricto de 300 s. Orden y respuesta de laboratorio de 128 y 136 bytes, timeout registrado. Una reserva ganó la carrera; el candado pasó por estado incierto, se reconcilió y confirmó la devolución. Una incidencia dejó la unidad en mantenimiento. | [Aceptación](evidencias/aceptacion.txt) |
| MVP 3 | Regresión reg-v1-6c2d4aac9afb sobre 959 muestras de entrenamiento y 240 de evaluación. MAE 0,0230 frente a 0,2328 del promedio base. Desvío automático aplicado en 434 ms; aviso al conductor y al viajero afectado. El otro viajero quedó fuera del envío. La proyección inicial mostró dos llegadas y ocupación media de 48,5 personas. | [Aceptación](evidencias/aceptacion.txt) |
| MVP 4 | Viaje activo con tarifa v1 y cotización posterior con v2. Exportación de ocho registros con cadena íntegra. Reconciliación de dos decisiones/publicaciones sin faltantes. La prueba negó el cruce de viaje/organización y la edición de auditoría desde API. | [Aceptación](evidencias/aceptacion.txt) |
| Recuperación | Con Redpanda detenido se confirmó la escritura GPS. Después del arranque, Analítica materializó exactamente una proyección pese a reenviar la misma observación. El caso automático sin camino alternativo se registró y auditó. | [Recuperación](evidencias/recuperacion.txt) |
| Rendimiento | Muestra inicial: 600 observaciones, 146,2 eventos/s proyectados, p95 integral 290 ms. Muestra de 39,19 s: 4.800 observaciones, 152,2/s aceptadas y 122,5/s proyectadas, p95 integral 6.655 ms. Cero errores y cero rezago final en ambas. | [Muestra inicial](evidencias/carga.txt) · [Medición de 39 s](evidencias/carga-sostenida.txt) |
| Navegador | Inicio y navegación de nueve roles, anchos 360/768/1280/1440 px, mapa con lista, validación y foco del resumen, error de red sin perder la selección, directos denegados y detalle de auditoría. Contrastes comprobados de 5,17:1, 6,84:1 y 7,58:1. | [Selenium](evidencias/navegador.txt) · [Captura del planificador](evidencias/02-planificador-1440.png) |
| Cancelación y privacidad | Al detener el emulador financiero, el viaje cerró en pago pendiente. Al restaurarlo, la reserva quedó liberada sin cargos. La tabla de ubicación temporal quedó sin filas y la API rechazó escritura tardía con 409. | [Cancelación](evidencias/cancelacion.txt) · [Aceptación](evidencias/aceptacion.txt) |
| Web Push | Chrome creó una suscripción temporal con claves VAPID de laboratorio. El proveedor confirmó la recepción del aviso dirigido. La notificación de escritorio no apareció en Chrome sin interfaz durante la prueba. | [Web Push](evidencias/push.txt) |
| Operación posterior | Serie temporal consultada por hora y comparación con el período previo. El daño de un scooter en uso generó aviso al titular sin bloqueo remoto durante la marcha. La reparación cerró el reporte y devolvió la unidad a disponibilidad. El emulador GPS externo transmitió observaciones que generaron llegadas. | [Operaciones](evidencias/operaciones.txt) · [GPS externo](evidencias/gps.txt) |

El punto de entrada de carga confirma una escritura e idempotencia por observación. La tasa solicitada representa la presión teórica del generador. No se alcanzaron 50.000 eventos/s. Para evaluar producción se requiere usar más fuentes concurrentes, ingestión y proyección por lotes, capacidad representativa y una prueba prolongada. El ejercicio acredita recuperación tras una caída controlada. La arquitectura define el diseño propuesto para el objetivo de 99,95 %. La consulta OpenAPI devolvió la versión 3.1.0 y los 19 endpoints de Rutas. PostgreSQL rechazó una operación UPDATE de prueba sobre el registro regulatorio mediante el trigger append-only.

## Dependencias y alcance pendiente

- Histórico de diez años y perfil NTCIP/4G municipal sin acceso suministrado. El laboratorio usa datos sintéticos reproducibles, un adaptador S3 con acceso autorizado opcional y un controlador local con contrato de tamaño y respuesta.
- NFC, finanzas y candados usan emuladores. Los acuerdos de retención, factores de CO₂ y políticas tarifarias requieren validación del municipio.
- La aceptación verificó segmentación, bandeja, acuse humano y recepción por el proveedor Web Push. Las claves VAPID del laboratorio se mantienen en el entorno local. Para publicar se requieren claves y dominio adecuados.
- La auditoría aplica un trigger append-only y hashes encadenados. El despliegue regulatorio requiere un anclaje de evidencia fuera de la base local.
- El catálogo admite carpooling como modo y filtro. La red de laboratorio carece de proveedores y recorridos de carpooling. La carátula conserva pendientes los datos reales del equipo.
- En UX, Selenium cubre paleta y contrastes seleccionados, perfiles y guardas, tamaños, formulario de ruta, recuperación ante un fallo de red, detalle de auditoría y foco del resumen. Los demás recorridos tienen evidencia de API, sin una revisión integral de WCAG ni una prueba visual de cada combinación de estados.

[Trazabilidad](TRAZABILIDAD.md) · [Arquitectura](ARQUITECTURA.md) · [Datos históricos y privacidad](DATOS.md) · [Manual local](../README.md)

**Corrección del mapa base.** El planificador usa un fondo esquemático local. Brave verificó el cálculo público y el trazado de rutas sin solicitar mosaicos externos. [Prueba](evidencias/mapa-local-brave.txt) · [Captura actual](evidencias/04-mapa-esquematico.png)

**Rediseño Metropolitan.** Se incorporaron los recursos de marca proporcionados y una navegación compartida por los nueve perfiles. Brave verificó el acceso, la búsqueda con parada intermedia, la validación de un tramo y el cierre del viaje. El seguimiento se basa en el itinerario, las validaciones y la telemetría disponible. [Inicio de sesión](evidencias/01-login-metropolitan.png) · [Planificador](evidencias/02-planificador-1440.png) · [Viaje en curso](evidencias/05-viaje-en-curso.png)

## Pantallas Metropolitan 04–07 (2026-12-01)

- Billetera: saldo disponible y reservado, resumen del viaje, acceso a los canales NFC/QR/app, historial tabular y descarga de recibos. Los canales abren el viaje donde se genera/valida la credencial real. Recargas explícitamente no disponibles: no existe endpoint de recarga en el laboratorio.
- Movilidad: búsqueda por estación/unidad, filtros de tipo, lista seleccionable, mapa con unidades ubicadas en su estación, detalle con batería/estado/proveedor y flujo existente de reserva, desbloqueo y devolución.
- Conductor: cabecera del servicio, próxima parada, observación GPS/ETA cuando hay señal fresca, ruta versionada, mapa y avisos con acuse.
- Tráfico: indicadores calculados desde API, mapa operativo, filtro de modo, prioridad semafórica con detalle/cancelación, pronósticos y decisiones de desvío.
- Se conserva BOB y el mapa esquemático local. Los valores y estados de las imágenes de referencia no se fabrican en las pantallas.
- Verificación: build TypeScript/Vite aprobado; `tests/metropolitan_screens.py` aprobado para ciudadanía, conductor y tráfico a 1600/768/360 px, sin desbordamiento horizontal ni errores visibles. Capturas `04-billetera.png` a `07-trafico.png` en esta carpeta de evidencias.

## Pantallas Metropolitan 08–11 (2026-12-01)

- Flota: indicadores derivados del inventario de la organización; búsqueda, tipo, estado y limpieza de filtros; tabla con batería/ubicación y detalle de unidad. Conserva reporte de daños, mantenimiento y operaciones de reserva/uso existentes.
- Municipal: filtros compactos, indicadores de laboratorio, curva temporal, barras por corredor, mapa esquemático y pronósticos a 30 minutos desde prediction/forecasts con fecha de cálculo visible. Comparación histórica y exportación conservadas. La ocupación se expresa en personas porque esa es la unidad del servicio actual.
- Tarifas: catálogo seleccionable de versiones, búsqueda/estado, detalle de reglas y descuento, creación de versión desde valores existentes y formulario con vista previa, borrador y publicación. Los viajes activos mantienen su versión.
- Auditoría: barra de filtros, resumen de registros/integridad, tabla junto al detalle de evidencia, cadena causal, verificación/conciliación y exportación con confirmación.
- Validación: build TypeScript/Vite aprobado; tests/metropolitan_admin_screens.py aprobado para proveedor, autoridad y auditor a 1600/768/360 px. Prueba filtros de flota, generación de exportaciones de indicadores/evidencia en memoria y verificación regulatoria; sin errores visibles ni desbordamiento horizontal. Las exportaciones no crean archivos de descarga durante la prueba.
- Capturas: docs/evidencias/08-flota.png, 09-dashboard.png, 10-tarifas.png y 11-auditoria.png. Los importes BOB y los registros corresponden al laboratorio, no a las cifras ilustrativas de las referencias.

## Corrección de movilidad y pantallas 13, 17, 18 (2026-12-01)

- Movilidad: lista, mapa y detalle derivan de la misma flota vigente y los mismos filtros. Se muestran unidades disponibles con batería suficiente; selección destacada, ilustraciones SVG locales de bicicleta/scooter, agrupación por estación y selección desde el mapa. No se inventan GPS ni fechas de observación.
- Reserva desde la pantalla: revisar cotiza un recorrido compartido; confirmar crea el viaje con reserva de fondos y luego reserva la unidad. Con viaje activo se exige un tramo pendiente compatible. Se informa el precio al cotizar, no se inventa una tarifa desde el catálogo topológico.
- Mi reserva contiene solo estados abiertos; cancelación, desbloqueo, consulta de estado y devolución usan el servidor. La devolución se dirige a la estación autorizada. Reservas finalizadas quedan en historial separado.
- La red compartida permite ida y vuelta en los corredores de bicicleta y scooter; corrige unidades que quedaban disponibles pero sin recorrido al llegar a la estación terminal.
- Pantalla 13: encabezado y formulario separados, mapa amplio, tres columnas de modos en escritorio, selector por mapa y parada intermedia desplegable. Se conserva la búsqueda funcional y las alternativas.
- Pantalla 17: ruta /app/movilidad/danos?vehicle=ID, acceso para unidades utilizadas por la persona, contexto del vehículo, tipo/descripcion/seguridad, imagen opcional PNG/JPEG de hasta 64 KB, validación del formato y firma en servidor, evidencia persistida con el reporte y visible para el proveedor. No se habilitan reportes de unidades ajenas sin uso.
- Pantalla 18: editor separado del catálogo mediante Nueva versión o Crear versión a partir de esta; formulario y revisión lado a lado, valores actuales/propuestos y diferencia calculada por servidor. Publicar sigue requiriendo borrador, revisión y confirmación, con permiso tariff.publish. Se mantiene el modelo vigente de cobro compartido por tramo y BOB.
- Prueba tests/shared_flow_ui.py: cuenta nueva de laboratorio, reserva -> desbloqueo -> devolución -> tramo DEVICE verificado -> cierre; reporte estructurado con PNG; búsqueda de rutas; revisión de tarifa sin publicar. Aprobada también en el sentido de vuelta tras añadir las conexiones inversas. Capturas y comprobación de ausencia de desbordamiento a 1600/768/360. Revisión final adicional confirmó ausencia de importes NaN tras el ajuste de precio previo a cotizar.
- Evidencias: 05-movilidad-corregida.png, 13-planificar-ruta.png, 17-reportar-danos.png, 18-crear-tarifa.png. Los pequeños registros de cuentas/viajes/reportes generados por las pruebas permanecen en la base de laboratorio para conservar trazabilidad; no se borraron registros del usuario ni volúmenes Docker.


## Cierre de verificación de los cuatro MVP

Consulta [VERIFICACION_FINAL_MVP.md](VERIFICACION_FINAL_MVP.md) y [GUION_DEMO.md](GUION_DEMO.md). La integración posterior incorpora recargas de laboratorio y registro/verificación de vehículos: las notas anteriores sobre ausencia de recargas describen la etapa previa. La aceptación integral se repitió con las nuevas funciones y volvió a pasar; también se comprobaron idempotencia y conciliación de recargas, verificación del dispositivo y aislamiento de organizaciones.

## Recibos PDF (2026-12-01)

Mis viajes y Pagos descargan un PDF real mediante Descargar PDF. Contiene marca UrbanFlow, referencia corta, fechas, estado legible, tarifa, tramos validados y total BOB. Los canales se traducen a Código QR, Tarjeta NFC, Validación en la app y Dispositivo del vehículo. No se imprimen el JSON ni UUID de transacciones. Se usan los nombres de paradas cuando el registro conserva un enlace identificable; los registros antiguos sin esa información muestran Tramo de transporte validado.

El generador usa fuentes estándar PDF con codificación WinAnsi para preservar tildes, referencias cruzadas por bytes y salto de página para listas largas, sin dependencias nuevas. tests/receipt_pdf.py comprobó descarga desde ambas pantallas; pypdf abrió los archivos en modo estricto y confirmó texto, total de Bs 2,95 e igualdad de ambos recibos. Poppler generó la vista y se inspeccionó visualmente la página. Ejemplo de laboratorio: output/pdf/recibo-viaje.pdf; vista: output/pdf/recibo-vista.png. Los archivos temporales duplicados se eliminaron. El documento se identifica como comprobante de laboratorio sin valor fiscal.
