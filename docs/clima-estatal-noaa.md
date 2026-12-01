# Procesamiento de clima mensual estatal — NOAA/NCEI

## 1. Objetivo

Obtener, transformar y validar datos climáticos mensuales de Estados Unidos correspondientes al periodo 2020–2025.

El resultado permite incorporar información climática histórica al proyecto de análisis, predicción y detección de anomalías del consumo eléctrico residencial.

Este módulo proporciona una tabla independiente que puede relacionarse con los datos de EIA mediante el estado y el periodo mensual.

## 2. Fuente de información

**Proveedor:** National Oceanic and Atmospheric Administration (NOAA), National Centers for Environmental Information (NCEI).

**Dataset:** nClimDiv — Monthly U.S. Climate Divisional Database.

**Versión de archivos:** `v1.0.0-20261105`.

**Fecha de versión:** 5 de noviembre de 2026.

**Directorio de descarga:**

https://www.ncei.noaa.gov/monitoring-content/data/us/climdiv/monthly/current/

Archivos utilizados:

- `state-readme.txt`
- `climdiv-tmpcst-v1.0.0-20261105`
- `climdiv-pcpnst-v1.0.0-20261105`
- `climdiv-hddcst-v1.0.0-20261105`
- `climdiv-cddcst-v1.0.0-20261105`

Los archivos originales permanecen en `data/noaa_nclimdiv_raw/` y no se incluyen en Git.

Los tamaños y SHA-256 de los archivos descargados se registran en `datos/clima_estatal/manifest.json`.

## 3. Cobertura y granularidad

- **Periodo:** enero de 2020 a diciembre de 2025.
- **Frecuencia:** mensual.
- **Geografía:** 50 estados de Estados Unidos.
- **Granularidad:** una fila por estado y mes.
- **Clave primaria lógica:** `state_code`, `period`.
- **Registros generados:** 3,600.
- **Meses por estado:** 72.

Washington D. C. no aparece como registro estatal independiente en los cuatro archivos NOAA seleccionados y, por tanto, no se crea una fila artificial.

Los registros regionales y nacionales incluidos en los archivos originales fueron excluidos del procesamiento.

## 4. Variables y unidades

| Columna | Descripción | Unidad |
|---|---|---|
| `state_fips` | Código estatal Census/FIPS | Texto de dos dígitos |
| `state_code` | Abreviatura del estado | Texto |
| `period` | Periodo mensual | YYYY-MM |
| `temperature_mean_c` | Temperatura media mensual | °C |
| `precipitation_mm` | Precipitación mensual | mm |
| `hdd` | Grados-día mensuales de calefacción | °F-día, base 65 °F |
| `cdd` | Grados-día mensuales de enfriamiento | °F-día, base 65 °F |
| `climate_data_status` | Clasificación interna de completitud y revisión | Texto |
| `climate_source` | Fuente climática | Texto |
| `climate_vintage` | Fecha de versión de los datos | YYYY-MM-DD |
| `source_version` | Versión del archivo fuente | Texto |

Las transformaciones aplicadas son:

**Temperatura:**

`°C = (°F - 32) × 5 / 9`

**Precipitación:**

`mm = pulgadas × 25.4`

Los valores HDD y CDD se conservan en sus unidades originales, sin convertirlos a grados-día Celsius ni recalcularlos desde la temperatura media mensual.

Según la documentación de NOAA, los grados-día del producto utilizan ponderaciones poblacionales asociadas al Censo de 2010. Por ello, su metodología de agregación no debe confundirse con el promedio espacial de temperatura.

## 5. Tratamiento de valores faltantes

Se identificaron las siguientes limitaciones:

| Estado | Temperatura | Precipitación | HDD | CDD |
|---|---|---|---|---|
| Alaska (AK) | Disponible | Disponible | Faltante | Faltante |
| Hawái (HI) | Disponible | Disponible | Faltante | Faltante |

En Hawái, los archivos seleccionados no contienen registros HDD/CDD estatales.

En Alaska, los registros HDD/CDD contienen el marcador NOAA `-9999`, que representa información ausente.

Estos valores se convierten en campos vacíos dentro del CSV final.

**Los valores faltantes no se reemplazan por cero**, ya que cero es un valor legítimo de grados-día y no significa ausencia de datos.

Los faltantes observados son:

- HDD: 144 registros.
- CDD: 144 registros.
- Temperatura: 0 registros.
- Precipitación: 0 registros.

## 6. Estados de calidad

La columna `climate_data_status` utiliza etiquetas definidas por nuestro procesamiento:

| Estado interno | Registros |
|---|---:|
| `complete_historical` | 2,880 |
| `complete_revisable` | 576 |
| `partial_historical` | 120 |
| `partial_revisable` | 24 |

