# Seguimiento del proyecto

Este archivo establece cómo registrar avances y decisiones. El plan de desarrollo y el reparto inicial están en [`plan-de-desarrollo.md`](plan-de-desarrollo.md); el equipo debe confirmar y ajustar la asignación.

## Registro de hitos

| Fecha | Hito o decisión | Responsable(s) | Evidencia/enlace | Estado |
|---|---|---|---|---|
| 2026-10-19 | Propuesta V2 preparada para revisión docente | Equipo | Documento de propuesta local | Completado |
| Fecha no registrada | Aprobación de la propuesta V2 | Equipo | Confirmación del profesor | Completado, sin observaciones |
| 2026-11-16 | Repositorio público y documentación inicial | Omar | README y documentos base | Completado |
| 2026-11-16 | Plan inicial de desarrollo, fechas y responsables | Equipo | [Plan de desarrollo](plan-de-desarrollo.md) | Propuesto para coordinación del equipo |
| 2026-11-16 | Plan de preparación para revisión del 17 de noviembre | Equipo | [Plan de avance](plan-avance-17-noviembre.md) | Propuesto para ejecutar hoy |
| 2026-11-16 | Investigación inicial de fuentes | Claude | [Validación inicial](validacion-inicial-fuentes.md) | Completado; pendiente revisión del equipo |
| 2026-11-16 | Esquema y controles conceptuales iniciales | Antigravity (AGY) | [Esquema inicial](esquema-inicial-calidad-datos.md) | Completado; pendiente revisión del equipo |
| 2026-11-16 | Recomendación inicial de alcance del MVP | Equipo | [Decisión de alcance](decision-alcance-mvp.md) | Propuesta técnica para revisar después de la exposición; basada en revisión documental, sin descarga de datos |
| 2026-11-16 | Primera muestra empírica y validación reproducible | Equipo | [Resultados](resultados-muestra-inicial.md), [script](../scripts/analizar_muestra_inicial.py) | Completado localmente; agregado ResStock, EIA mensual y Open-Meteo; fuentes originales excluidas de Git |
| 2026-11-16 | Contenido resumido de presentación por diapositiva | Equipo | [JSON editable](contenido-presentacion-avance.json), [versión legible](presentacion-avance-17-noviembre.md) | Contenido actualizado; falta aplicar el estilo visual que entregará el usuario. El PowerPoint/PDF anterior quedan como borradores |
| 2026-11-17 | Consolidación de artefactos, gobernanza y guía técnica del piloto | Equipo; insumos de Brian García Mares | [Catálogo](catalogo-datos-final.md), [contrato](contrato-datos-v1.md), [decisión de publicación](decision-publicacion-datos.md), [guía Spark](ejecucion-piloto-datos.md), [viabilidad](viabilidad-resstock-10000.md) | Integrado a `main` mediante PR #2 (merge `fc02f2f3`); una sola copia de datos, hashes cotejados, reproducción EIA y límites de evidencia documentados |
| 2026-11-18 | Primer despliegue del demostrador en Learner Lab | Equipo | [Demo S3](despliegue-s3-demo.md), [viabilidad](viabilidad-learner-lab.md) | Bucket privado, web estática y artefactos Gold cargados; URL prefirmada temporal verificada; región observada us-east-1; EMR Serverless denegado, Kinesis sin stream creado, CloudFront con lectura parcial denegada y sin distribución verificada; sin evidencia de AWS Budget. Evidencia del 18-nov, no revalidada |
| 2026-11-26 | Release privada Gold v2 y dashboard autónomo en S3 | Omar; Antigravity | [Guía de publicación S3](publicacion-s3-dashboard-v2.md), [gobernanza](decision-publicacion-datos.md) | 14 archivos derivados en `gold/v2/releases/` y `site/releases/`; Content-Type y SSE-S3 verificados, Block Public Access conservado. No se generó URL prefirmada ni se desplegó CloudFront |
| 2026-11-26 | Prueba de ingesta, adaptador y Spark con 50 perfiles | Omar; Claude | [Ingesta por lotes](ingesta-resstock-lotes.md), [adaptador Spark](adaptador-lote-resstock-spark.md), [job Spark local](ejecucion-job-spark-local.md) | 50/50 aceptados, 1,752,000 intervalos ResStock; 21/21 QC y hashes cotejados. Resultado local bajo `/tmp`; al cierre de esa corrida quedaban 9,950 IDs sin intentar. Después, la ingesta raw v2 completó 10,000 en S3; Spark a escala 10,000 sigue pendiente |
| 2026-11-26 | Auditoría AWS y publicación de salida Spark de 1 perfil | Omar; Antigravity | [Viabilidad Learner Lab](viabilidad-learner-lab.md), [guía de publicación S3](publicacion-s3-dashboard-v2.md) | 7 archivos derivados bajo un prefijo privado, con 5 marcadores `_SUCCESS` de Spark (12 objetos S3 en total); Content-Type, SSE-S3 y bloqueo público verificados. 0 Budgets, 0 streams Kinesis; EMR y CloudFront denegados en las acciones revisadas; no se alteró configuración |
| 2026-11-26 | Cierre verificable de auditoría y límites en AWS Learner Lab | Omar; Antigravity | [Viabilidad Learner Lab](viabilidad-learner-lab.md), [Demo S3](despliegue-s3-demo.md) | Confirmación formal de permisos lectura/creación: EMR Serverless denegado (`AccessDeniedException`), CloudFront denegado (`AccessDenied`), Kinesis 0 streams (lectura permitida; creación omitida por ausencia de consumidor cloud), S3 privado íntegro y protegido. Medidor constante en USD 1.20 / USD 50 (USD 0.00 adicional; 0% del umbral de USD 5). Arquitectura cerrada en S3 privado + cómputo local reproducible |
| 2026-11-26 | Ingesta raw final ResStock Scale-10k en S3 privado | Omar; Antigravity | [Decisión selección final v2](decision-seleccion-resstock-final-v2.md), [Ingesta S3](ingesta-resstock-s3-privado.md) | 10,000 Parquet únicos aceptados (9,998 primarios + 432862 y 491767), 35,040 filas por perfil, checksum/SHA-256, tamaño y relectura verificados; dos perfiles originales con energía negativa aislados. Raw completado; Spark/QC/Silver/Gold de la selección v2 aún no ejecutados |
| 2026-11-26 | Prueba real S3 → Spark → S3 con 5 perfiles | Omar; Antigravity | [Procesamiento por lotes](procesamiento-resstock-s3-lotes.md) | CloudShell con Spark 4.0.1: 175,200 filas Silver y 60 Gold mensual; 21/21 QC aprobadas; 4 objetos derivados verificados con checksum/readback y marca de commit. Solo lote piloto, no demuestra 10,000 procesados ni actualiza el dashboard Gold |
| 2026-11-25 | Bloque 1: demografía y ventas residenciales por estado | Brian García Mares; revisión de Omar | PR #13, `datos/demografia_estatal/` | Completado; integrado en el tablero (`gold_demography_state_year`) |
| 2026-11-30 | Bloque 2: clima mensual estatal NOAA nClimDiv 2020–2025 | Christian Raul Páramo Bautista; integración de Omar | PR #23 y #25–#29, `datos/clima_estatal/` | Completado; 50 estados, DC sin registro propio, AK y HI sin HDD/CDD |
| 2026-12-01 | Flujo AWS finito Kinesis → Spark Structured Streaming en EMR → S3 | Omar; Codex | PR #34 y #36 | Integrado en `main`: 12/12 eventos íntegros; stream y clúster eliminados al terminar. El tablero muestra una instantánea, no una conexión en vivo |
| 2026-12-01 | Bloque 3: modelo ML estatal y anomalías ResStock | Diego Emilio Ortiz Vilchez (protocolo y calibración inicial); cierre por Omar con Claude | PR #35, [documento](modelo-ml-y-anomalias.md) | Integrado en `main`. ML sin mejora demostrada frente a ambas baselines; detector: faltantes 100 %, caídas 45 %, aumentos 1/60 (negativo). Reproducido en un clon limpio con salidas idénticas |
| 2026-12-01 | Resultados del Bloque 3 en el tablero (Gold v2) | Omar; Claude | PR #37 | Integrado en `main`: 4 tablas nuevas, regeneración v2 idéntica byte a byte y HTML autónomo validado. Release actual de 20 tablas publicado y verificado en S3; el contenido ResStock aún refleja el piloto, no el Spark global Scale-10k |
| 2026-12-01 | Procesamiento Spark Scale-10k de la selección v2 | Omar; Codex | Marcas de lote en S3 privado | En curso: 11 de 50 lotes (2,200 perfiles) registrados al iniciar el día; faltan la reconciliación de 350,400,000 intervalos y el Gold consolidado |
| 2026-12-01 | Delimitación final de pendientes conforme a la propuesta V2 | Equipo | [Propuesta aprobada](../Propuesta_consumo_electrico_V2.docx), [README](../README.md) | Se acordó cerrar Spark Scale-10k, QC/reconciliación Silver-Gold global y publicación del tablero actual; esta última ya se completó. La razón 87.16% se retiró de la lista de tareas y permanece documentada como no reproducida; EMR Serverless y CloudFront quedan como limitaciones del Learner Lab, no como requisitos pendientes |
| 2026-12-01 | Publicación de dashboard vigente de 20 tablas | Omar | [Guía de publicación S3](publicacion-s3-dashboard-v2.md) | Release `v2-20261201-4cb28fc4`; HTML y manifiesto cargados con escritura condicional, sin ACL pública, SSE-S3; `HeadObject` y lectura de vuelta confirmaron tamaño, Content-Type, checksum y SHA-256 idénticos al paquete local |

