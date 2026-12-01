# Modelo ML estatal y anomalías ResStock (Bloque 3)

**Responsable:** Diego Emilio Ortiz Vilchez (Partes A y B hasta el protocolo y la calibración inicial) · **Continuación desde el 2026-12-01:** Omar, con apoyo de Claude (ronda 1 de la Parte B, evaluación en CO, variante con clima y cierre).
**Estado:** Parte A completada, con la variante exploratoria con clima incluida (secciones 3 y 3.7). Parte B evaluada en CO una sola vez (sección 4.2).

## 1. Parte A — Protocolo de evaluación (fijado antes de observar métricas de 2025)

Este apartado se versiona **antes** de ejecutar la prueba final. Cualquier cambio posterior se anota en la sección 1.7 con fecha y motivo.

### 1.1 Tarea
Estimar las ventas residenciales mensuales EIA (`sector = RES`, `estado_dato = Final`) de cada uno de los 51 estados/DC. Se predicen ventas agregadas oficiales; no se interpretan como consumo de hogares individuales ni se mezclan con los perfiles modelados de ResStock.

### 1.2 Origen de pronóstico
Origen anual móvil. Para predecir el año Y, el origen es diciembre de Y−1 y el horizonte es de 1 a 12 meses. Ninguna variable del año objetivo se usa como entrada.

| Etapa | Objetivos de entrenamiento | Objetivo evaluado | Uso |
|---|---|---|---|
| Validación | 2021–2023 | 2024 | Elegir hiperparámetros |
| Prueba final | 2021–2024 (reajuste, hiperparámetros congelados) | 2025 | Se ejecuta una sola vez (`--evaluar-test`) |

Nota sobre la partición del plan (entrenamiento 2020–2023, validación 2024, prueba 2025): el primer año objetivo con features completas es 2021, porque necesita el lag de 24 meses y la población del año previo (2020, el primero de la tabla demográfica). Para predecir 2025 se reajusta con datos hasta 2024; es el esquema habitual de origen móvil y mantiene el horizonte ≤ 12 meses, con lo cual el lag de 12 meses es legal. No se usa ningún dato de 2025 para elegir hiperparámetros ni features.

### 1.3 Variable objetivo y features
- Objetivo: `log(ventas_t) − log(ventas_{t−12})`. Predicción en MWh: `ventas_{t−12} × exp(predicción)`.
- Calendario y rezagos (grupo `ml_calendario_lags`): mes, `log(ventas_{t−12})`, `log(ventas_{t−24})`, cambio interanual del mismo mes del año previo, crecimiento log de los 12 meses previos al origen respecto a los 12 anteriores, y estado (one-hot).
- Demografía (grupo `ml_demografia`): lo anterior más log(población), densidad y kWh per cápita del **año previo** al objetivo, tomados de `datos/demografia_estatal/energy_demography_state_year_v1.csv` (verificado contra el SHA-256 de su manifest).
- Clima: pendiente. Se incorporará solo como normales por estado y mes calculadas con el periodo de entrenamiento, cuando exista la tabla de NOAA integrada. No se usará clima observado del periodo objetivo.

### 1.4 Modelos comparados (mismas filas de evaluación)
1. **Seasonal Naive** y 2. **regresión log-lineal con mes y tendencia**: las funciones existentes de `scripts/analitica_anomalias_pronostico.py`, sin modificarlas, reajustadas en cada origen con toda la historia EIA Final disponible (desde 2018). Los resultados anteriores de ese script (origen fijo en 2023, 24 meses) siguen disponibles ejecutándolo directamente y no se sustituyen.
3. **`RandomForestRegressor` global** (300 árboles, semilla 42). Ronda 0: dos variantes, con y sin demografía. Ronda 1 (sección 1.7): se añaden dos variantes con ancla estacional.

Hiperparámetros: elegidos por sMAPE agregado en la validación 2024. Ronda 0: malla de 9 combinaciones; ronda 1: malla de 12 (sección 1.7).

### 1.5 Métricas y criterio de conclusión
MAE, RMSE y sMAPE por estado y agregadas, para cada partición. El ML solo se declara mejor si supera a **ambas** baselines en las mismas filas; si no las supera, se reporta así.

