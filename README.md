# Análisis, predicción y detección de anomalías del consumo eléctrico residencial

Proyecto final de la asignatura **Big Data** del Instituto Tecnológico de Celaya. La propuesta versión 2 fue revisada y aprobada por el profesor para continuar con su desarrollo.

## Propósito

Desarrollar una plataforma de análisis para explorar el consumo eléctrico residencial en Estados Unidos, comparar patrones entre estados y grupos de viviendas, detectar comportamientos inusuales y estimar la evolución del consumo con sus supuestos claramente documentados.

## Alcance inicial

- Integrar perfiles residenciales modelados con estadísticas eléctricas oficiales y variables meteorológicas.
- Analizar patrones por hora, día, mes, año, temporada, región y características de vivienda.
- Detectar anomalías en los perfiles o grupos y distinguir cambios de consumo de periodos sin datos.
- Explorar estimaciones diarias, mensuales y anuales; reportar límites cuando los datos históricos no permitan validar una predicción.
- Demostrar procesamiento continuo mediante reproducción progresiva de datos históricos, conservando su fecha original e identificándolo como simulación.
- Presentar resultados en un tablero con secciones para resumen, patrones, clima, estimaciones, anomalías y seguimiento de registros.

## Fuentes previstas

| Fuente | Uso previsto | Consideración |
|---|---|---|
| ResStock 2025.1 | Perfiles residenciales, características de viviendas y resúmenes estatales | Son perfiles modelados, no mediciones directas de hogares. |
| U.S. Energy Information Administration (EIA) | Estadísticas residenciales por estado; demanda horaria del sistema como contexto opcional | Las estadísticas residenciales y la demanda multisectorial de red son productos distintos. EIA-930 se pospone hasta justificar su uso y normalizar el tiempo. |
| Open-Meteo | Variables meteorológicas históricas y previsiones disponibles | Se validará la compatibilidad espacial y temporal con las demás fuentes. |

La propuesta contempla analizar al menos 10,000 perfiles. La selección v2 final ya tiene 10,000 perfiles raw descargados y validados en S3 privado (35,040 intervalos por perfil, 350.4 millones en total). Esto no significa que Spark ya los haya procesado: el procesamiento Silver/Gold a escala 10,000 sigue pendiente. La selección no es una muestra probabilística representativa. Consulta la [decisión inicial de alcance](docs/decision-alcance-mvp.md) y la [decisión de selección v2](docs/decision-seleccion-resstock-final-v2.md).

## Arquitectura propuesta

La propuesta plantea Amazon S3 para archivos y resultados, Amazon Kinesis Data Streams para recibir registros y Apache Spark en Amazon EMR para procesarlos. El tablero consumirá resultados agregados. La elección final y configuración se documentarán antes de activar servicios; las pruebas en nube serán acotadas y tendrán presupuesto definido.

## Estado actual

