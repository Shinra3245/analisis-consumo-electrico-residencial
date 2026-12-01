# Traspaso y pendientes — Bloque 3 (Diego): modelo ML estatal y anomalías ResStock

> **Archivo temporal de traspaso.** Resume el estado de la rama `feat/diego-ml-anomalias` y lo que falta para cerrar el Bloque 3 según [`division-bloques-equipo-v2.md`](division-bloques-equipo-v2.md), sección 5. El plan limita los cambios del bloque a cuatro rutas y este archivo no es una de ellas, por lo que **se elimina antes de abrir el PR**.
>
> Corte: 2026-12-01 · Responsable original: Diego Emilio Ortiz Vilchez · Coordinación e integración: Omar.

## 1. Estado actual

| Componente | Estado | Dónde está |
|---|---|---|
| Parte A: RF global contra Seasonal Naive y log-lineal, origen móvil | **Hecha** con población y densidad. Faltan clima y metadatos del JSON (A1–A5) | `scripts/modelo_ml_consumo_estatal.py`, `datos/analitica_v2/ml_*_r1.*`, `docs/modelo-ml-y-anomalias.md` secciones 1 y 3 |
| Parte B: protocolo | **Fijado y versionado** | `docs/modelo-ml-y-anomalias.md` sección 4.1 |
| Parte B: script del detector | Escrito, probado con datos sintéticos de formato real y calibrado en NY. **La línea base actual es insuficiente** (ver 4.2) | `scripts/detectar_anomalias_resstock.py` |
| Parte B: evaluación en Colorado | **No ejecutada, a propósito** | n/a |
| Parte B: sección 4.2 de resultados | Pendiente | `docs/modelo-ml-y-anomalias.md` |
| Pull Request | **No abierto** | n/a |

## 2. Reglas del plan que condicionan lo que falta

- **Alcance (sección 5 del plan):** solo se tocan `scripts/modelo_ml_consumo_estatal.py`, `scripts/detectar_anomalias_resstock.py`, `datos/analitica_v2/` y `docs/modelo-ml-y-anomalias.md`. No se modifican `tablero/`, el manifest, `README.md`, AWS ni los scripts de Brian y Christian.
- **Una rama por persona (sección 1, regla 2):** quien continúe este trabajo debe coordinar con Omar cómo hacerlo (rama propia basada en esta, o colaboración sobre ella) y dejar constancia de la autoría en el PR.
- **No se versionan datos fuente.** Los derivados pequeños sí, con procedencia justificada.
- **Disciplina metodológica del bloque (ver sección 6 de este archivo):** ningún ajuste después de ver una evaluación; cada cambio de protocolo se documenta y se commitea antes de ejecutar.

## 3. Pasos pendientes

### Parte B — anomalías ResStock (prioridad)

- [ ] **B1. Diagnóstico solo con los perfiles de NY.** Ejecutar el fragmento de la sección 5.1 de este archivo. Responde: recall por duración del evento (faltantes), recall por magnitud (¿se detecta ni siquiera el ×3?), concentración de candidatos por día, estación y hora, y dispersión relativa de la línea base. *No mirar resultados de Colorado.*
- [ ] **B2. Una sola ronda de ajuste, decidida con lo visto en NY.** Candidatas, según el diagnóstico:
  1. `min_run_hours` aplicable solo a `aumento` y `caida`; una hora ausente es alerta por sí sola.
  2. Línea base con ventana móvil: mediana y MAD de la misma hora y tipo de día en los ±14 días vecinos, en lugar de la estación completa.
  3. Revisar la escala (por ejemplo, trabajar en logaritmo) si el diagnóstico muestra colas muy asimétricas.

  Registrar la decisión en la sección **4.1.9** del documento y **commitearla antes de tocar el script o Colorado**.
- [ ] **B3. Implementar, probar y regenerar la calibración en NY.** Criterios de salida: dos corridas con los mismos hashes; claves primarias únicas de `case_id` y `(case_id, timestamp_start_est)`; JSON estricto (sin `NaN`); datos originales intactos tras la inyección. Además, que el script **deje de imprimir** los conteos de candidatos observados del conjunto de evaluación mientras no se use `--evaluar` (ya se vieron una vez, ver 4.2, y no deben influir en decisiones).
- [ ] **B4. Ejecutar `--evaluar` una sola vez** y guardar la salida completa de consola.
- [ ] **B5. Redactar la sección 4.2 del documento:** métricas por categoría y magnitud (calibración y evaluación), tabla de sensibilidad, parámetros elegidos y si quedaron en el borde de la malla, candidatos observados con su conteo (sin llamarlos fallas), limitaciones. Sin extrapolar a otros estratos.
- [ ] **B6. Versionar las salidas pequeñas** `datos/analitica_v2/anomalias_resstock_*_v1.*`. Revisar tamaños con `ls -la`: el plan pide resúmenes pequeños. Si `serie_casos` supera aproximadamente 1 MB, reducir `CONTEXTO_H` o limitar los candidatos observados a los de mayor |score| y documentarlo como decisión de salida (no cambia ninguna métrica).