### 1.6 Limitaciones conocidas desde el diseño
- Una sola ventana de validación de 12 meses y 3–4 años de entrenamiento por estado.
- La población proviene de un solo vintage del Censo (2025), con revisiones posteriores al origen.
- Las baselines entrenan con más historia (desde 2018) que el ML (objetivos desde 2021). Es una diferencia de diseño, no una igualdad de condiciones.
- 2020 (COVID) forma parte de los rezagos del entrenamiento.
- El resultado es un backtest histórico, no una proyección futura.

### 1.7 Cambios al protocolo

**Ronda 0 (2026-11-29, solo validación 2024; la prueba 2025 no se había ejecutado).** Malla inicial de 9 combinaciones y dos variantes del RF. Resultados, con las salidas `*_v1`:

| Modelo | sMAPE mediana por estado | sMAPE agregado |
|---|---|---|
| Seasonal Naive | 6.88 | 6.71 |
| Log-lineal | 5.38 | 5.21 |
| RF calendario y rezagos | 5.77 | 6.08 |
| RF con demografía | 5.73 | 6.05 |

El RF con demografía supera a la log-lineal en 14 de 51 estados (diferencia mediana de +0.77 puntos de sMAPE a favor de la log-lineal). Los hiperparámetros elegidos quedaron en el borde de la malla (`min_samples_leaf = 5`, `max_features = 0.33`).

Diagnóstico sobre la validación: el sesgo medio de los cuatro modelos está entre −1.3 % y +1.1 %. El error del RF se concentra en meses concretos (marzo y junio de 2024) y cambia de signo entre estados y meses. Es consistente con que anclarse al mismo mes del año previo arrastra el ruido de ese mes; no se pudo comprobar la causa porque aún no hay tabla de clima.

**Ronda 1 (única ronda de ajustes antes de la prueba).** Dos cambios, definidos con lo anterior y antes de ejecutar:
1. Dos variantes nuevas del RF (`ml_ancla`, `ml_ancla_demografia`): el objetivo es `log(ventas_t) − ancla`, con `ancla = log(promedio mensual del año previo) + perfil estacional medio de los años ≤ Y−1`. Se añaden como features el perfil y la desviación del mismo mes del año previo respecto a ese perfil. El perfil usa solo datos hasta el origen.
2. Malla ampliada hacia más regularización para las cuatro variantes: `min_samples_leaf` ∈ {3, 5, 10, 20} y `max_features` ∈ {0.2, 0.33, 0.6}.

Después de la ronda 1 se ejecuta `--evaluar-test` una sola vez, con independencia de cuál modelo gane; no habrá más ajustes. Las salidas de la ronda 1 llevan el sufijo `_r1`. Con seis modelos comparados sobre una sola ventana, una ventaja pequeña del ML no se considerará concluyente. Las cuatro variantes del RF se reportan, no solo la mejor.

### 1.8 Resultados de validación de la ronda 1 y regla de lectura de la prueba

Validación 2024 (sMAPE mediana por estado / agregado): Seasonal Naive 6.88 / 6.71; log-lineal 5.38 / 5.21; RF calendario y rezagos 5.50 / 5.76; RF con demografía 5.58 / 5.75; **RF con ancla 5.19 / 5.12**; RF con ancla y demografía 5.28 / 5.31. Los cuatro RF eligieron `min_samples_leaf = 20`, el extremo de la malla; no se amplía más, por la regla de una sola ronda, y se declara como limitación.

Las cifras de validación de los RF están sesgadas a su favor, porque su configuración se eligió con esa misma ventana. Solo la prueba 2025 es evaluación independiente.

Regla fijada antes de ejecutar la prueba: el modelo primario es `ml_ancla`, por ser el mejor en validación. Se concluirá que el ML supera a la baseline estadística solo si, en 2025, `ml_ancla` tiene menor sMAPE que la log-lineal tanto en la mediana por estado como en el agregado. Las otras variantes se reportan como exploratorias y no se sustituye el modelo primario a posteriori.

