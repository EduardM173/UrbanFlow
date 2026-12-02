# Histórico, pronóstico y datos personales

## Data lake municipal

El diseño prevé recibir diez años de histórico autorizado desde S3. Raw retiene eventos operativos permitidos con metadatos de ingestión y checksum. Curated normaliza unidades, UTC, calidad y claves. Analytics guarda proyecciones y variables de modelo reproducibles. El catálogo identifica versión de esquema, fuente, clasificación, propietario, cobertura y linaje, con permisos separados para ingestión, curación, ciencia de datos y consulta. El rol de predicción necesita lectura del prefijo de variables y de la versión autorizada. El rol de analítica trabaja con agregados. Configurar cifrado con KMS, bloqueo de acceso público, registro de accesos, versionado y política de ciclo de vida acordada con el municipio.

| Dataset | Grano | Campos principales además de fuente y versión |
|---|---|---|
| vehicle_telemetry | Muestra de vehículo | vehicle_id, service_id, modo, lat/lon operacional autorizada, corredor, velocidad km/h, ocupación y UTC |
| stop_arrivals | Paso observado | servicio, parada, horario previsto, hora observada, diferencia segundos, calidad |
| corridor_observations | Corredor/ventana | velocidad, flujo, ocupación, incidencias, cobertura |
| congestion_forecasts | Inferencia | instante, horizonte minutos, valor, calidad, modelo |
| reroute_decisions | Caso | servicio, motivo, versión anterior y posterior, marcas de detección y aplicación, estado |
| fare_versions | Tarifa | ámbito, importes enteros, moneda, vigencia, transición, correlación |
| mobility_usage_aggregates | Ventana/modo/corredor | conteo protegido, duración, distancia estimada, cobertura |
| emissions_aggregates | Ventana/modo/corredor | actividad, factor, escenario, estimación y diferencia en kg CO₂ |
| training_features | Corredor/instante de corte | variables disponibles entonces, objetivo posterior, partición temporal, dataset y versión |

Prefijos propuestos: raw/<dataset>/ingest_date=AAAA-MM-DD, curated/<dataset>/event_date=AAAA-MM-DD, analytics/<dataset>/event_date=AAAA-MM-DD. Reservar Parquet para conjuntos analíticos y curados de gran volumen. El importador local de variables usa NDJSON legible, con límite de 10 MiB para el laboratorio. Valida los campos at, corridor, speed (km/h), occupancy (0 a 1), target (0 a 1) y targetAt (UTC, exactamente 30 minutos después de at). El mecanismo usa AWS SDK GetObject y la cadena estándar de credenciales. Si la fuente se configuró y es inválida, el servicio señala que el modelo no está disponible. [Código de entrenamiento](../services/prediction/model.ts)

## Prueba de predicción y KPIs

El fixture determinista de laboratorio contiene 1.200 observaciones de tres corredores. Separa el primer 80 % por tiempo, excluye muestras de entrenamiento cuya etiqueta cruza la frontera y evalúa con el 20 % posterior. La regresión usa velocidad relativa a 45 km/h y ocupación como fracción. El MAE se compara con el pronóstico constante del promedio de entrenamiento. Los parámetros, la procedencia y el hash del dataset determinan la versión.

El flujo cuenta pasos observados dentro del período. La puntualidad usa llegadas con demora absoluta de hasta 180 segundos. El factor de referencia de auto es 170 g por persona-km por comparación de laboratorio. Para estimar emisiones observadas se usan factores por vehículo de 820 g/km para bus y 470 g/km para metro. Solo hay diferencia estimable si se dispone de distancia positiva y ocupación. El promedio de ocupación se expresa en personas por observación. El panel indica cobertura y ausencia de datos.

## Privacidad

Rutas guarda una posición personal por viaje con consentimiento y valida una versión activa antes de cada escritura. Guardar una nueva muestra reemplaza la anterior. El proceso elimina la proyección temporal con tres minutos de antigüedad y al cerrar o revocar. El outbox, Kafka, auditoría, notificaciones push y el histórico excluyen coordenadas personales. Los recibos conservan modos, importes y canales. El cierre físico y la conciliación tienen estados independientes. En producción se requiere validar borrado de WAL, respaldos y réplicas según el plazo acordado.

El conteo de personas con al menos un viaje iniciado usa una contribución por persona y día UTC. La proyección deduplica con HMAC distinto según el día y publica una única respuesta por día cerrado. Con sensibilidad 1 aplica Laplace de escala 2, epsilon 0,5 diario y delta 0. El valor se redondea y se trunca a cero como posprocesamiento. La publicación reutiliza el valor almacenado para evitar promediar ruido de respuestas sucesivas, y elimina las contribuciones individuales al publicar. Para los 30 días previstos la composición secuencial proporciona epsilon total de hasta 15 para alguien que contribuya cada día. No se admite desglosar este conteo por usuario, corredor o modo. Los indicadores de vehículos se calculan por separado a partir de telemetría operativa. El valor epsilon y el período requieren aprobación de producción. [NIST SP 800-226](https://csrc.nist.gov/pubs/sp/800/226/final)