Las etiquetas `complete` y `partial` indican si están disponibles las cuatro métricas o si faltan HDD/CDD.

La etiqueta `revisable` identifica los registros de 2025 dentro de la clasificación operativa de este módulo.

**Estas etiquetas no son indicadores oficiales `Final` o `Preliminary` emitidos por NOAA.** Los datos climáticos pueden revisarse conforme a las políticas de actualización del proveedor.

## 7. Validaciones realizadas

Se ejecutaron las siguientes verificaciones sobre el CSV:

| Comprobación | Resultado |
|---|---|
| Columnas del contrato | Correctas |
| Cantidad de registros | 3,600 |
| Estados diferentes | 50 |
| Meses por estado | 72 |
| Claves duplicadas | 0 |
| HDD faltantes | 144 |
| CDD faltantes | 144 |
| Temperatura mínima | −21.333 °C |
| Temperatura máxima | 31.056 °C |
| Precipitación mínima | 0.000 mm |
| Precipitación máxima | 381.508 mm |

Se verificó que los valores se encontraran dentro de los rangos de plausibilidad establecidos y que no existieran precipitaciones ni grados-día negativos válidos.

Estas comprobaciones constituyen controles de calidad del procesamiento; no sustituyen las validaciones científicas realizadas por NOAA.

## 8. Comparación de cobertura con EIA

Para verificar la compatibilidad se utilizó:

`datos/eia_residencial_mensual.csv`

Se seleccionaron los registros del sector residencial (`RES`) correspondientes a 2020–2025.

Resultados:

| Métrica | Cantidad |
|---|---:|
| Filas climáticas NOAA | 3,600 |
| Filas EIA residenciales | 3,672 |
| Filas EIA con estado Final | 3,672 |
| Coincidencias estado-mes | 3,600 |
| Claves solo presentes en EIA | 72 |
| Claves solo presentes en NOAA | 0 |

Las 72 claves exclusivas de EIA corresponden a Washington D. C.

La comparación demuestra que todos los registros climáticos generados tienen una clave correspondiente en EIA. No significa que todas las variables climáticas estén completas.

El archivo EIA se utilizó únicamente para comparar cobertura; **no fue modificado ni combinado con el CSV NOAA**.

## 9. Reproducción del procesamiento

**Requisito:** Python 3.11 o una versión compatible.

El script utiliza exclusivamente módulos de la biblioteca estándar de Python.

Desde la raíz del repositorio, descargar los cinco archivos NOAA indicados en la sección 2 y colocarlos en:

`data/noaa_nclimdiv_raw/`

Después ejecutar:

```powershell
python scripts/preparar_clima_estatal.py
```

El programa genera automáticamente:

- `datos/clima_estatal/noaa_state_climate_monthly_v1.csv`
- `datos/clima_estatal/manifest.json`

El manifiesto contiene la procedencia, versiones, hashes SHA-256, tamaños, conteos, columnas, cobertura y unidades.


### Validacion reproducible de los entregables

Una vez generado el CSV y su manifiesto, se puede
ejecutar la validacion sin regenerar los archivos:

```powershell
python scripts/preparar_clima_estatal.py --validar
```

Esta opcion comprueba:

- El contrato de columnas del CSV.
- La cobertura de 50 estados y 72 meses por estado.
- La ausencia de registros duplicados.
- La correspondencia entre estados y codigos FIPS.
- Los rangos de temperatura, precipitacion y grados-dia.
- Los 144 faltantes esperados de HDD y CDD.
- La consistencia de las etiquetas internas de calidad.
- El numero de filas, tamano y SHA-256 del manifiesto.
- Los tamanos y hashes de las fuentes NOAA disponibles localmente.

La validacion funciona sin los archivos originales de NOAA
si el CSV y el manifiesto estan disponibles. En ese caso,
la integridad del CSV se comprueba, pero la verificacion
de las fuentes originales se informa como incompleta.

En la ejecucion local verificada:

- Registros: 3,600.
- Duplicados: 0.
- Fuentes originales verificadas: 5 de 5.
- Codigo de salida: 0.

La opcion `--validar` no modifica el CSV ni el manifiesto.

En la ejecución verificada, el CSV generado tuvo:

- **Filas:** 3,600.
- **Tamaño:** 327,868 bytes.
- **SHA-256:** `d2072235468de26779fbeaf53e371db4c5bc9dae4834c97c53df69cc7372d1f5`.

La reproducción exacta requiere los mismos archivos originales correspondientes a la versión del 5 de noviembre de 2026.

## 10. Limitaciones y consideraciones para predicción