### 1.9 Corrección de criterio (registrada después de ejecutar la prueba)

La sección 1.5 exige que el ML supere a **ambas** baselines en las mismas filas. La regla de 1.8 se redactó, por descuido, comparando solo contra la log-lineal. La prueba se ejecutó con esa redacción. Al revisarla se detectó la inconsistencia, y se resuelve así: **prevalece el criterio de 1.5**, que es el más exigente y el del plan del equipo. En la sección 3 se reportan ambas lecturas y se indica cuál se cumple.

### 1.10 Variante con clima (pre-registrada el 2026-12-01, antes de ejecutarla)

Continuación del bloque por Omar, con apoyo de Claude. La tabla `datos/clima_estatal/noaa_state_climate_monthly_v1.csv` (NOAA nClimDiv, 2020-01 a 2025-12, 50 estados, sin DC; Alaska y Hawái sin HDD ni CDD) ya está en `main`. Su SHA-256 se verifica contra `datos/clima_estatal/manifest.json` y su esquema contra el contrato de Christian.

- **Una sola variante nueva, `ml_ancla_clima`:** las features de `ml_ancla` más (a) las normales de temperatura media, HDD y CDD del estado y mes objetivo, y (b) la anomalía de esas tres variables en el mes `t−12` respecto de su normal. Busca explicar el ruido climático del mismo mes del año previo, que arrastra el ancla (diagnóstico de la ronda 0).
- **Normales:** media por estado y mes con los años de clima de 2020 hasta el último año objetivo de entrenamiento (2020–2023 para validar 2024; 2020–2024 para la prueba 2025). El mes `t−12` siempre es anterior o igual al origen. **Nunca** se usa clima observado del año objetivo.
- **Faltantes:** DC (sin registro propio) y los HDD y CDD de Alaska y Hawái quedan vacíos. Se usa el soporte nativo de valores faltantes del `RandomForestRegressor` (scikit-learn ≥ 1.4), sin imputar con otro estado. Las filas evaluadas son las mismas 612 por partición que en las demás variantes.
- **Hiperparámetros:** la misma malla de 12 combinaciones, elegida con la validación 2024.
- **Segunda mirada a 2025:** las variantes `_r1` ya observaron 2025. Por eso la prueba de `ml_ancla_clima` se rotula como **evaluación exploratoria**: la conclusión de la sección 3.5 se mantiene y el modelo primario no se sustituye, gane quien gane. Las salidas llevan el sufijo `_r2` y no sobrescriben `_r1`.

**Regeneración de `_r1` (sin cambio de cifras).** Se añaden al resumen JSON la lista de `features` por variante y la `cobertura` (estados, periodos y filas por partición), y se fijan los saltos de línea LF en CSV y JSON para que los hashes no dependan del sistema operativo. Se vuelve a correr `--evaluar-test` solo para regenerar los archivos. El script es determinista: las predicciones deben salir idénticas a las versionadas, y se comprueba.

## 2. Reproducción

```bash
python scripts/modelo_ml_consumo_estatal.py                 # validación 2024
python scripts/modelo_ml_consumo_estatal.py --evaluar-test  # añade prueba 2025
```
Parte B:
```bash
python scripts/detectar_anomalias_resstock.py             # calibración en NY y candidatos observados
python scripts/detectar_anomalias_resstock.py --evaluar  # añade la evaluación en CO
```
Variante con clima de la Parte A (ronda `r2`, sección 1.10):
```bash
python scripts/modelo_ml_consumo_estatal.py --clima datos/clima_estatal/noaa_state_climate_monthly_v1.csv --evaluar-test
```
Dependencias de la Parte B: pandas y numpy. Versiones verificadas en Linux el 2026-12-01: Python 3.14, pandas 3.0.3, numpy 2.5.5, scikit-learn 1.9.1 y pyarrow 26.0.1 (solo para leer el Parquet). Todas las salidas se escriben con saltos de línea LF. Los flotantes del resumen JSON de la Parte A se redondean a 12 cifras significativas, porque el RandomForest en paralelo varía el último dígito entre corridas; las cifras publicadas no cambian. La reproducción en un clon limpio con un entorno nuevo (2026-12-01) dio salidas idénticas byte a byte.

