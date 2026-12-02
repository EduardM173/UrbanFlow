# UrbanFlow Technologies Ltda.

**Plataforma inteligente de movilidad urbana**

KATA Arquitectónico · Quinta Hackathon · Tercera evaluación semestral · 1 de diciembre de 2026

Universidad, asignatura y docente pendientes de completar por el equipo. Asistentes pendientes de confirmación por el equipo.

[Repositorio UrbanFlow](https://github.com/EduardM173/UrbanFlow)

UrbanFlow separa la planificación y el seguimiento ciudadano de la operación de buses, la supervisión vial, el pago y la evidencia regulatoria. La reducción urbana de CO₂ del 30 % sigue siendo una meta de la consigna. La estimación local usa la línea base sintética documentada en [Datos](DATOS.md).

## C4 · Contexto

```mermaid
flowchart LR
    personas["Ciudadanía, conductor, tráfico, proveedor, autoridad, analista, finanzas, auditor y administración"]
    gps["GPS y lector de laboratorio"]
    app["UrbanFlow · Plataforma de movilidad urbana"]
    devices["Emulador · candados, entidad financiera y controlador local"]
    s3["Municipio · histórico S3 si se autoriza acceso"]
    push["Proveedor Web Push si se habilita VAPID"]
    personas <-->|Navegador en español| app
    gps -->|Identidad de fuente y validación| app
    app <-->|Comandos y estado| devices
    s3 -->|Observaciones seudonimizadas de corredor| app
    app -->|Aviso sin coordenadas personales| push
```

## C4 · Contenedores y propiedad

```mermaid
flowchart TB
    web["React y Leaflet"] <-->|REST y Socket.IO| gw["Gateway NestJS / Express"]
    subgraph business["Procesos NestJS independientes"]
        I["Identidad"] --- IDB[("uf_identity")]
        R["Rutas y viajes"] --- DBR[("uf_routing")]
        R --- NEO[("Neo4j")]
        T["Telemetría"] --- TS[("uf_telemetry / TimescaleDB")]
        P["Pagos y tarifas"] --- DBP[("uf_payments")]
        C["Tráfico"] --- DBC[("uf_traffic")]
        M["Movilidad compartida"] --- DBM[("uf_mobility")]
        F["Predicción"] --- DBF[("uf_prediction")]
        N["Notificaciones"] --- DBN[("uf_notifications")]
        A["Auditoría y analítica"] --- DBA[("uf_audit")]
    end
    gw --> I & R & T & P & C & M & F & N & A
    I & T & P & C & M & F & N & A & R <--> k["Redpanda · urbanflow.business.v1"]
    k --> gw
    F --> R
    N --> R
    M <--> R
    R --> P
    P & M & C <-->|Confirmación autenticada| em["Emulador persistente / SQLite"]
```

Las bases de PostgreSQL comparten una instancia local y cada proceso usa un rol propietario exclusivo. Los servicios relacionales usan Prisma y consultas parametrizadas para operaciones de infraestructura; telemetría usa pg para la hypertable. Rutas tiene los vértices y tramos navegables en Neo4j. El gateway valida la sesión antes de reenviar operaciones y carece de base de negocio. La aplicación de navegador conserva estado remoto en TanStack Query y vuelve a consultar en reconexión.

## C4 · Componentes del desvío

```mermaid
flowchart LR
    k["Redpanda"] --> input["Consumidor de Predicción"]
    input --> model["Regresión y detección"]
    model --> dyn["Outbox de Predicción"]
    k --> command["Consumidor de anomalías"]
    command --> detail["API de Rutas y Viajes"]
    detail --> neo[("Grafo de caminos para bus")]
    detail --> rout[("Estado versionado + outbox")]
    rout --> publisher["Publicador de Rutas"]
    publisher --> k
    k --> avisos["Proyección de destinatarios + bandeja"]
    k --> aud["Proyección regulatoria encadenada"]
```

## Secuencia de re-enrutamiento

```mermaid
sequenceDiagram
    participant T as Telemetría
    participant K as Redpanda
    participant P as Predicción
    participant R as Rutas y Viajes
    participant G as Neo4j
    participant N as Notificaciones
    participant A as Auditoría
    T->>K: VehiclePositionUpdated desde outbox
    K->>P: Observación activa y reciente
    P->>P: Regresión a 30 min y regla de severidad y calidad
    P->>K: CongestionPredicted y TrafficAnomalyDetected (detectedAt)
    K->>P: Anomalía persistida
    P->>R: Servicio, correlación, versión esperada e ID de decisión
    R->>G: Camino válido de bus excluyendo el corredor y pasando por paradas obligatorias
    alt Alternativa válida
        R->>R: Actualizar ruta operativa y crear outbox en la misma transacción
        R-->>P: Aplicación confirmada y appliedAt
        R->>K: BusRerouted
        K->>A: Antes y después, motivo, tiempo y correlación
        K->>N: Crear avisos y filtrar viajes activos por servicio
        N->>K: NotificationDeliveryUpdated
        N->>K: RerouteAcknowledged tras acción del conductor
        K->>A: Proyectar entrega y acuse
    else No hay alternativa aplicable
        R-->>P: Registrar resultado NO_ALTERNATIVE
        P->>K: RerouteFailed
        K->>N: Aviso de escalamiento a Tráfico
        K->>A: Registrar resultado fallido y motivo
    end
```

La latencia de aplicación se mide como appliedAt menos detectedAt. La prueba del laboratorio registra esa diferencia y verifica la ruta cargada por el conductor. La marca appliedAt se genera inmediatamente antes de confirmar la transacción de Rutas. La entrega y el acuse se registran como hechos posteriores.

## Despliegue AWS propuesto

```mermaid
flowchart TB
    u["Ciudadanía y personal"] --> edge["Route 53 + TLS + WAF + ALB"]
    v["GPS e integraciones"] --> edge
    subgraph aws["VPC privada en tres zonas AWS"]
        edge --> a["ECS · réplicas y escalado de servicios y gateway"]
        a --> k["Redpanda replicado o MSK tras validar compatibilidad"]
        a --> pg["PostgreSQL Multi-AZ · aislamiento por servicio"]
        a --> ts["TimescaleDB en despliegue compatible · réplica y restauración probada"]
        a --> neo["Neo4j en clúster compatible · copias y restauración"]
        a --> ops["CloudWatch / OpenTelemetry, alarmas, Secrets Manager e IAM"]
        k --> ing["Ingestión de eventos autorizados"]
        ia["Adaptadores de red privada redundantes"] --- a
    end
    ia <-->|Red municipal contratada| private["Controladores 4G y dispositivos"]
    ing --> s3["S3 · raw, curated, analytics y catálogo"]
    s3 --> jobs["Entrenamiento y artefactos versionados"]
    jobs --> a
```

El objetivo de 99,95 % permite aproximadamente 21,6 minutos de indisponibilidad en 30 días. Se requiere medir disponibilidad externa por recorrido, observar edad del outbox, lag, cobertura GPS y tiempos de respuesta, y ensayar failover por zona, restauración por motor y operación degradada. Durante una caída se conserva el último estado identificado como desactualizado. El controlador municipal propuesto mantiene un ciclo seguro local. ECS y el balanceador escalan procesos. La persistencia requiere planes de réplica y recuperación propios. [AWS S3](https://docs.aws.amazon.com/AmazonS3/latest/userguide/Welcome.html)

## ADR

| ADR | Contexto y opciones | Decisión | Consecuencias |
|---|---|---|---|
| 001 · Límites | Monolito modular o procesos separados | Nueve dueños de datos y Gateway independiente. Separación por capacidad. | Escalado por servicio, transacciones y fallos distribuidos. |
| 002 · Eventos | REST como única comunicación o broker persistente | Redpanda compatible con Kafka, un topic de negocio con seis particiones. | Orden por clave de entidad; las proyecciones necesitan idempotencia y control de versión. |
| 003 · Persistencia | Motor único o almacenamiento especializado | Neo4j, TimescaleDB y PostgreSQL con bases y roles por propietario. | Se especializan las consultas y se amplía la operación local. |
| 004 · Consistencia | Publicación directa con riesgo de doble escritura o outbox | Las operaciones críticas y los eventos se confirman juntos en la BD de origen. El publicador confirma envío y permite duplicados tras reinicio. | Consumidores registran inbox y efectos en la misma transacción. Tras tres intentos fallidos, Redpanda recibe la DLQ con referencia al evento. |
| 005 · Pago | Cobros por modo o libro de toda la travesía | Una billetera y una reserva por viaje, referencias idempotentes, cobro de tramos usados y conciliación separada. | Sin importes de coma flotante; una versión de tarifa por viaje. |
| 006 · Integraciones de laboratorio | Hardware ausente o conexión acreditada | Adaptadores de laboratorio autenticados con emulador persistente, ciclo seguro local y medición de bytes. | La homologación depende de perfil NTCIP, red, dispositivo y contrato externo. |
| 007 · Pronóstico | Valor fijo o modelo con evaluación temporal | Regresión reproducible con velocidad y ocupación, horizonte 30 min. Se aplica ruta válida de bus automáticamente conservando sus paradas. | Calidad medible en fixture; hace falta calibrar con datos municipales. |
| 008 · Privacidad | Persistencia personal histórica o ventana activa | Consentimiento, ubicación efímera, purga, controles tardíos y conteo de personas con Laplace. | El borrado local cubre la proyección activa. La política de respaldo y eliminación física requiere validación de producción. |
| 009 · Auditoría | Logs generales o evidencia regulatoria | Log append-only en la aplicación con trigger, hashes encadenados, reconciliación de orígenes y exportación. | Una alteración exige detectar divergencia de cadena; el anclaje de producción plantea WORM independiente. |
| 010 · Despliegue | Compose o infraestructura con failover | Compose para laboratorio y propuesta AWS multizona. | Medir localmente fallos razonables. La disponibilidad de producción requiere infraestructura y observación bajo carga. |
| 011 · CHUNO | Trasladar dominio bancario o construir UrbanFlow autónomo | La revisión del vecino confirmó su contexto bancario. Se aplicó el patrón de empaquetamiento sin trasladar código o identidades. | El laboratorio se instala desde su propio lockfile. |

La separación por capacidad sigue el planteamiento de Newman y Fowler. La entrega eventual y el outbox aplican el patrón de Richardson. El modelo C4 y el formato ADR usan las referencias de Brown y Nygard. [Newman](https://samnewman.io/books/building_microservices_2nd_edition/), [Fowler y Lewis](https://martinfowler.com/articles/microservices.html), [Richardson](https://www.manning.com/books/microservices-patterns), [Brown](https://c4model.com/), [Nygard](https://cognitect.com/blog/2011/11/15/documenting-architecture-decisions), [Kleppmann y Riccomini](https://dataintensive.net/), [Redpanda](https://docs.redpanda.com/labs/docker-compose/single-broker/).