## Actualización de avances

Cada actualización debe indicar:

- qué se completó y quién participó;
- evidencia verificable (PR, commit, archivo, captura o resultado reproducible);
- cambios en alcance, supuestos, datos o decisiones;
- bloqueos y siguiente paso concreto.

Los estados sugeridos son `Pendiente`, `En curso`, `En revisión`, `Completado` y `Bloqueado`. Usar `Completado` solo cuando exista evidencia revisable.

## Punto 1 de la propuesta · cobertura estatal

| Punto | Estado | Qué se ha cumplido y qué falta |
|---|---|---|
| Mostrar el consumo eléctrico residencial por estado | ✅ Cerrado en el tablero local | En Resumen se pueden consultar las ventas oficiales EIA y la estimación anual ResStock para los 50 estados y DC. Se verificaron las 51 selecciones en Chrome para enero–diciembre de 2018. La publicación de esta actualización en S3 corresponde al despliegue. |

El resumen utiliza los resultados anuales de 549,971 modelos exitosos del escenario base ResStock AMY 2018 de NREL. Por estado se calcula el total en MWh sumando los kWh anuales de cada modelo multiplicados por su peso y dividiendo entre 1,000. Para calcular la media por vivienda se divide la suma ponderada en kWh entre la suma de los pesos. Los perfiles horarios del piloto y los 10,000 archivos de intervalos almacenados en S3 tienen un alcance distinto.

Para reproducir el cálculo, descargar el Parquet indicado en el campo `source` de [la fuente registrada](../datos/resstock_estatal_2018.json), comprobar su SHA-256 y ejecutar `python scripts/resumen_resstock_estatal.py upgrade0.parquet resumen.json`. El [contrato del tablero](contrato-dashboard-datos-v2.md) identifica la tabla publicada. Para verificarla en pantalla, abrir **Resumen → Filtros**, elegir un estado y seleccionar enero a diciembre de 2018. Las ventas EIA corresponden a la suma de los doce meses publicados y el consumo modelado al año completo.

## Registro de decisiones

Para decisiones importantes, anotar fecha, pregunta, alternativas consideradas, decisión, razón, impacto y responsables. Cambios a la propuesta aprobada deben quedar explicados y, si afectan el compromiso académico, consultarse con el profesor.

## Organización colaborativa

- Crear ramas breves para cambios y abrir pull requests hacia `main`.
- Describir el propósito y las comprobaciones de cada pull request.
- Mantener la documentación sincronizada con el comportamiento real.
- No incluir credenciales, datos personales innecesarios ni datos fuente sin permiso de redistribución.