Salidas de la Parte A en `datos/analitica_v2/`: `ml_predicciones_estatales_r1.csv`, `ml_metricas_por_estado_r1.csv`, `ml_resumen_r1.json` (la ronda 0 produjo los equivalentes `_v1`). Dependencias: pandas, numpy, scikit-learn.

## 3. Resultados de la Parte A

Entradas: `datos/eia_residencial_mensual.csv` (Final, 2018-01 a 2025-12) y `datos/demografia_estatal/energy_demography_state_year_v1.csv` (SHA-256 verificado contra su manifest). Salidas: `datos/analitica_v2/ml_*_r1.*`; el resumen JSON registra hashes de entradas, hiperparámetros, versiones y la malla completa.

### 3.1 Validación 2024 (entrenamiento con objetivos 2021–2023)

| Modelo | sMAPE mediana por estado | sMAPE agregado | Estados que superan a ambas baselines |
|---|---|---|---|
| Seasonal Naive | 6.88 | 6.71 | n/a |
| Log-lineal | 5.38 | 5.21 | n/a |
| RF calendario y rezagos | 5.50 | 5.76 | 14 |
| RF con demografía | 5.58 | 5.75 | 14 |
| RF con ancla | 5.19 | 5.12 | 22 |
| RF con ancla y demografía | 5.28 | 5.31 | 17 |

### 3.2 Prueba 2025 (reajuste con objetivos 2021–2024; ejecutada una sola vez)

| Modelo | sMAPE mediana por estado | sMAPE agregado | Estados que superan a ambas baselines |
|---|---|---|---|
| Seasonal Naive | 5.33 | **5.34** | n/a |
| Log-lineal | 5.32 | 5.62 | n/a |
| RF calendario y rezagos | 5.75 | 5.74 | 8 |
| RF con demografía | 5.66 | 5.84 | 8 |
| **RF con ancla (primario)** | **5.21** | 5.47 | 11 |
| RF con ancla y demografía | 5.26 | 5.53 | 10 |

### 3.3 Lectura según los criterios

- **Criterio de 1.8 (solo contra la log-lineal):** `ml_ancla` tiene menor sMAPE en la mediana (5.21 frente a 5.32) y en el agregado (5.47 frente a 5.62).
- **Criterio de 1.5 y 1.9 (contra ambas baselines), que prevalece:** **no se cumple.** En el agregado la Seasonal Naive (5.34) obtiene menor sMAPE que `ml_ancla` (5.47).

### 3.4 Incertidumbre (análisis posterior a la prueba, no preregistrado)

Remuestreo bootstrap de los 51 estados (5 000 réplicas, semilla 42) sobre la diferencia de sMAPE por estado, `ml_ancla` menos baseline (negativo favorece al ML):

| Comparación | Diferencia media (pp) | IC 95 % | Estados donde el ML es mejor |
|---|---|---|---|
| `ml_ancla` − log-lineal | −0.145 | [−0.362, 0.072] | 28 de 51 |
| `ml_ancla` − Seasonal Naive | +0.136 | [−0.150, 0.407] | 23 de 51 |

Ambos intervalos incluyen el 0.

### 3.5 Conclusión

El RF con ancla estacional es el modelo con menor sMAPE mediano por estado en 2025, pero **no hay evidencia de que supere a las baselines**: no cumple el criterio exigente y las diferencias no se distinguen de cero. Es comparable a ellas, no una mejora demostrada. La demografía no aporta de forma apreciable en ninguna variante. Los resultados describen un backtest histórico, no una proyección futura.

### 3.6 Limitaciones

