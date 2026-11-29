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
3. **`RandomForestRegressor` global** (300 árboles, semilla 42) en dos variantes, con y sin demografía, para medir qué aporta ese grupo.

Hiperparámetros: malla de 9 combinaciones (`min_samples_leaf` ∈ {1, 3, 5}, `max_features` ∈ {0.33, 0.6, 1.0}), elegidos por sMAPE agregado en la validación 2024.

### 1.5 Métricas y criterio de conclusión
MAE, RMSE y sMAPE por estado y agregadas, para cada partición. El ML solo se declara mejor si supera a **ambas** baselines en las mismas filas; si no las supera, se reporta así.

### 1.6 Limitaciones conocidas desde el diseño
- Una sola ventana de validación de 12 meses y 3–4 años de entrenamiento por estado.
- La población proviene de un solo vintage del Censo (2025), con revisiones posteriores al origen.
- Las baselines entrenan con más historia (desde 2018) que el ML (objetivos desde 2021). Es una diferencia de diseño, no una igualdad de condiciones.
- 2020 (COVID) forma parte de los rezagos del entrenamiento.
- El resultado es un backtest histórico, no una proyección futura.

### 1.7 Cambios al protocolo
_(ninguno hasta la fecha)_

## 2. Reproducción

```bash
python scripts/modelo_ml_consumo_estatal.py                 # validación 2024
python scripts/modelo_ml_consumo_estatal.py --evaluar-test  # añade prueba 2025
```
Salidas en `datos/analitica_v2/`: `ml_predicciones_estatales_v1.csv`, `ml_metricas_por_estado_v1.csv`, `ml_resumen_v1.json`. Dependencias: pandas, numpy, scikit-learn.

## 3. Resultados
_(se completan después de ejecutar el script con los datos reales)_

## 4. Parte B — Anomalías en perfiles ResStock
_(pendiente)_
