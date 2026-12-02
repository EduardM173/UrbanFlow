# Guion de demostración

1. Abre http://127.0.0.1:4173/ingresar. Cuentas y contraseña de laboratorio en [README](../README.md#cuentas-de-laboratorio).
2. Como ciudadanía, abre Planificador de viajes, elige Estación Central y Centro Cívico y busca rutas. Compara tiempo/costo/CO₂, revisa el detalle y confirma el inicio. La reserva de saldo debe verse en Pagos; el viaje aparece en Mi viaje.
3. Para movilidad compartida, abre Movilidad, selecciona una unidad disponible, revisa la estación de devolución y confirma. Si ya hay un viaje activo, la unidad debe coincidir con uno de sus tramos pendientes. Solicita desbloqueo; después bloquea y devuelve en el destino autorizado. Los estados aparecen en Mi reserva. Reportar daños se abre desde una reserva en uso o su historial de devolución.
4. Como conductor, consulta Mi servicio e inicia un servicio programado antes de probar GPS. Si el servicio ya finalizó, conserva ese registro: la aceptación automatizada demuestra el recorrido inicial en un entorno limpio.
5. Para transmitir GPS sintético durante 24 segundos, ejecuta desde el proyecto: `docker compose exec -T web node emulators/gps.mjs 24`. La telemetría sin observaciones nuevas se muestra desactualizada; no equivale a una avería del mapa.
6. Como operador de tráfico, muestra posiciones, prioridades semafóricas y decisiones de desvío. La [aceptación final](evidencias/aceptacion-final.txt) acredita emergencia, retraso >300 s, respuesta, timeout, desvío aplicado y ausencia de alternativa.
7. Como autoridad, muestra Indicadores, comparación histórica y exportación. En Tarifas pulsa Nueva versión: completa motivo, ajusta un importe y calcula la vista previa. Puedes mostrar la diferencia sin guardar ni publicar. La publicación requiere guardar borrador y confirmar; no modifica la tarifa de un viaje ya iniciado.
8. Como auditor, filtra el trimestre, selecciona un evento, muestra antes/después y cadena causal, pulsa Verificar y conciliar y exporta evidencia.
9. Muestra [Verificación final](VERIFICACION_FINAL_MVP.md) para sustentar los cuatro MVP y explicar las integraciones de laboratorio. No presentes las cifras ilustrativas de los mockups como datos reales ni prometas capacidad de producción no medida.

La aceptación integral consume semillas iniciales y cambia estados. No la repitas sobre el entorno de trabajo esperando los mismos importes y unidades: usa un proyecto temporal nuevo como en la verificación final y conserva tus volúmenes actuales.

Para mostrar las funciones integradas al cierre: en Pagos usa Recargar saldo; la recarga es de laboratorio y solo se acredita tras confirmación. El proveedor dispone de Registrar vehículo: el código y el GPS deben ser únicos y la unidad empieza pendiente de verificación. Confirma la señal del dispositivo antes de esperar disponibilidad. Ambas funciones tienen pruebas de API en recargas-registro-final.txt.