- Una sola ventana de validación (12 meses) y una de prueba; 3–4 años de entrenamiento por estado.
- Optimismo de selección: la validación eligió entre cuatro variantes y 12 configuraciones, lo que explica que los estados donde el ML gana bajen de 22 (validación) a 11 (prueba). El año 2025 fue además más estable que 2024 (la Seasonal Naive pasó de 6.88 a 5.33), lo que reduce el margen de mejora.
- Los hiperparámetros elegidos quedaron en el extremo de la malla (`min_samples_leaf = 20`); no se amplió por la regla de una sola ronda.
- Sin clima: pendiente de la tabla estatal NOAA. La explicación de los errores concentrados en meses concretos no se pudo verificar.
- Población de un solo vintage del Censo (2025), con revisiones posteriores al origen.
- Las baselines entrenan desde 2018; los RF, con objetivos desde 2021.
- El bootstrap trata a los estados como independientes, aunque comparten clima regional; los intervalos son probablemente más estrechos de lo real.
- No se estimaron intervalos de predicción por mes.

### 3.7 Variante con clima (evaluación exploratoria, sección 1.10)

Salidas: `datos/analitica_v2/ml_*_r2.*`. Las seis variantes `_r1` dan cifras idénticas dentro de `_r2`; solo se añade `ml_ancla_clima`. Los hiperparámetros elegidos en validación son `min_samples_leaf = 20` y `max_features = 0.2`, otra vez en el extremo de la malla.

| Partición | `ml_ancla_clima`: sMAPE mediana / agregado | Mejor referencia del resto | Estados que superan a ambas baselines |
|---|---|---|---|
| Validación 2024 | 4.98 / 4.94 | `ml_ancla` 5.19 / 5.12 | 31 de 51 |
| Prueba 2025 (exploratoria) | **5.04** / 5.40 | Seasonal Naive 5.33 / **5.34** | 18 de 51 |

- Es la variante con menor sMAPE mediano por estado en ambas particiones, y supera a ambas baselines en más estados que `ml_ancla` (18 frente a 11 en 2025). Es coherente con la hipótesis de la ronda 0: el clima del mismo mes del año previo explica parte del ruido del ancla.
- **No cumple el criterio de 1.5:** en el agregado de 2025, la Seasonal Naive (5.34) sigue por debajo (5.40).
- Por ser una segunda mirada a 2025, la conclusión de 3.5 **no cambia** y `ml_ancla` sigue siendo el modelo primario. Una confirmación requeriría un periodo nuevo (2026), no disponible.
- DC no tiene clima propio, y Alaska y Hawái no tienen HDD ni CDD; esas filas usan el soporte nativo de faltantes del RandomForest.
- No se calculó bootstrap para esta variante.

## 4. Parte B — Anomalías en perfiles ResStock

### 4.1 Protocolo (fijado antes de ejecutar la evaluación)

Se versiona antes de ejecutar `--evaluar`. Los cambios posteriores se anotan en 4.1.9 con fecha y motivo.

**4.1.1 Entrada.** `datos/resstock_perfiles_piloto.parquet` (10 perfiles × 35 040 intervalos de 15 minutos, sin nulos, duplicados, saltos ni ceros) y el estado y tipo de vivienda de `datos/releases/resstock-seleccion-final-v2/resstock_seleccion_propuesta.csv`. Son 5 perfiles de Colorado y 5 de Nueva York. Los SHA-256 de ambas entradas se registran en el resumen JSON. No se modifica ni se versiona ningún dato fuente.

**4.1.2 Decisiones temporales** (según `contrato-dashboard-datos.md`, líneas 19–20, y `contrato-gold-propuesta.md`, líneas 15 y 22):
- `timestamp_fin_local` es el **fin** del intervalo en EST fijo (UTC−5), pese a su nombre. El inicio es el fin menos 15 minutos.
- Conversión: EST fijo → UTC → zona IANA del estado (`America/Denver` para CO, `America/New_York` para NY). Ambos estados están completos en una sola zona, por lo que no se usa el crosswalk por condado; el script se detiene ante cualquier otro estado.
- Hora local, tipo de día (lunes–viernes / fin de semana) y estación (DEF, MAM, JJA, SON) se derivan del **inicio** del intervalo en hora local.
- Agregación horaria: suma de 4 cuartos de hora por hora UTC. Con los desfases enteros de ambas zonas, la hora UTC coincide con la hora local. Una hora con menos de 4 cuartos se trata como faltante. En los datos reales las 8 760 horas de cada perfil están completas.
- **Faltantes** se definen sobre la rejilla UTC. Los cambios de horario (11 de marzo y 4 de noviembre de 2018: 23 y 25 horas locales) no generan faltantes.
- Bordes de Colorado: el año EST fijo abarca el 31 de diciembre de 2017 (8 intervalos) y el 31 de diciembre de 2018 (88 intervalos) en hora local. Se asignan por su mes local (estación DEF) y no se descartan.
- No se modelan días festivos: se comportan como fin de semana y pueden generar candidatos.