1. Los datos son observaciones climáticas históricas, no pronósticos meteorológicos.
2. Washington D. C. no cuenta con una fila independiente en esta entrega.
3. Alaska y Hawái carecen de HDD/CDD utilizables en los archivos seleccionados.
4. Los datos de 2025 están identificados como revisables en este procesamiento.
5. Las observaciones puntuales de Open-Meteo se mantienen separadas: no representan promedios climáticos estatales.
6. No se realiza una unión artificial con la muestra ResStock.
7. Para modelos de predicción anticipada no debe utilizarse el clima observado del mes objetivo como si se conociera antes de realizar la predicción.

Diego podrá utilizar esta tabla como fuente climática histórica. Para predicciones futuras tendrá que definir variables disponibles en la fecha de emisión, como normales calculadas exclusivamente con datos de entrenamiento.


### 10.1. Alcance de la muestra Open-Meteo

El proyecto también dispone de una muestra meteorológica
obtenida mediante Open-Meteo, que contiene información de
dos puntos geográficos durante siete días del año 2018.

Esta muestra tiene un alcance espacial y temporal limitado,
por lo que no representa las condiciones climáticas de
todos los estados de Estados Unidos.

Por esta razón, los datos de Open-Meteo se mantienen
separados del conjunto NOAA/NCEI nClimDiv.

No se utilizan para sustituir valores climáticos estatales
faltantes ni para generar promedios estatales artificiales.

El conjunto NOAA constituye la fuente climática histórica
estatal utilizada en esta etapa del proyecto.


### 10.2. Uso futuro de Open-Meteo Forecast

Como posible ampliacion del proyecto, se contempla
utilizar Open-Meteo Forecast para incorporar pronosticos
meteorologicos de corto plazo.

Estos datos permitirian consultar variables como
temperatura y precipitacion pronosticadas para
ubicaciones geograficas especificas.

Su integracion podria aportar contexto meteorologico
a futuros modelos de prediccion del consumo electrico.

Sin embargo, deberan considerarse las siguientes reglas:

- Identificar las coordenadas de cada ubicacion consultada.
- Registrar la fecha de emision del pronostico.
- Registrar el horizonte temporal del pronostico.
- Diferenciar datos pronosticados de observaciones reales.
- No utilizar datos observados del futuro para entrenar
  o evaluar predicciones como si fueran conocidos antes.
- No interpretar el pronostico de una ciudad como el
  comportamiento climatico de todo un estado.
- Si se utiliza una ciudad como referencia, identificarla
  expresamente como un proxy local y documentar sus
  limitaciones.

Esta integracion corresponde a una posible etapa futura.
No forma parte del procesamiento NOAA implementado
en la presente entrega.

El dataset NOAA 2020-2025 se mantiene como informacion
climatica historica estatal, independiente de los
pronosticos meteorologicos de corto plazo.

## 11. Entregables

- Script de procesamiento: `scripts/preparar_clima_estatal.py`.
- CSV climático: `datos/clima_estatal/noaa_state_climate_monthly_v1.csv`.
- Manifiesto: `datos/clima_estatal/manifest.json`.
- Documentación: `docs/clima-estatal-noaa.md`.

La integración de estos datos al dashboard, así como su publicación en S3, corresponde a Omar.

## 12. Referencias

- NOAA/NCEI, *Climate Division Datasets (nClimDiv)*: https://www.drought.gov/data-maps-tools/climate-division-datasets-nclimdiv
- NOAA/NCEI, directorio de datos mensuales: https://www.ncei.noaa.gov/monitoring-content/data/us/climdiv/monthly/current/
- NOAA, documentación `state-readme.txt`, incluida en la versión descargada.
## Consulta en el tablero

En la vista **Clima**, elegir un estado y un periodo entre enero de 2020 y diciembre de 2025. La tabla muestra temperatura media en °C, precipitación en mm, grados-día en las unidades originales de NOAA y ventas residenciales de EIA en MWh. El cruce por estado y mes encontró exactamente una observación final de EIA por cada uno de los 3,600 registros de NOAA. DC queda fuera de esta serie climática. Alaska y Hawái muestran un guion para los grados-día que faltan.

El generador del paquete Gold v2 conserva los estados histórico y sujeto a revisión que declara NOAA. La consulta mensual y la muestra horaria de Open-Meteo en Colorado aparecen por separado.

### Comparación horaria del piloto de Colorado

La vista Clima también compara 163 horas comunes de enero de 2018. El generador toma el inicio de cada intervalo de ResStock (marca final menos 15 minutos), convierte de EST fijo a UTC y suma cuatro intervalos por vivienda. Luego promedia las cinco viviendas simuladas del piloto de Colorado y muestra las temperaturas Open-Meteo de Denver y Grand Junction en la misma hora UTC. La primera hora común es el 1 de enero a las 05:00 UTC y la última es el 7 de enero a las 23:00 UTC. Las temperaturas son referencias regionales y la comparación es descriptiva.
