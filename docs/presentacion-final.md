# Contenido para la presentación final

**Duración sugerida:** 10–12 minutos, más la demostración.
**Estado:** contenido listo para aplicar el estilo visual que entregue el equipo (el mismo pendiente del avance del 17 de noviembre). Las cifras marcadas con ⟨…⟩ dependen de la corrida Scale-10k en curso y se completan al terminar.

Cada diapositiva tiene tres partes: lo que va **en pantalla**, **cómo decirlo** y la **conclusión**. Las cifras provienen de los documentos y PR citados; ninguna se redondea a favor del proyecto.

## Diapositiva 1 — Qué construimos

**En pantalla**

- Plataforma de análisis del consumo eléctrico residencial en EE. UU.
- Datos oficiales (EIA, Censo, NOAA) y viviendas simuladas (ResStock).
- Tablero web con seis vistas, procesamiento con Spark y almacenamiento en AWS.

**Cómo decirlo**

“Integramos cuatro fuentes públicas en un tablero que permite comparar estados, ver patrones por hora y temporada, estimar ventas y señalar comportamientos inusuales.”

**Conclusión**

El proyecto cubre la propuesta V2 aprobada; abajo explicamos qué se logró y qué no.

## Diapositiva 2 — Fuentes y por qué no se mezclan

**En pantalla**

- EIA-861M: ventas residenciales mensuales oficiales, 51 jurisdicciones.
- Censo (PEP Vintage 2025): población y densidad por estado, 2020–2025.
- NOAA nClimDiv: clima mensual por estado, 2020–2025.
- ResStock 2025 R1 (AMY 2018): viviendas simuladas, no hogares medidos.

**Cómo decirlo**

“Cada fuente mide algo distinto. Las ventas son oficiales y agregadas; ResStock simula viviendas. Las mostramos juntas, pero nunca sumamos una con otra.”

**Conclusión**

Separar fuentes evita conclusiones falsas; el tablero lo indica en cada tarjeta.

## Diapositiva 3 — Arquitectura y flujo de datos

**En pantalla**

- S3 privado: datos raw, procesados (Silver) y resultados (Gold).
- Spark: limpieza, controles de calidad y agregación.
- Kinesis → Spark en EMR → S3: flujo de eventos probado.
- Tablero web que lee tablas Gold verificadas por hash.

**Cómo decirlo**

“Kinesis recibe, Spark procesa, EMR ejecuta Spark y S3 guarda. En una prueba enviamos 12 intervalos históricos y comprobamos que los 12 llegaron completos y sin duplicados. El stream y el clúster se apagaron al terminar.”

**Conclusión**

El flujo funciona de extremo a extremo; es una ejecución finita y reproducible, no un servicio en vivo. EMR Serverless y CloudFront estuvieron bloqueados por permisos del Learner Lab.

## Diapositiva 4 — Escala: 10,000 perfiles

**En pantalla**

- 10,000 perfiles raw validados en S3: 350.4 millones de intervalos.
- Procesamiento Spark por lotes de 200: 11 de 50 lotes en el último corte documentado (2026-12-01).
- Reconciliación global y Gold consolidado: pendientes; no se presentan como resultados terminados.

**Cómo decirlo**

“La selección de 10,000 perfiles quedó almacenada y validada en S3 privado. El procesamiento Spark continúa por lotes; en el último corte documentado se habían completado 11 de 50. Aún falta la reconciliación global y el Gold consolidado.”

**Conclusión**

El conteo de lotes debe actualizarse con la evidencia más reciente antes de presentar. No afirmar que los 10,000 perfiles ya fueron procesados hasta que la reconciliación global y el Gold consolidado estén verificados.

## Diapositiva 5 — Demografía y clima por estado (Bloques 1 y 2)

**En pantalla**

- Ventas por habitante y densidad para los 50 estados y DC, 2020–2025.
- Clima mensual estatal junto a las ventas.
- DC no tiene registro climático propio; Alaska y Hawái no tienen grados-día.

**Cómo decirlo**

“Con datos del Censo calculamos el consumo por habitante. Con NOAA comparamos el clima de cada mes con las ventas. Las relaciones son descriptivas; no afirmamos causas.”