**4.1.3 Granularidad.** Horaria, siguiendo el contrato (§2.9: `min_run_hours`, `n_hours`, `n_obs` de 60 minutos). El plan del equipo sugería cuarto de hora «por ejemplo»; prevalece el contrato compartido.

**4.1.4 Patrón esperado.** Por perfil × estación × tipo de día × hora local: mediana y MAD escalado (×1,4826) del consumo horario. La escala es el máximo entre el MAD escalado, el 5 % de la mediana y 0,01 kWh. El patrón se ajusta sobre la propia serie analizada (detección retrospectiva, no pronóstico); en la evaluación sintética se ajusta sobre la copia con las inyecciones, de modo que el detector no ve datos limpios que el analista real no tendría.

**4.1.5 Reglas de detección.**
- `aumento`: puntuación robusta `z = (x − mediana) / escala ≥ z_up`.
- `caida`: razón `x / mediana ≤ ratio_down`.
- `faltante`: hora ausente en la rejilla UTC.
- Una **alerta** es una racha de al menos `min_run_hours` horas consecutivas del mismo tipo. Cada alerta es un caso, con `trigger_metric` y `trigger_value` (z máximo, razón mínima u horas faltantes).

**4.1.6 Inyección sintética.** En una copia en memoria; los datos originales no se alteran. Semilla 42, con un generador independiente por perfil (`[42, bldg_id]`). Por perfil, 36 eventos: 4 por cada combinación de categoría (`aumento`, `caida`) y magnitud, y 12 `faltante`.

| Categoría | low | mid | high |
|---|---|---|---|
| `aumento` | ×1,5 | ×2 | ×3 |
| `caida` | ×0,5 | ×0,2 | ×0,05 |

Duración de cada evento: 1, 2, 3, 6 o 12 horas (sorteada). Los eventos `faltante` eliminan las horas y no tienen magnitud (`all`). Separación mínima de 12 horas entre eventos y de 48 horas respecto de los bordes. Cada conjunto de 5 perfiles tiene 180 eventos (60 por categoría).

**4.1.7 Calibración y evaluación** (según el contrato, `calibration` = NY y `evaluation` = CO).
- Los parámetros `z_up` ∈ {3, 4, 5, 6, 8, 10}, `ratio_down` ∈ {0,7; 0,6; 0,5; 0,4; 0,3} y `min_run_hours` ∈ {1, 2, 3} se eligen **solo con los perfiles de NY**, por máximo F1 agrupado de las tres categorías. Desempate: menos alertas y luego orden de malla.
- La evaluación en CO se ejecuta **una sola vez** con esos parámetros (`--evaluar`). No se ajusta nada después de verla.
- La tabla de sensibilidad varía `min_run_hours` ∈ {1, 2, 3, 4, 6} sobre CO, con los demás parámetros fijos; es descriptiva.
- Un evento está *detectado* si una alerta de su misma categoría se solapa con él al menos una hora. Una alerta es *verdadera* si se solapa con un evento inyectado de su categoría; el resto son falsas. Esto incluye variaciones naturales de los datos, por lo que la precisión es conservadora.
- No se fija un umbral de éxito: se reportan recall y precisión por categoría y magnitud, tal cual.

**4.1.8 Salidas** (`datos/analitica_v2/`, alineadas con `contrato-gold-propuesta.md` §2.9; la conversión a JSON del tablero corresponde a Omar):

