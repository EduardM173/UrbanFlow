# Trazabilidad de los cuatro MVP

Las ponderaciones de la consigna son acumulativas. El MVP 1 corresponde al 60 %, el MVP 2 al 70 %, el MVP 3 al 80 % y el MVP 4 al 100 %. El estado de resultados observados y las dependencias se actualizan en [Estado para el informe](ESTADO_INFORME.md).

| Requisito | Flujo | Servicio y pantalla | Criterio y evidencia automatizada |
|---|---|---|---|
| RF-I | F01 | Rutas · /app/mapa | AC-01. Red conectada, combinación de cuatro modos, rutas por tres criterios y validación de paradas. UX-03, UX-04. |
| RF-II | F02 | Telemetría, Gateway · /app/mapa y /trafico/centro | AC-02. Bus y metro, duplicado, desordenado, última posición y llegada. UX-10. |
| RF-III | F03 | Rutas, Pagos, emulador · /app/mapa | AC-03. Dos envíos de inicio, una reserva de fondos y estado activo. UX-05. |
| RF-III | F04 | Rutas, Pagos, lector · /app/viajes | AC-03 y AC-13. Validación QR/NFC/app, liquidación, recibo e idempotencia. UX-05 y UX-12. |
| RF-II, IV, VI | F05 | Rutas, Telemetría y Avisos · /conductor/servicio | AC-02 y AC-08. Servicio asignado, ruta operativa versionada y acuse. UX-10. |
| RF-IV, CA-A | F06 | Tráfico y controlador local · /trafico/centro | AC-04 y AC-05. Retraso, emergencia, timeout, bytes efectivos y estado confirmado. UX-10. |
| RF-V, RF-III | F07 | Flota, Rutas y emulador · /app/movilidad | AC-06. Conflicto por unidad, confirmación de dispositivo y devolución. UX-06. |
| RF-V | F08 | Flota · /proveedor/flota | AC-06 y AC-12. Daño, estado de mantenimiento y aislamiento entre organizaciones. UX-06. |
| RF-VI, CA-C | F09 | Predicción · /trafico/centro | AC-07. Horizonte, calidad, corte temporal y fuente. UX-10. |
| RF-VI, RNF-3, CA-B | F10 | Predicción, Rutas, Auditoría · /conductor/servicio y /auditoria/eventos | AC-08. Versión aplicada, tiempo y caso sin alternativa. UX-10. |
| RF-VII | F11 | Notificaciones · /avisos y /conductor/servicio | AC-09. Aviso dirigido y acuse. Web Push exige claves y navegador compatibles. UX-12. |
| RF-VIII | F12 | Analítica · /municipal/indicadores | AC-10. Métricas derivadas de observaciones y filtro de tiempo, corredor y modo. UX-09. |
| RF-III, CA-B | F13 | Pagos · /municipal/tarifas | AC-11. Lanzamiento de nueva tarifa, versión anterior durante viaje y registro en auditoría. UX-07. |
| CA-B | F14 | Auditoría · /auditoria/eventos | AC-11, AC-12 y AC-14. Integridad, exportación y rechazo de acceso indebido. UX-09. |
| RNF-4 | F15 | Rutas y notificaciones · /app/viajes | AC-13. Rechazo de escritura tardía y separación de cierre y cobro. UX-12. |
| RF-III | F16 | Pagos y emulador · /finanzas/conciliacion | AC-03 y AC-13. Confirmación financiera comprobada y recuperación segura. UX-05. |
| Acceso | F17 | Identidad, Gateway · /ingresar y /admin/configuracion | AC-12. Sesiones, permisos, organizaciones y acceso a integraciones. UX-02. |
| RNF-1 | Transversal | Gateway, Telemetría, Broker, Analítica | AC-15. Medición con scripts/load.ps1. |
| RNF-2 | Transversal | Broker, bases y servicios | AC-14 y AC-16. Prueba de reinicio y despliegue propuesto. |
| CA-C, documentación | Transversal | Manual, datos y arquitectura | AC-17. Diagramas, portada, ADR, fuentes, repositorio y limitaciones. |

## Matriz de formularios

| Pantalla | Datos y revisión | Recuperación que debe comprobarse |
|---|---|---|
| Inicio y registro | Correo, contraseña, nombre de ciudadanía | Campos con error, foco al resumen y sesión recuperada por cookie. |
| Planificador | Paradas, hora, criterio y modos, mapa y alternativa por lista | Ruta imposible, reintento y recotización, mantener preferencias en edición. |
| Viaje | Revisión de tarifa, reserva máxima, consentimiento opcional, tramo y canal | Estados pendiente, activo, cierre y conciliación independientes. |
| Flota compartida | Filtro por modo, vehículo y estación, revisión de reserva y estación de devolución | Conflicto, vencimiento y confirmación de dispositivo. |
| Daño y mantenimiento | Unidad seleccionada, categoría, detalle y motivo | Revisión de seguridad, descarte de borrador y permisos por organización. |
| Conducción y tráfico | Asignación, incidencias, acuse, filtros de vehículos, pausa de automatización con motivo | Operación segura, estados versionados, timeout y confirmación del emulador. |
| Tarifas | Montos BOB, ventana, vigencia, versión base y motivo | Previa, borrador, revisión explícita, conflicto y nueva referencia. |
| Indicadores | Fechas, corredor y modo, fuente y cobertura | Período válido, ausencia de datos y descarga de agregados. |
| Auditoría | Trimestre o fechas, tipo y referencias, detalle y cadena | Paginación, reconciliación y exportación JSON con filtros y prueba de integridad. |
| Conciliación | Operación y motivo, evidencia de entidad simulada | Contrasta referencia e importe antes de guardar el resultado. |
| Administración | Perfil, correo, contraseña inicial, rol y organización | Aprovisionamiento, estado de cuenta y revocación de sesión. |

## Cobertura de accesibilidad

La verificación visual usa tamaños 360, 768, 1280 y 1440 px y el mapa con una alternativa por lista. La prueba automatizada comprueba contraste de tres pares de color, foco del resumen y acceso directo por un rol no autorizado. La cobertura completa de WCAG 2.2 AA requiere una revisión adicional de controles, foco y navegación. [WCAG 2.2](https://www.w3.org/TR/WCAG22/)