### Parte A — ML estatal

- [ ] **A1. Completar `ml_resumen_*.json`** con lo que pide el plan (Parte A, paso 7) y hoy falta: lista de `features` por variante y `cobertura` (estados, periodos y filas por partición).
- [ ] **A2. Saltos de línea reproducibles.** En Windows, `to_csv` y `write_text` escriben CRLF y los hashes difieren entre máquinas. Fijar `lineterminator="\n"` y escribir el JSON con `newline="\n"` (ya está así en el script de la Parte B).
- [ ] **A1 y A2 se hacen juntos:** volver a correr `--evaluar-test` solo para regenerar los archivos. El script es determinista, así que las **cifras deben salir idénticas** (comparar `ml_predicciones_estatales_r1.csv` ignorando saltos de línea). No es una nueva evaluación ni un ajuste; anotarlo en el PR y actualizar los hashes.
- [ ] **A3. Lector de clima por ruta configurable (`--clima`).** Validar esquema del contrato (`state_fips, state_code, period, temperature_mean_c, precipitation_mm, hdd, cdd, climate_data_status, climate_source, climate_vintage, source_version`) y el SHA-256 contra `datos/clima_estatal/manifest.json`. Probarlo con un fixture temporal **fuera del repo**, claramente sintético. Ninguna cifra sintética se presenta como resultado.
- [ ] **A4. Esperar el PR de Christian en `main`.** Comprobar con `git fetch origin && git log origin/main -- datos/clima_estatal`.
- [ ] **A5. Protocolo de la variante con clima, pre-registrado** (nueva sección 1.10 y commit antes de ejecutar). Reglas: solo normales por estado y mes calculadas con el periodo de entrenamiento, o variables conocidas en el origen; **nunca** clima observado del mes objetivo. **Cuestión a decidir y documentar:** el año 2025 ya fue observado por las variantes existentes, así que evaluar el clima sobre 2025 es una segunda mirada. Recomendación: rotularlo como evaluación exploratoria, mantener la conclusión de 3.5 y no reemplazar el modelo primario salvo que se documente la excepción.
- [ ] **A6. Ejecutar la variante con clima** (salidas con sufijo `_r2`, para no sobrescribir `_r1`) y añadir los resultados a la sección 3 del documento.
- [ ] **A7. Si el PR de Christian aún no está integrado al abrir el PR:** declarar con claridad «validación de interfaz realizada; evaluación real con clima pendiente de integración» (criterio de aceptación del plan). Omar no marca la etapa ML como integrada hasta ejecutar con las tablas reales.

### Pull Request

- [ ] **R1. Eliminar** `docs/traspaso-bloque-3-diego.md` del árbol antes del PR.
- [ ] **R2. Verificar alcance:** `git diff main --name-only` solo debe listar las cuatro rutas del bloque.
- [ ] **R3. Higiene:** `git status --short` limpio salvo lo que se agrega; `git diff --check`; sin credenciales, URLs prefirmadas ni IDs de cuenta; sin datos fuente.
- [ ] **R4. Rellenar la plantilla del PR** (sección 7 de este archivo) con los conteos y hashes vigentes.
- [ ] **R5. Pedir revisión a una persona distinta del autor.** El PR debe poder revisarse sin abrir el dashboard ni AWS.
- [ ] **R6. Autochequeo con la lista de la sección 9 del plan:** parte de `main` actualizado, ámbito acotado, fuentes documentadas, hashes reproducibles, sintético distinto de real, ninguna métrica con información posterior al origen, frontend intacto.

### Después del merge (responsabilidad de Omar, sección 6.C del plan)

- Reproducir las métricas en un entorno limpio con las tablas reales de Brian y Christian ya integradas.
- Integrar las salidas al dashboard (Gold v2) y publicar los artefactos autorizados en S3.

## 4. Estado técnico vigente

### 4.1 Parte A — resultados registrados (detalle en el documento, sección 3)

Prueba 2025, sMAPE (mediana por estado / agregado): Seasonal Naive 5.33 / 5.34; log-lineal 5.32 / 5.62; **RF con ancla (primario) 5.21 / 5.47**; RF con ancla y demografía 5.26 / 5.53; RF calendario y rezagos 5.75 / 5.74; RF con demografía 5.66 / 5.84.

