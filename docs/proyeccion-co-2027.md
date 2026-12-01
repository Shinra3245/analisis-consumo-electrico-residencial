# Proyección mensual 2027 de ventas residenciales EIA · solo Colorado

**Script:** `scripts/proyeccion_co_2027.py` · **Salidas:** `datos/analitica_v2/ml_proyeccion_co_2027_r1.csv` y `ml_proyeccion_co_2027_resumen_r1.json` · **Tabla Gold:** `gold_ml_co_projection_2027` (24 filas, solo `CO`) · **Vista:** Estimaciones, visible solo con Colorado seleccionado.

## Modelo y reutilización
Reutiliza sin modificar `scripts/modelo_ml_consumo_estatal.py`: variante `ml_ancla` (Random Forest global con referencia estacional), hiperparámetros elegidos en la validación 2024 (`ml_resumen_r2.json`) y entrenamiento con objetivos 2021–2025, solo meses EIA *Final*. Un constructor de variables para un estado sin objetivo reproduce `construir_filas` (diferencia 0) y las predicciones 2025 de `ml_predicciones_estatales_r2.csv` (diferencia relativa máx. 3e-11), lo que respalda la reutilización. La evaluación histórica 2024–2025 y sus tablas no cambian.

## Corte EIA
`datos/eia_residencial_mensual.csv`: EIA-861M, hoja Monthly-States, sector RES, consultada el 17-nov-2026 (`datos/README.md`). Último periodo del archivo: 2026-08.

| Meses de Colorado | Estado en el corte |
|---|---|
| hasta 2025-12 | Final (publicado, definitivo) |
| 2026-01 a 2026-08 | Preliminary (publicado, provisional; EIA puede revisarlo) |
| 2026-09 a 2026-12 | Faltantes (no existen en el corte) |

Ningún mes de 2026 es Final.

## Tratamiento de 2026 y dependencia
El origen de 2027 es diciembre de 2026, por lo que el modelo requiere doce meses de 2026. Ene–ago usan los preliminares sin ajuste; sep–dic se **estiman** con el mismo modelo (objetivo 2026, origen dic 2025), sin ceros ni observaciones inventadas. El modelo ajustado a meses Final tuvo sMAPE 6.73 % frente a los preliminares ene–ago 2026.
**Los 12 meses de 2027 dependen de esas estimaciones**: la ancla anual y el crecimiento del último año usan el total de 2026; además sep–dic 2027 las usan directamente como rezago de 12 meses (`dependency_scope`). Sensibilidad: otro escenario para sep–dic 2026 (2025 × razón preliminar ene–ago 2026 / ene–ago 2025) cambia cada mes de 2027 como máximo 0.70 % (`sensitivity_mwh`).

## Limitaciones
Es una proyección sin validación posterior; el modelo no demostró mejorar al método simple en la evaluación 2025. Los preliminares pueden revisarse. No se reentrena con 2026. Solo Colorado.
Reproducción: `python scripts/proyeccion_co_2027.py && python scripts/exportar_bloque3_tablero.py`.
