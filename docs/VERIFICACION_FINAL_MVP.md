# Verificación final de los cuatro MVP

Fecha: 1 de diciembre de 2026, hora de Bolivia.

Se ejecutó la aceptación desde datos iniciales en el proyecto temporal `urbanflow-finalcheck`, separado de los volúmenes de trabajo. La aplicación probada incorporaba los cambios de movilidad, ruta, daños, tarifas y la integración del nuevo panel de administración remoto. Las cifras de esta página son resultados observados del laboratorio.

| MVP de la consigna | Verificación y resultado |
|---|---|
| 1 · Rutas, rastreo y pago unificado | Cinco alternativas; recorrido bus/metro/scooter/caminata de 29 min estimados. GPS y llegadas, deduplicación y eventos fuera de orden. Un recibo de Bs 8,00 reunió QR/NFC/dispositivo/app sin cargo duplicado. Conciliación financiera y bloqueo de ubicación después del cierre aprobados. |
| 2 · Semáforos y movilidad compartida | El retraso de 300 s no solicita prioridad; 301 s sí. Emergencia sin credencial rechazada. Solicitud/respuesta de 128/136 bytes y timeout confirmado. Una reserva gana la concurrencia; estado incierto reconciliado; devolución confirmada; daño aplicado. |
| 3 · Predicción, avisos y analítica | Modelo entrenado con 959 muestras y evaluado con 240: MAE 0,0230 frente a baseline 0,2328 en datos sintéticos. Desvío aplicado en 436 ms y caso sin alternativa registrado. Avisos al conductor y usuario afectado; usuario ajeno excluido. Indicadores con cobertura y ocupación consultados. Web Push: proveedor confirmó recepción. |
| 4 · Auditoría regulatoria | Viaje activo conserva tarifa v1 al publicar v2. Exportación de 11 registros con cadena válida y conciliación de 2 decisiones/publicaciones sin faltantes. Edición por API rechazada; PostgreSQL rechazó UPDATE mediante trigger append-only. |

## Evidencias de esta ejecución

- [Aceptación integral](evidencias/aceptacion-final.txt): termina en `result: passed`.
- [Navegador](evidencias/navegador-final.txt): nueve perfiles, anchos 1440/1280/768/360; validación de formularios, búsqueda, fallo de red sin perder datos, inicio/cierre de viaje, control de acceso, auditoría y comparación histórica.
- [Recuperación](evidencias/recuperacion-final.txt): escritura con broker detenido, proyección recuperada exactamente una vez, caso sin alternativa e integridad.
- [Web Push](evidencias/push-final.txt): `SENT_TO_PROVIDER`; la notificación de escritorio no se observó en Chrome sin interfaz. El primer intento de suscripción agotó su espera; el segundo confirmó suscripción y entrega. La prueba ahora informa en qué etapa agota el tiempo.
- [Inmutabilidad en base de datos](evidencias/inmutabilidad-final.txt).
- [Capturas de la revisión final](evidencias/final-ui/).
- Pruebas unitarias: 5 aprobadas, 0 fallidas.
- `tests/shared_flow_ui.py`: reserva, desbloqueo, devolución, acreditación DEVICE y cierre; reporte con imagen; búsqueda; revisión de tarifa sin publicación. Aprobado antes de la aceptación integral.

## Límites que deben explicarse al presentar

Los semáforos, lector NFC, candados y entidad financiera son adaptadores de laboratorio; no constituyen integración con equipos municipales ni dinero real. La red y el histórico de entrenamiento son sintéticos. Los mapas son esquemáticos locales. La entrega Web Push fue confirmada por el proveedor, no visualmente como notificación de escritorio.

La medición previa sostenida fue de 122,5 eventos/s proyectados durante 39,19 s. No se demostraron 50.000 eventos/s, operación con diez años de datos municipales ni disponibilidad de producción del 99,95 %. Estas condiciones siguen como objetivos de arquitectura, no como resultados alcanzados. Las recargas de laboratorio se incorporaron en la integración final y se verificaron adicionalmente; no procesan dinero real.

## Conservación del entorno

Se detuvo el entorno de trabajo mientras corría el laboratorio temporal para limitar memoria. Se retiraron únicamente los cinco volúmenes creados para `urbanflow-finalcheck`, sus contenedores y su red. Se conserva el entorno `urbanflow-acceptance` con sus datos y se restauró la aplicación en el puerto 4173. Los registros detallados permanecen en esta carpeta de evidencias.

## Integración final de cambios concurrentes

Se integraron las actualizaciones remotas del panel administrativo y de movilidad, conservando las tarjetas con batería y el mapa especializado. Se mantuvo la cotización del servidor y el flujo verificado de reserva; no se adoptó una tarifa por minuto calculada artificialmente desde un precio por tramo. Después de la integración, [movilidad-final.txt](evidencias/movilidad-final.txt) volvió a confirmar reserva, desbloqueo, devolución, acreditación DEVICE, cierre, reporte con imagen, búsqueda y revisión tarifaria, con comprobaciones a 1600/768/360. La última corrección visual conserva el fondo esquemático local del mapa.

## Aceptación repetida sobre la integración de recargas y registro

La versión de aplicación ad16595 integra también las recargas, el registro de vehículos y el perfil ciudadano. Se resolvieron marcadores de conflicto que venían en citizen.tsx de la actualización remota y se compiló la aplicación completa. [aceptacion-final-integrada.txt](evidencias/aceptacion-final-integrada.txt) confirma nuevamente todos los casos AC-01 a AC-13: desvío en 470 ms, cargo único de Bs 8,00, cuatro canales de validación, auditoría íntegra y conciliación sin faltantes.

[recargas-registro-final.txt](evidencias/recargas-registro-final.txt) confirma recarga idempotente, recarga incierta acreditada una sola vez después de consultar, rechazo de importe inválido, registro pendiente de verificación, activación solo después de confirmar el dispositivo, rechazo entre organizaciones y rechazo de código duplicado. Prueba reutilizable: tests/topup-registration.mjs.

La revisión [navegador-final-integrado.txt](evidencias/navegador-final-integrado.txt) pasó sobre esa misma integración: nueve perfiles, cuatro tamaños de pantalla, flujo de viaje y auditoría, más acceso y ausencia de desbordamiento en perfil ciudadano, recarga y registro de vehículos. La primera ejecución de esos tres accesos adicionales detectó una carrera en el propio test (navegaba antes de completar el login); el test espera ahora la sesión visible y volvió a pasar. No se publicó una tarifa durante la prueba visual.