Conclusión registrada: el RF con ancla es comparable a las baselines, **sin mejora demostrada** (no supera a ambas en el agregado; los IC95 % del bootstrap incluyen 0). La demografía no aporta de forma apreciable.

Archivos versionados (al momento del corte; cambian si se aplica A1/A2):

| Archivo | Líneas | SHA-256 |
|---|---|---|
| `ml_metricas_por_estado_r1.csv` | 103 | `1b8431c35e353fc9fcb78e1530521a9cb597e65549954dc674f10fc0c21c9377` |
| `ml_predicciones_estatales_r1.csv` | 1 225 | `9fa3e71552d2874c0788c23b2a86358d82326b61c6e8155979cf3d805e7213ca` |
| `ml_resumen_r1.json` | 456 | `e925b7bff5d08f7c59741a547e2b0a96756a16104c5a0d92038bac6d478bb53b` |

Los hashes se calcularon en Windows; con otros saltos de línea pueden diferir (ver A2).

### 4.2 Parte B — calibración en NY con el diseño actual

Parámetros elegidos: `z_up = 10` (máximo de la malla), `ratio_down = 0.3` (mínimo), `min_run_hours = 2`. **Dos de tres en el borde:** el detector necesita ser lo más estricto posible y aun así el F1 agrupado es 0.38.

| Categoría | Recall | Precisión | Alertas |
|---|---|---|---|
| aumento | 0.300 | 0.087 | 218 |
| caída | 0.550 | 0.607 | 56 |
| faltante | 0.717 | 1.000 | 43 |

- Candidatos observados sobre datos originales de NY: 202 de aumento y 25 de caída. Hipótesis **sin verificar**: la línea base por estación no captura variación de varios días (clima), y la tabla estatal mensual de Christian tampoco la explicaría por su granularidad.
- El recall de faltantes parece efecto de `min_run_hours = 2` (los eventos de 1 hora no pueden dispararse); el diagnóstico B1 debe confirmarlo.
- Los conteos de candidatos observados de Colorado (134 de aumento, 286 de caída) se imprimieron en la corrida de calibración y ya se vieron. **No se usan para decidir.** La evaluación sintética en Colorado sigue sin ejecutarse.

### 4.3 Perfiles de entrada (Parte B)

Parquet `datos/resstock_perfiles_piloto.parquet`: 10 perfiles × 35 040 intervalos, sin nulos, duplicados, saltos ni ceros. Estados de la selección v2:

- CO (evaluación): 259599, 464397, 318605, 322730, 50886.
- NY (calibración): 45000, 528848, 60178, 424561, 310076.

`timestamp_fin_local` es el **fin** de un intervalo de 15 minutos en EST fijo (UTC−5), aunque su nombre sugiera hora local. Los detalles temporales están en la sección 4.1.2 del documento.

## 5. Comandos útiles

### 5.1 Diagnóstico B1 (solo NY)

```bash
.venv/Scripts/python.exe - <<'EOF'
import sys; sys.path.insert(0, "scripts")
import detectar_anomalias_resstock as d, numpy as np, pandas as pd
p, meta = d.cargar(d.PARQUET, d.SELECCION)
ny = d.construir_rejilla(p, meta).query("estado == 'NY'").reset_index(drop=True)   # SOLO calibración
par = dict(z_up=10.0, ratio_down=0.3, min_run_hours=2)

inj, ev = d.inyectar(ny, d.SEMILLA); inj = d.ajustar_baseline(inj)
evm, runs = d.emparejar(inj, ev, d.detectar(inj, **par))
print("Recall por categoría y duración del evento (h):")
print(evm.pivot_table(index="categoria", columns="n_horas", values="detectado", aggfunc="mean").round(2))
print("\nRecall aumento/caída por magnitud y duración:")
print(evm[evm.categoria != "faltante"].pivot_table(index=["categoria", "magnitud"], columns="n_horas", values="detectado", aggfunc="mean").round(2))

fo = d.ajustar_baseline(ny.assign(kwh=ny.kwh_orig))
r = d.resumir_runs(fo, d.detectar(fo, **par))
a = fo.iloc[r[r.categoria == "aumento"].idx0]
print("\nCandidatos de aumento en datos originales NY: por perfil / por estación / días distintos")
print(a.groupby("bldg_id").size().to_dict(), a.estacion.value_counts().to_dict(), a.inicio_local_txt.str[:10].nunique())
print("Horas locales más frecuentes:", a.hora_local.value_counts().head(6).to_dict())
print("\nEscala/mediana por perfil (dispersión de la línea base relativa):")
print((fo.escala / fo.base).groupby(fo.bldg_id).median().round(2).to_dict())
print("z: percentiles 50/99/99.9 por perfil")
print(fo.groupby("bldg_id").z.quantile([.5, .99, .999]).unstack().round(1))
EOF
```

