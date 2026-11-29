# Modelo ML estatal y anomalías ResStock (Bloque 3)

**Responsable:** Diego Emilio Ortiz Vilchez · **Rama:** `feat/diego-ml-anomalias`
**Estado:** Parte A (ML) con protocolo fijado; Parte B (anomalías ResStock) pendiente.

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

## 2. Reproducción

```bash
python scripts/modelo_ml_consumo_estatal.py                 # validación 2024
python scripts/modelo_ml_consumo_estatal.py --evaluar-test  # añade prueba 2025
```
Salidas en `datos/analitica_v2/`: `ml_predicciones_estatales_r1.csv`, `ml_metricas_por_estado_r1.csv`, `ml_resumen_r1.json` (la ronda 0 produjo los equivalentes `_v1`). Dependencias: pandas, numpy, scikit-learn.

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

## 4. Parte B — Anomalías en perfiles ResStock
_(pendiente)_