| Archivo | Tabla del contrato |
|---|---|
| `anomalias_resstock_metricas_v1.csv` | `gold_anomaly_metrics` |
| `anomalias_resstock_sensibilidad_v1.csv` | `gold_anomaly_sensitivity` |
| `anomalias_resstock_casos_v1.csv` | `gold_anomaly_cases` |
| `anomalias_resstock_serie_casos_v1.csv` | `gold_anomaly_case_series` |
| `anomalias_resstock_resumen_v1.json` | resumen: parámetros, malla, hashes, versiones, conteos |

Las alertas sobre los datos originales se publican como `kind = unlabeled_alert` (`is_synthetic = false`): son **candidatos sin etiqueta**, no fallas ni anomalías confirmadas. En los casos de tipo `faltante`, `observed_kwh` y `diff_kwh` quedan vacíos. En los casos sintéticos, los valores corresponden a las horas del evento inyectado.

**4.1.9 Cambios al protocolo.**

**Ronda 1 de la Parte B (2026-12-01, única; decidida solo con NY y registrada antes de modificar el script o ejecutar `--evaluar`).** Continuación del bloque por Omar, con apoyo de Claude.

Diagnóstico con el diseño inicial (parámetros calibrados `z_up = 10`, `ratio_down = 0.3`, `min_run_hours = 2`; solo perfiles de NY):
- Ningún evento de 1 hora se detecta en ninguna categoría (recall 0 en las tres), porque `min_run_hours = 2` también se aplica a las horas ausentes. Los faltantes de 2 o más horas se detectan todos.
- Los aumentos ×1,5 y ×2 casi no se detectan (recall ≤ 0,5 en todas las duraciones) y solo los ×3 de 3 o más horas superan 0,75.
- Los 202 candidatos de aumento sobre datos originales de NY caen en 126 días distintos y se concentran en mayo (48 días) y septiembre (56), los meses de transición: el patrón por estación completa mezcla semanas de calefacción y de aire acondicionado.
- Las colas de `z` son extremas (percentil 99,9 entre 32 y 97 según el perfil) y el consumo horario es muy asimétrico (asimetría 1,2–7,0); en logaritmo baja a 0,3–1,9.

Cambios (los tres juntos, sin más rondas):
1. **Faltantes sin racha mínima:** una sola hora ausente ya es alerta. `min_run_hours` se aplica solo a `aumento` y `caida`.
2. **Patrón con ventana móvil:** mediana y MAD de la misma hora local y tipo de día en los días situados a ±14 días del día local evaluado (incluido este), en lugar de la estación completa. La estación se conserva solo como etiqueta.
3. **Escala logarítmica para `aumento`:** `z = (ln x − mediana(ln x)) / max(1,4826 × MAD(ln x), 0,05)`, con la mediana y el MAD de la ventana móvil. `caida` sigue usando la razón `x / mediana`. Como `z` cambia de escala, su malla pasa a `z_up` ∈ {2, 3, 4, 5, 6, 8}. Las mallas de `ratio_down` y de `min_run_hours` no cambian, y el criterio de calibración tampoco: máximo F1 agrupado en NY.

Además, el script deja de imprimir y de guardar los candidatos observados de CO mientras no se use `--evaluar`. Los conteos de CO del diseño inicial (sección 4.2) ya se habían visto en una corrida de calibración y no se usaron en ninguna de estas decisiones.

**4.1.10 Limitaciones conocidas desde el diseño.**
- Solo 10 perfiles de 2 estados, y un solo año; no hay validación contra fallas o eventos reales.
- Los eventos sintéticos son multiplicativos y de duración corta; no representan toda la variedad de anomalías reales.
- Las alertas no inyectadas cuentan como falsas aunque algunas puedan ser variaciones genuinas del modelo (festivos, por ejemplo).
- Los parámetros pueden quedar en el borde de la malla; el resumen JSON lo señala.
- Sin intervalos de confianza: con 60 eventos por categoría y conjunto, las diferencias pequeñas no son concluyentes.

### 4.2 Resultados

