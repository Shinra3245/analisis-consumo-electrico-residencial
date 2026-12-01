# Capa de servicio NoSQL con MongoDB

**Estado (2026-12-01):** implementada en local con Docker; base `consumo_electrico` cargada y verificada. No está conectada al tablero, que sigue leyendo los JSON Gold verificados por manifest.

## Por qué existe

La plantilla del proyecto (*Big Data Project Proposal Template*, sección 6) separa el almacenamiento en **data lake** (Amazon S3), **NoSQL para la capa de servicio** (MongoDB, Cassandra o HBase) y **data warehouse**. La propuesta V2 solo comprometió S3. MongoDB se añade como **ampliación**: entrega los resultados Gold ya procesados en una base consultable. Además cubre la evidencia de "base de datos" que pide el profesor para Google Classroom.

```
ResStock / EIA / Censo / NOAA → S3 raw → Spark → S3 / Gold (JSON verificados) → MongoDB (serving layer)
                                                                            ↘ Tablero web
```

- **S3 sigue siendo la fuente de verdad** de los datos masivos: 10,000 perfiles, 350.4 millones de intervalos. No se copian a MongoDB.
- MongoDB guarda resultados agregados y analíticos: 21 colecciones y 30,330 documentos, más el registro de cargas.

## Colecciones

| Colección | Origen | Documentos | Modelo |
|---|---|---:|---|
| 20 colecciones `*` | Cada tabla `gold_*` de `tablero/data/v2/manifest.json` (sin el prefijo `gold_`) | 30,320 | 1:1 con la tabla; índice único sobre su clave primaria |
| `resstock_profiles` | `gold_resstock_profile_summary` + `gold_resstock_monthly` + `gold_resstock_daily` | 10 | **Documento anidado**: una vivienda con sus 12 meses y sus días dentro del mismo documento |
| `pipeline_runs` | Manifest v2 y evidencia del flujo AWS (`tablero/data/aws-flow-*.json`) | 1 por carga | Hash del manifest, conteos por colección, resumen del Bloque 3 y del flujo Kinesis → Spark en EMR → S3 |

Índices de consulta adicionales: `eia_monthly` y `climate_noaa_monthly` por `(state_code, period)`; `resstock_anomaly_cases` por `(state_code, kind, category)`; `ml_state_forecast` por `(state_code, partition)`; `resstock_profiles` por `(state_code, housing_type)`.

## Garantías de la carga (`scripts/cargar_gold_mongodb.py`)

1. Antes de escribir nada verifica bytes, SHA-256 y número de filas de **todas** las tablas contra el manifest. Si alguna no coincide, no carga ninguna.
2. Crea un índice **único** sobre la clave primaria de cada tabla, así que un duplicado hace fallar la carga.
3. Comprueba que cada colección tenga exactamente las filas declaradas.
4. Es idempotente: cada ejecución reemplaza las colecciones y añade un registro a `pipeline_runs`.

## Cómo usarla

```bash
docker compose -f mongodb/docker-compose.yml up -d          # MongoDB 7.0.14 en 127.0.0.1:27018
python -m pip install -r requirements-mongodb.txt            # pymongo
python scripts/cargar_gold_mongodb.py                        # carga y verificación
python scripts/consultas_mongodb.py                          # 8 consultas de ejemplo
```

Desde **MongoDB Compass**, conectar a `mongodb://127.0.0.1:27018` y abrir la base `consumo_electrico`. Las consultas también están en `mongodb/consultas.js`:

```bash
docker cp mongodb/consultas.js consumo-electrico-mongodb:/tmp/ && docker exec consumo-electrico-mongodb mongosh --quiet consumo_electrico /tmp/consultas.js
```

Para usar **MongoDB Atlas** (plan gratuito M0): `python scripts/cargar_gold_mongodb.py --uri "mongodb+srv://<usuario>:<clave>@<cluster>/"`. No versiones la cadena de conexión.

## Consultas de ejemplo (resultados verificados el 2026-12-01)

| # | Pregunta | Técnica | Resultado |
|---|---|---|---|
| 1 | Estados con mayor venta residencial por habitante en 2025 | `$match` + `$sort` | LA 6,864; MS 6,482; ND 6,427 kWh/persona |
| 2 | Ventas anuales definitivas de Colorado | `$group` por año | 2025: 20,548,681 MWh |
| 3 | Clima frente a ventas en NY, 2024 | `$lookup` entre colecciones | Julio: 302 CDD y 6.01 millones de MWh, el máximo del año |
| 4 | Estados donde el ML principal gana a ambas baselines en 2025 | `$expr` + `$min` | 11 de 51, igual que `docs/modelo-ml-y-anomalias.md` |
| 5 | Detector ResStock en Colorado | `find` con proyección | aumentos 1 de 60; caídas 27 de 60; faltantes 60 de 60 |
| 6 | Avisos sin etiqueta por estado | `$group` | CO: 18 de aumento y 27 de caída; NY: 58 y 20 |
| 7 | Vivienda con mayor consumo y su mes pico | `$unwind` sobre el documento anidado | 50886 (CO), 46,605 kWh/año; pico en dic 2018 |
| 8 | Última carga y evidencia AWS | `sort` en `pipeline_runs` | 12 eventos del flujo `resstock-e2e-20261201035716` |

## Respaldo para entrega

`mongodb/respaldo/consumo_electrico.archive.gz` es un `mongodump` comprimido de la base (840,816 bytes; SHA-256 `42f63cade2937d108358e2a497a275c7ebbf94efbe967070d241226343a91030`). Se verificó restaurándolo en una base vacía: 22 colecciones con los mismos conteos e índices. Para restaurarlo:

```bash
docker exec -i consumo-electrico-mongodb mongorestore --archive --gzip --drop < mongodb/respaldo/consumo_electrico.archive.gz
```

Si cambian las tablas Gold, se regenera con `scripts/cargar_gold_mongodb.py` y `mongodump --db consumo_electrico --archive --gzip`.

## Límites

- Funciona en local; no hay un MongoDB desplegado en AWS. Amazon DocumentDB tiene costo y probablemente no está disponible en el Learner Lab.
- El tablero no consulta MongoDB. Hacerlo requiere una API intermedia, porque el navegador no se conecta directamente a la base; queda como siguiente paso opcional.
- Contiene los resultados del piloto de 10 viviendas y de la analítica estatal; no los 10,000 perfiles.
- Sin autenticación porque solo escucha en `127.0.0.1`. No debe exponerse a la red así.