- [x] Propuesta versión 2 aprobada por el profesor.
- [x] Pipeline PySpark local ejecutado con 21 controles de calidad; lote exploratorio ampliado a 50 perfiles, con 1,752,000 intervalos verificados. Sus salidas ampliadas permanecen en `/tmp` y no se versionaron.
- [x] Ingesta raw Scale-10k: 10,000 perfiles únicos validados y almacenados en S3 privado; la selección final v2 contiene 9,998 perfiles primarios y dos reemplazos. Spark/QC Silver/Gold sobre esos 10,000 aún no se ha ejecutado.
- [x] Tablero web con seis vistas y 20 tablas Gold JSON revisadas por manifiesto (16 de la release anterior y 4 del Bloque 3). Incluye una evidencia aparte del resultado Gold real de Kinesis → Spark/EMR → S3, validada por tamaño y SHA-256.
- [x] Análisis exploratorio previo de EIA, separado del modelo estatal del Bloque 3: 43 candidatos estadísticos (no eventos confirmados), sensibilidad con inyecciones sintéticas y backtest de 24 meses (2024–2025). En ese análisis, el modelo tiene sMAPE mediana 5.71% frente a 7.05% de la baseline en 51 jurisdicciones; gana en 46. No es proyección futura.
- [x] Patrones horarios del lote local de 50 perfiles convertidos a tiempo local por zona IANA; meses incompletos se identifican. Clima sigue separado y no se une al consumo.
- [x] Release autónoma anterior del tablero (11,622,048 bytes) publicada y verificada en S3 privado bajo `site/releases/v2-flow-proof-final-20261130/`; SHA-256 del HTML `5813790c…a8be987`, SSE-S3 y lectura de vuelta coincidente. Incluye 16 tablas; la publicación de la versión actual de 20 tablas se registra por separado.
- [x] Publicar la versión actual del tablero: release `v2-20261201-4cb28fc4`, 20 tablas, 30,320 filas, HTML de 12,298,491 bytes y SHA-256 `4cb28fc49f59e1035cf817c5b30c314acf772723a3df0115e8a0ec3fa429811e`; HTML y manifiesto subidos a S3 privado y verificados por lectura de vuelta, checksum, Content-Type y SSE-S3. Clave: `site/releases/v2-20261201-4cb28fc4/index.html`. El HTML no incluye resultados Spark globales Scale-10k.
- [x] Bloque 1 (Brian): demografía y ventas residenciales por estado, 2020–2025 (PR #13), visibles en el tablero.
- [x] Bloque 2 (Christian): clima mensual estatal NOAA nClimDiv, 2020–2025 (PR #23), con gráficas y cobertura en el tablero.
- [x] Bloque 3 (Diego; cerrado por Omar con Claude): modelo ML estatal y detector de anomalías ResStock ([documento](docs/modelo-ml-y-anomalias.md), PR #35). El RandomForest con ancla estacional **no demuestra mejora**: en el agregado de 2025 la Seasonal Naive tiene menor sMAPE (5.34 frente a 5.47). La variante con clima (5.40) es exploratoria. El detector encuentra el 100 % de las horas faltantes y el 45 % de las caídas, pero **no detecta aumentos** (1 de 60 en Colorado). Sus resultados están en las vistas Estimaciones y Meses atípicos (PR #37).
- [ ] Completar por Spark el procesamiento de la selección final de 10,000 perfiles (**en curso**; último corte registrado el 2026-12-01: 11 de 50 lotes, 2,200 perfiles). La ingesta raw sí se completó.
- [ ] Reconciliar el QC global de los 350,400,000 intervalos y generar Silver/Gold consolidados para Scale-10k. Hasta entonces, los resúmenes de consumo ResStock del tablero se basan en el piloto de 10 perfiles.
- [x] Flujo de demostración AWS: Kinesis → Spark Structured Streaming en EMR sobre EC2 → S3 privado. Una muestra de 12 intervalos históricos produjo 12 eventos íntegros, procesados en Gold y preservados como evidencia. El stream y el clúster se cerraron al terminar; no es un servicio en vivo. EMR Serverless y CloudFront no son requisitos de la propuesta V2; además, están bloqueados por permisos del Learner Lab, por lo que no hay URL pública permanente.
- Nota metodológica: la razón Colorado/EIA de 87.16% no se reproduce ni se presenta como precisión. Se retira de los pendientes del producto porque no forma parte de la propuesta V2 aprobada; se conserva el registro para evitar tratarla como resultado validado.

### Alcance de pendientes acordado

El alcance de cierre conserva tres asuntos: completar el procesamiento Spark de la selección Scale-10k, reconciliar su QC y resultados Silver/Gold globales, y mantener publicada en S3 la versión vigente del tablero con sus 20 tablas (publicación actual completada). EMR Serverless y CloudFront no son requisitos de la propuesta V2: el flujo finito validado usa Kinesis, Spark en EMR sobre EC2 y S3 privado. La falta de permisos para Serverless/CDN se conserva como limitación del Learner Lab, no como trabajo pendiente.

Los resultados versionados del tablero corresponden al piloto de 10 perfiles. También se probó en CloudShell un flujo batch real de 5 perfiles S3 → Spark → S3 (21/21 controles de calidad), y un flujo de eventos finito Kinesis → Spark en EMR → S3 (12/12 identificadores únicos). La vista «Calidad de datos» consume una instantánea del resultado Gold de ese flujo y verifica su SHA-256; el navegador no consulta Kinesis ni S3 directamente y no presenta el resultado como tiempo real. La prueba local de 50 perfiles es independiente. Los 10,000 perfiles raw permanecen en S3 privado, todavía sin procesamiento Spark global. ResStock contiene perfiles modelados y EIA ventas agregadas de todo el sector residencial: sus coberturas son distintas. Clima permanece como serie independiente.

## Abrir el dashboard local

Desde la raíz del repositorio, ejecuta:

```bash
python3 -m http.server 8000 -d tablero
```

Después abre <http://localhost:8000/>. La interfaz no requiere instalación de paquetes ni conexión a internet; las tablas y el manifiesto ya están en `tablero/data/v2/` (la versión `v1` se conserva y se abre con `?data=data/v1/`).

## Equipo

| Integrante | Matrícula |
|---|---|
| Brian Garcia Mares | 22030511 |
| Omar Gadiel Bolaños García | 22030591 |
| Christian Raul Páramo Bautista | 22031149 |
| Diego Emilio Ortiz Vilchez | 22030642 |

## Documentación

- [Descripción y alcance](docs/descripcion-del-proyecto.md)
- [Fuentes de datos y consideraciones](docs/fuentes-de-datos.md)
- [Arquitectura propuesta](docs/arquitectura-propuesta.md)
- [Criterios de trabajo y registro de avances](docs/seguimiento.md)
- [Plan de desarrollo y reparto por integrante](docs/plan-de-desarrollo.md)
- [Plan definitivo del proyecto final](docs/plan-definitivo-general.md)
- [Plan de implementación del bloque Omar](docs/plan-bloque-omar.md)
- [Plan operativo de desarrollo V2 y observaciones del profesor](docs/plan-operativo-desarrollo-v2.md)
- [División del desarrollo en cuatro bloques y flujo de PR](docs/division-bloques-equipo-v2.md)
- [Modelo ML estatal y anomalías ResStock (Bloque 3)](docs/modelo-ml-y-anomalias.md)
- [Tareas para la revisión de avance del 17 de noviembre](docs/plan-avance-17-noviembre.md)
- [Validación inicial de fuentes](docs/validacion-inicial-fuentes.md)
- [Resultados de la primera muestra](docs/resultados-muestra-inicial.md)
- [Contenido resumido por diapositiva en JSON](docs/contenido-presentacion-avance.json)
- [Versión legible del contenido de presentación](docs/presentacion-avance-17-noviembre.md)
- [PowerPoint borrador anterior, pendiente de aplicar el estilo final](presentaciones/Avance_Big_Data_17_noviembre_2026.pptx)
- [PDF borrador anterior](presentaciones/Avance_Big_Data_17_noviembre_2026.pdf)
- [Esquema conceptual y calidad inicial de datos](docs/esquema-inicial-calidad-datos.md)
- [Decisión inicial de alcance y MVP](docs/decision-alcance-mvp.md)
- [Especificación del tablero y dirección visual isométrica](docs/especificacion-tablero.md)
- [Plan urgente de la siguiente etapa: dashboard, AWS, escala y analítica](docs/plan-urgente-siguiente-etapa.md)
- [Contrato Gold consumido por el dashboard](docs/contrato-dashboard-datos.md)
- [Contrato de datos Gold v2 del dashboard](docs/contrato-dashboard-datos-v2.md)
- [Ejecución del pipeline y exportación al dashboard](docs/ejecucion-job-spark-local.md)
- [Ingesta de ResStock por lotes](docs/ingesta-resstock-lotes.md)
- [Decisión de selección ResStock final v2 y evidencia raw Scale-10k](docs/decision-seleccion-resstock-final-v2.md)
- [Adaptación del lote ResStock a Spark](docs/adaptador-lote-resstock-spark.md)
- [Publicación privada del dashboard v2 en S3](docs/publicacion-s3-dashboard-v2.md)
- [Lote exploratorio ResStock de 50 perfiles](docs/lote-resstock-50.md)
- [Anomalías y backtest de pronóstico EIA](docs/analitica-anomalias-pronostico.md)
- [Despliegue temporal en S3 privado](docs/despliegue-temporal-s3.md)
- [Guía breve para presentar el proyecto](docs/guia-demostracion-profesor.md)
- [Guía del dashboard local](tablero/README.md)

El plan de desarrollo es una propuesta de organización basada en la guía disponible; se actualizará si el profesor comparte una rúbrica detallada o confirma fechas y requisitos adicionales.

Los candidatos de anomalías y las métricas de backtest son exploratorios y están etiquetados en el tablero; las anomalías no se confirmaron con eventos externos y el backtest no genera una predicción futura.

## Repositorio

Este repositorio es la referencia compartida para código, documentación, decisiones y avances del proyecto. No se publicarán aquí credenciales, tokens, datos personales de terceros ni conjuntos de datos que no tengan autorización de redistribución.