**Diseño inicial (antes de la ronda 1; solo como registro).** Calibración en NY: `z_up = 10` y `ratio_down = 0.3`, dos parámetros en el borde de la malla, y `min_run_hours = 2`. F1 agrupado 0.38. Recall de aumento 0.30, caída 0.55 y faltante 0.72; precisión de aumento 0.09. Esa corrida imprimió también los candidatos observados de CO (134 de aumento y 286 de caída). Se vieron, pero no se usaron en ninguna decisión. El diagnóstico y los cambios están en 4.1.9.

**Parámetros de la ronda 1, elegidos solo con NY:** `z_up = 8` (z en logaritmo), `ratio_down = 0.3` y `min_run_hours = 3`. Los dos últimos quedan **en el borde** de sus mallas; `z_up` no. No se amplió la malla, por la regla de una sola ronda.

**Métricas sintéticas** (`anomalias_resstock_metricas_v1.csv`; 60 eventos por categoría y conjunto). La evaluación en CO se ejecutó una sola vez; su consola completa está en `anomalias_resstock_evaluacion_consola_v1.txt`.

| Categoría | Calibración NY: recall / precisión / alertas | Evaluación CO: recall / precisión / alertas |
|---|---|---|
| aumento | 0.183 / 0.172 / 64 | **0.017** / 0.056 / 18 |
| caída | 0.417 / 0.595 / 42 | 0.450 / 0.509 / 55 |
| faltante | 1.000 / 1.000 / 60 | 1.000 / 1.000 / 60 |
| aumento + caída | 0.300 / 0.340 / 106 | 0.233 / 0.397 / 73 |

Recall por magnitud en CO: aumento 0.00, 0.00 y 0.05 (×1.5, ×2 y ×3); caída 0.10, 0.70 y 0.55 (×0.5, ×0.2 y ×0.05).

**Sensibilidad a `min_run_hours` en CO** (`anomalias_resstock_sensibilidad_v1.csv`, descriptiva, con los demás parámetros fijos). Con 1 hora, el recall de caída sube a 0.72 a costa de 358 alertas, con precisión 0.13. Con 6 horas, la precisión de caída llega a 0.88, pero el recall baja a 0.25. El aumento no supera un recall de 0.18 con ningún valor.

**Lectura:**
- **Faltantes:** detección completa en ambos conjuntos, sin falsas alarmas, tras quitarles la racha mínima.
- **Caídas:** desempeño moderado y estable entre NY y CO (F1 0.49 y 0.48). Se detectan bien las caídas fuertes (×0.2 o menos); las de ×0.5 casi no.
- **Aumentos: el detector no funciona.** En CO detecta 1 de 60 eventos. La ronda 1 redujo las falsas alarmas (de 218 a 64 alertas de aumento en NY), pero la escala logarítmica, con su umbral alto, deja fuera aumentos de hasta ×3. El consumo horario de estas viviendas varía por sí mismo en esos órdenes, así que un aumento multiplicativo corto no se distingue de la variación normal con esta línea base. Es un **resultado negativo** y se reporta así.
- La mejora del F1 agrupado en NY (de 0.38 a 0.56) viene casi toda de los faltantes. En aumento y caída, el F1 de la ronda 1 (0.32) es comparable al del diseño inicial (0.27 en NY), no una mejora clara.

**Candidatos observados sobre los datos originales** (`kind = unlabeled_alert`; **no son fallas ni anomalías confirmadas**, porque la fuente es una simulación física): NY, 58 de aumento y 20 de caída; CO, 18 de aumento y 27 de caída. No hay faltantes en los datos reales.

**Salidas versionadas** (`datos/analitica_v2/`): 483 casos (360 sintéticos y 123 observados) y 6 034 filas de serie. Decisión de salida tomada después de la evaluación, sin cambio de métricas: el contexto de `serie_casos` se redujo de ±6 a ±4 horas para mantener el archivo por debajo de ~1 MB (pasa de 1.10 a 0.83 MB). Se comprobó que métricas, casos, sensibilidad, resumen y consola quedan idénticos byte a byte.

**Limitaciones adicionales:** una sola semilla de inyección y 60 eventos por categoría, sin intervalos de confianza; dos de los tres parámetros quedan en el borde de la malla; las cifras no se extrapolan a otros estados, tipos de vivienda ni años.