### 5.2 Entorno

Python 3.12.10 en un entorno virtual local (`.venv`, no versionado). Versiones usadas: pandas 3.0.3, numpy 2.5.5, scikit-learn 1.9.1, pyarrow 26.0.1 (solo para leer el Parquet).

```bash
python -m venv .venv
.venv/Scripts/python.exe -m pip install pandas==3.0.3 pyarrow==26.0.1 numpy scikit-learn
```

El bloque no modifica los `requirements-*.txt` existentes (son de otros bloques); las dependencias se declaran en el documento.

### 5.3 Reproducción

```bash
.venv/Scripts/python.exe scripts/modelo_ml_consumo_estatal.py                 # validación 2024
.venv/Scripts/python.exe scripts/modelo_ml_consumo_estatal.py --evaluar-test  # añade prueba 2025
.venv/Scripts/python.exe scripts/detectar_anomalias_resstock.py               # calibración en NY y candidatos
.venv/Scripts/python.exe scripts/detectar_anomalias_resstock.py --evaluar     # añade evaluación en CO
```

## 6. Disciplina metodológica que debe mantenerse

1. **Protocolo antes de ejecutar.** Todo cambio se registra en el documento (1.7 y 1.9 para la Parte A, 4.1.9 para la Parte B) y se commitea **antes** de correr la evaluación correspondiente.
2. **Una sola evaluación final por parte.** `--evaluar-test` (2025) y `--evaluar` (Colorado) son las evaluaciones independientes. Los reajustes para regenerar salidas son deterministas y no cambian cifras.
3. **Hiperparámetros y umbrales se eligen solo con validación (Parte A) o con NY (Parte B).**
4. **Resultados negativos se reportan tal cual.** El ML no se declara mejor si no supera a **ambas** baselines.
5. **Sintético y observado, separados.** Los candidatos sobre datos originales no son fallas ni anomalías confirmadas.
6. **Ninguna variable posterior al origen de predicción.** El clima solo entra como normales calculadas con entrenamiento.
7. **Los análisis posteriores a una evaluación se rotulan como tales** (por ejemplo, el bootstrap de la sección 3.4).

## 7. Plantilla del PR (prellenada)

```text
Bloque/responsable: Bloque 3 — Diego Emilio Ortiz Vilchez (continuación: <nombre, si aplica>)
Objetivo y alcance: modelo ML estatal de ventas residenciales mensuales (RandomForest global,
  comparado en las mismas filas con Seasonal Naive y log-lineal) y detección de candidatos de
  anomalía en 10 perfiles ResStock con evaluación sintética. No incluye dashboard ni AWS.
Fuentes, vintage y licencias/atribución:
  - EIA-861M, hoja Monthly-States, vía datos/eia_residencial_mensual.csv (acceso 2026-11-17).
  - Demografía: datos/demografia_estatal/energy_demography_state_year_v1.csv
    (source_version v1-bbc916d22b5c4260, Census PEP Vintage 2025; SHA-256 verificado contra su manifest).
  - ResStock 2025 Release 1, AMY 2018, upgrade=0 (10 perfiles; CC BY 4.0, ver docs/decision-publicacion-datos.md).
  - Clima estatal NOAA: <pendiente de integración del PR de Christian / incluido>.
Archivos de entrada y salida: <completar con las rutas finales>
Cobertura: 51 jurisdicciones; EIA Final 2018-01 a 2025-12; objetivos de entrenamiento desde 2021;
  validación 2024, prueba 2025. ResStock: 10 perfiles, un año, CO y NY.
Comando reproducible: ver docs/modelo-ml-y-anomalias.md, sección 2.
Filas/bytes/SHA-256: <completar con los valores vigentes tras A1/A2 y B6>
Controles y resultado: ver docs/modelo-ml-y-anomalias.md, secciones 3 y 4.2.
Limitaciones/no verificado: ver secciones 3.6 y 4.1.10 del documento.
Servicios AWS usados: ninguno.
Capturas o evidencia: no aplica (sin cambios de dashboard).
Checklist de criterios del bloque: <marcar contra la sección 5 del plan>
```

## 8. Qué no hacer

- No editar `tablero/`, `README.md`, documentos de AWS ni los scripts de Brian y Christian.
- No subir `.venv`, datos fuente, el Parquet original ni capturas con identificadores.
- No usar `--force`, ni mezclar ramas de otro integrante.
- No ejecutar `--evaluar` (Colorado) ni `--evaluar-test` (2025) para «probar» una idea: son evaluaciones finales.
- No describir un candidato observado como falla real, ni presentar cifras de fixtures como resultados.