**Conclusión**

Ambas tablas están verificadas por hash e integradas en el tablero.

## Diapositiva 6 — ¿Se pueden estimar las ventas mensuales? (Bloque 3, Parte A)

**En pantalla**

- Random Forest frente a dos métodos simples, en los mismos meses.
- Prueba 2025, evaluada una sola vez. Error sMAPE (mediana por estado / total):
  - Repetición del año anterior: 5.33 / **5.34**
  - Modelo ML principal: **5.21** / 5.47
  - ML con clima (exploratorio): 5.04 / 5.40
- Criterio: el modelo debe ganar a **ambos** métodos simples.

**Cómo decirlo**

“Fijamos las reglas antes de mirar 2025. El modelo tuvo el menor error típico por estado, pero en el total la repetición del año anterior fue mejor. Por eso no decimos que el modelo sea superior. La versión con clima mejora, pero solo la probamos después, así que es exploratoria.”

**Conclusión**

Sin mejora demostrada: es comparable a los métodos simples. Reportarlo así es parte del rigor del proyecto.

## Diapositiva 7 — ¿Se detectan anomalías en las viviendas? (Bloque 3, Parte B)

**En pantalla**

- Eventos artificiales añadidos a 10 viviendas simuladas: ajuste en Nueva York, evaluación en Colorado (una sola vez).
- Horas faltantes: 60 de 60 encontradas, sin avisos de más.
- Caídas de consumo: 45 % encontradas (bien las fuertes; mal las leves).
- Aumentos de consumo: **1 de 60** encontrados.

**Cómo decirlo**

“Para saber si el detector funciona, añadimos eventos conocidos y vimos cuántos encontraba. Encuentra todos los huecos de datos y buena parte de las caídas fuertes. Los aumentos no: estas viviendas ya varían por sí solas tanto como los aumentos que añadimos.”

**Conclusión**

Útil para datos faltantes y caídas fuertes; no sirve para aumentos. Los avisos sobre los datos originales son para revisar, no fallas.

## Diapositiva 8 — Calidad y reproducibilidad

**En pantalla**

- 20 tablas Gold con filas, bytes y SHA-256 en un manifiesto.
- Controles de calidad del piloto: 21 de 21.
- Bloque 3 reproducido en un clon limpio: salidas idénticas byte a byte.
- Reglas de evaluación escritas y versionadas antes de ejecutar cada prueba.

**Cómo decirlo**

“Cada cifra del tablero se puede rastrear hasta su archivo fuente y comprobar con su hash. Si un archivo cambia, el tablero no lo muestra.”

**Conclusión**

Los resultados son verificables por terceros, no solo capturas.

## Diapositiva 9 — Límites y siguientes pasos

**En pantalla**

- ResStock simula viviendas; no representa hogares reales.
- Modelos evaluados en un solo año de prueba; sin pronóstico de 2026.
- Learner Lab: sin CloudFront ni EMR Serverless; URL temporal, sin sitio público.
- Pendiente: procesamiento global Scale-10k, QC global y Gold consolidado; el dashboard vigente de 20 tablas ya está publicado en S3, pero aún refleja el piloto ResStock de 10 perfiles.

**Cómo decirlo**

“Estos son los límites que encontramos y cómo los manejamos. Ninguno se oculta en el tablero.”

**Conclusión**

El sistema integra fuentes, análisis y un flujo AWS finito verificado. El procesamiento global Scale-10k, su QC y el Gold consolidado siguen pendientes; la release actual del dashboard está publicada, pero no incluye resultados de esa corrida global.

## Demostración sugerida (3–4 minutos)

1. **Resumen:** elegir un estado y mostrar ventas oficiales frente a consumo simulado.
2. **Estimaciones:** tarjetas E5–E8 y la gráfica del modelo ML frente a ventas reales.
3. **Meses atípicos:** tarjetas A5–A9 y la tabla de la prueba del detector.
4. **Calidad de datos:** tarjeta del flujo AWS y, en la consola de S3, el objeto Gold de la corrida `resstock-e2e-20261201035716` con los mismos valores.

Las ideas visuales quedan para el estilo que proporcione el equipo; no se generaron imágenes.
