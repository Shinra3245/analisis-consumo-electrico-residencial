
import csv

import csv
import hashlib
import json
from collections import Counter

from collections import Counter
from decimal import Decimal, InvalidOperation
from pathlib import Path


BASE = Path(__file__).resolve().parents[1]

RUTA_RAW = BASE / "data" / "noaa_nclimdiv_raw"

RUTA_SALIDA = (
    BASE
    / "datos"
    / "clima_estatal"
    / "noaa_state_climate_monthly_v1.csv"
)

VERSION = "v1.0.0"
VINTAGE = "20261105"

ARCHIVOS = {
    "temperatura": ("tmpcst", "02", Decimal("-99.99")),
    "precipitacion": ("pcpnst", "01", Decimal("-9.99")),
    "hdd": ("hddcst", "25", Decimal("-9999")),
    "cdd": ("cddcst", "26", Decimal("-9999")),
}

# Orden de estados utilizado por NOAA nClimDiv.
# Los primeros 48 son los estados contiguos;
# Hawaii y Alaska aparecen al final.
ESTADOS_NOAA = [
    "AL", "AZ", "AR", "CA", "CO", "CT",
    "DE", "FL", "GA", "ID", "IL", "IN",
    "IA", "KS", "KY", "LA", "ME", "MD",
    "MA", "MI", "MN", "MS", "MO", "MT",
    "NE", "NV", "NH", "NJ", "NM", "NY",
    "NC", "ND", "OH", "OK", "OR", "PA",
    "RI", "SC", "SD", "TN", "TX", "UT",
    "VT", "VA", "WA", "WV", "WI", "WY",
    "HI", "AK",
]

# Codigos FIPS oficiales, diferentes de NOAA.
FIPS = {
    "AL": "01", "AK": "02", "AZ": "04",
    "AR": "05", "CA": "06", "CO": "08",
    "CT": "09", "DE": "10", "FL": "12",
    "GA": "13", "HI": "15", "ID": "16",
    "IL": "17", "IN": "18", "IA": "19",
    "KS": "20", "KY": "21", "LA": "22",
    "ME": "23", "MD": "24", "MA": "25",
    "MI": "26", "MN": "27", "MS": "28",
    "MO": "29", "MT": "30", "NE": "31",
    "NV": "32", "NH": "33", "NJ": "34",
    "NM": "35", "NY": "36", "NC": "37",
    "ND": "38", "OH": "39", "OK": "40",
    "OR": "41", "PA": "42", "RI": "44",
    "SC": "45", "SD": "46", "TN": "47",
    "TX": "48", "UT": "49", "VT": "50",
    "VA": "51", "WA": "53", "WV": "54",
    "WI": "55", "WY": "56",
}

COLUMNAS = [
    "state_fips",
    "state_code",
    "period",
    "temperature_mean_c",
    "precipitation_mm",
    "hdd",
    "cdd",
    "climate_data_status",
    "climate_source",
    "climate_vintage",
    "source_version",
]


def leer_variable(nombre, prefijo, elemento, faltante):
    archivo = (
        RUTA_RAW
        / f"climdiv-{prefijo}-{VERSION}-{VINTAGE}"
    )

    if not archivo.exists():
        raise FileNotFoundError(
            f"No se encontro el archivo: {archivo}"
        )

    resultados = {}

    with archivo.open(
        "r", encoding="ascii", errors="replace"
    ) as entrada:

        for numero_linea, linea in enumerate(
            entrada, start=1
        ):
            linea = linea.rstrip("\r\n")

            if len(linea) < 10:
                continue

            codigo = linea[0:3]
            division = linea[3]
            tipo = linea[4:6]
            anio_texto = linea[6:10]

            if not codigo.isdigit():
                continue

            codigo_num = int(codigo)

            # Excluir regiones y agregaciones nacionales.
            if not 1 <= codigo_num <= 50:
                continue

            if division != "0":
                continue

            if tipo != elemento:
                raise ValueError(
                    f"Elemento inesperado en {archivo.name}, "
                    f"linea {numero_linea}: {tipo}"
                )

            if not anio_texto.isdigit():
                raise ValueError(
                    f"Anio invalido en linea {numero_linea}"
                )

            anio = int(anio_texto)

            if not 2020 <= anio <= 2025:
                continue

            # Encabezado de 10 caracteres
            # seguido de 12 campos de ancho 7.
            if len(linea) < 94:
                raise ValueError(
                    f"Linea incompleta en {archivo.name}: "
                    f"{numero_linea}"
                )

            for mes in range(1, 13):
                inicio = 10 + (mes - 1) * 7
                fin = inicio + 7

                texto = linea[inicio:fin].strip()

                if not texto:
                    valor = None
                else:
                    try:
                        valor = Decimal(texto)
                    except InvalidOperation as exc:
                        raise ValueError(
                            f"Valor invalido: {archivo.name}, "
                            f"linea {numero_linea}, mes {mes}"
                        ) from exc

                    if not valor.is_finite():
                        raise ValueError(
                            f"Numero no finito en {archivo.name}"
                        )

                    if valor == faltante:
                        valor = None

                clave = (codigo_num, f"{anio}-{mes:02d}")

                if clave in resultados:
                    raise ValueError(
                        f"Registro duplicado: {nombre}, {clave}"
                    )

                resultados[clave] = valor

    print(f"{nombre}: {len(resultados)} registros")
    return resultados


def convertir_temperatura(valor):
    if valor is None:
        return ""

    celsius = (valor - Decimal("32")) * (
        Decimal("5") / Decimal("9")
    )

    return f"{celsius:.3f}"


def convertir_precipitacion(valor):
    if valor is None:
        return ""

    milimetros = valor * Decimal("25.4")
    return f"{milimetros:.3f}"


def convertir_grados_dia(valor):
    if valor is None:
        return ""

    return f"{valor:.0f}"


def generar_csv():
    if len(ESTADOS_NOAA) != 50:
        raise ValueError("La lista NOAA debe tener 50 estados")

    if set(ESTADOS_NOAA) != set(FIPS):
        raise ValueError("Inconsistencia en los codigos FIPS")

    datos = {}

    for nombre, (prefijo, elemento, faltante) in (
        ARCHIVOS.items()
    ):
        datos[nombre] = leer_variable(
            nombre, prefijo, elemento, faltante
        )

    registros = []

    for codigo_noaa, estado in enumerate(
        ESTADOS_NOAA, start=1
    ):
        for anio in range(2020, 2026):
            for mes in range(1, 13):
                periodo = f"{anio}-{mes:02d}"
                clave = (codigo_noaa, periodo)

                temperatura = datos["temperatura"].get(
                    clave
                )
                precipitacion = datos["precipitacion"].get(
                    clave
                )
                hdd = datos["hdd"].get(clave)
                cdd = datos["cdd"].get(clave)

                # Temperatura y precipitacion son
                # las variables base requeridas.
                if temperatura is None:
                    raise ValueError(
                        f"Temperatura ausente: {estado} {periodo}"
                    )

                if precipitacion is None:
                    raise ValueError(
                        f"Precipitacion ausente: {estado} {periodo}"
                    )

                if not (
                    Decimal("-100")
                    <= temperatura
                    <= Decimal("150")
                ):
                    raise ValueError(
                        f"Temperatura fuera de rango: "
                        f"{estado} {periodo}"
                    )

                if precipitacion < 0:
                    raise ValueError(
                        f"Precipitacion negativa: "
                        f"{estado} {periodo}"
                    )

                for nombre_dd, valor_dd in (
                    ("HDD", hdd),
                    ("CDD", cdd),
                ):
                    if valor_dd is not None and valor_dd < 0:
                        raise ValueError(
                            f"{nombre_dd} negativo: "
                            f"{estado} {periodo}"
                        )

                parcial = hdd is None or cdd is None
                revisable = anio == 2025

                if parcial and revisable:
                    estado_dato = "partial_revisable"
                elif parcial:
                    estado_dato = "partial_historical"
                elif revisable:
                    estado_dato = "complete_revisable"
                else:
                    estado_dato = "complete_historical"

                registros.append({
                    "state_fips": FIPS[estado],
                    "state_code": estado,
                    "period": periodo,
                    "temperature_mean_c":
                        convertir_temperatura(temperatura),
                    "precipitation_mm":
                        convertir_precipitacion(precipitacion),
                    "hdd": convertir_grados_dia(hdd),
                    "cdd": convertir_grados_dia(cdd),
                    "climate_data_status": estado_dato,
                    "climate_source": "NOAA/NCEI nClimDiv",
                    "climate_vintage": "2026-11-05",
                    "source_version": VERSION,
                })

    # 50 estados x 6 anios x 12 meses
    if len(registros) != 3600:
        raise ValueError(
            f"Cantidad inesperada: {len(registros)}"
        )

    registros.sort(
        key=lambda fila: (
            fila["state_fips"],
            fila["period"],
        )
    )

    RUTA_SALIDA.parent.mkdir(
        parents=True, exist_ok=True
    )

    with RUTA_SALIDA.open(
        "w", encoding="utf-8", newline=""
    ) as salida:
        escritor = csv.DictWriter(
            salida,
            fieldnames=COLUMNAS,
            lineterminator="\n",
        )
        escritor.writeheader()
        escritor.writerows(registros)

    estados = Counter(
        fila["climate_data_status"]
        for fila in registros
    )

    print("\n=== RESULTADO NOAA ===")
    print("Archivo:", RUTA_SALIDA)
    print("Registros:", len(registros))
    print("Estados:", len(ESTADOS_NOAA))
    print("Periodo: 2020-01 a 2025-12")

    print("\nEstado de los registros:")
    for estado_dato, cantidad in sorted(estados.items()):
        print(f"  {estado_dato}: {cantidad}")

    print("\nFilas sin HDD:", sum(
        not fila["hdd"] for fila in registros
    ))
    print("Filas sin CDD:", sum(
        not fila["cdd"] for fila in registros
    ))

    print("\nCSV CLIMATICO GENERADO CORRECTAMENTE")



def calcular_sha256(ruta):
    huella = hashlib.sha256()

    with ruta.open("rb") as archivo:
        for bloque in iter(
            lambda: archivo.read(1024 * 1024), b""
        ):
            huella.update(bloque)

    return huella.hexdigest()


def generar_manifest():
    ruta_manifest = RUTA_SALIDA.parent / "manifest.json"

    # Leer el CSV ya generado
    with RUTA_SALIDA.open(
        "r", encoding="utf-8", newline=""
    ) as archivo:
        lector = csv.DictReader(archivo)

        if lector.fieldnames != COLUMNAS:
            raise ValueError("Contrato CSV incorrecto")

        filas = list(lector)

    if len(filas) != 3600:
        raise ValueError("Numero de filas inesperado")

    # Registrar archivos originales de NOAA
    nombres = ["state-readme.txt"]

    for prefijo, _, _ in ARCHIVOS.values():
        nombres.append(
            f"climdiv-{prefijo}-{VERSION}-{VINTAGE}"
        )

    base_url = (
        "https://www.ncei.noaa.gov/"
        "monitoring-content/data/us/climdiv/"
        "monthly/current"
    )

    fuentes = []

    for nombre in nombres:
        ruta = RUTA_RAW / nombre

        fuentes.append({
            "filename": nombre,
            "url": f"{base_url}/{nombre}",
            "bytes": ruta.stat().st_size,
            "sha256": calcular_sha256(ruta),
        })

    estados = sorted({
        fila["state_code"] for fila in filas
    })

    conteo_status = dict(sorted(
        Counter(
            fila["climate_data_status"]
            for fila in filas
        ).items()
    ))

    faltantes = {
        variable: sum(
            fila[variable] == ""
            for fila in filas
        )
        for variable in (
            "temperature_mean_c",
            "precipitation_mm",
            "hdd",
            "cdd",
        )
    }

    manifest = {
        "dataset": "noaa_state_climate_monthly_v1",
        "schema_version": "1.0",
        "generator": "scripts/preparar_clima_estatal.py",
        "source": {
            "provider": "NOAA/NCEI",
            "product": "nClimDiv",
            "source_version": VERSION,
            "climate_vintage": (
                f"{VINTAGE[:4]}-"
                f"{VINTAGE[4:6]}-"
                f"{VINTAGE[6:8]}"
            ),
            "files": fuentes,
        },
        "output": {
            "path": (
                "datos/clima_estatal/"
                "noaa_state_climate_monthly_v1.csv"
            ),
            "format": "CSV",
            "encoding": "UTF-8",
            "rows": len(filas),
            "bytes": RUTA_SALIDA.stat().st_size,
            "sha256": calcular_sha256(RUTA_SALIDA),
            "columns": COLUMNAS,
            "primary_key": ["state_code", "period"],
        },
        "coverage": {
            "first_period": "2020-01",
            "last_period": "2025-12",
            "states_count": len(estados),
            "months_per_state": 72,
            "state_codes": estados,
            "excluded_jurisdictions": ["DC"],
            "missing_hdd_cdd_states": ["AK", "HI"],
            "missing_values": faltantes,
        },
        "units": {
            "temperature_mean_c": "degrees Celsius",
            "precipitation_mm": "millimeters",
            "hdd": "Fahrenheit degree-days, base 65 F",
            "cdd": "Fahrenheit degree-days, base 65 F",
        },
        "conversion": {
            "temperature": "(F - 32) * 5 / 9",
            "precipitation": "inches * 25.4",
            "hdd_cdd": "Original NOAA values preserved",
        },
        "quality": {
            "duplicate_keys": 0,
            "status_counts": conteo_status,
            "status_definition": (
                "Internal completeness/revision labels, "
                "not official NOAA Final/Preliminary flags."
            ),
        },
        "limitations": [
            "No independent climate record for DC.",
            "HDD/CDD unavailable for Alaska and Hawaii.",
            "2025 observations are subject to revision.",
            "Open-Meteo point observations are not "
            "merged with statewide NOAA data.",
        ],
    }

    with ruta_manifest.open(
        "w", encoding="utf-8", newline="\n"
    ) as archivo:
        json.dump(
            manifest,
            archivo,
            indent=2,
            ensure_ascii=False,
            sort_keys=True,
        )
        archivo.write("\n")

    print("\n=== MANIFIESTO NOAA ===")
    print("Archivo:", ruta_manifest)
    print("Filas:", len(filas))
    print("Bytes CSV:", RUTA_SALIDA.stat().st_size)
    print("SHA-256:", calcular_sha256(RUTA_SALIDA))
    print("Archivos originales:", len(fuentes))
    print("MANIFIESTO GENERADO CORRECTAMENTE")



def validar_entregables():
    """
    Comprueba el CSV y su manifiesto sin
    modificar ni regenerar los archivos.
    """

    ruta_manifest = RUTA_SALIDA.parent / "manifest.json"

    if not RUTA_SALIDA.is_file():
        raise FileNotFoundError("No se encontro el CSV")

    if not ruta_manifest.is_file():
        raise FileNotFoundError("No se encontro manifest.json")

    with ruta_manifest.open("r", encoding="utf-8") as archivo:
        manifest = json.load(archivo)

    with RUTA_SALIDA.open(
        "r", encoding="utf-8", newline=""
    ) as archivo:
        lector = csv.DictReader(archivo)

        if lector.fieldnames != COLUMNAS:
            raise ValueError("Esquema CSV incorrecto")

        filas = list(lector)

    if len(filas) != 3600:
        raise ValueError("Numero de registros incorrecto")

    # Comprobar todas las combinaciones estado-mes
    claves_esperadas = {
        (estado, f"{anio}-{mes:02d}")
        for estado in FIPS
        for anio in range(2020, 2026)
        for mes in range(1, 13)
    }

    claves_reales = [
        (fila["state_code"], fila["period"])
        for fila in filas
    ]

    if len(claves_reales) != len(set(claves_reales)):
        raise ValueError("Existen registros duplicados")

    if set(claves_reales) != claves_esperadas:
        raise ValueError("Cobertura estado-mes incorrecta")

    faltantes_hdd = 0
    faltantes_cdd = 0

    for fila in filas:
        estado = fila["state_code"]

        # Validar correspondencia FIPS
        if fila["state_fips"] != FIPS[estado]:
            raise ValueError(
                f"FIPS incorrecto para {estado}"
            )

        # Validar temperatura y precipitacion
        temperatura = Decimal(fila["temperature_mean_c"])
        precipitacion = Decimal(fila["precipitation_mm"])

        if not temperatura.is_finite():
            raise ValueError("Temperatura no finita")

        if not Decimal("-100") <= temperatura <= Decimal("70"):
            raise ValueError("Temperatura fuera de rango")

        if not precipitacion.is_finite() or precipitacion < 0:
            raise ValueError("Precipitacion invalida")

        # Validar los grados-dia
        for campo in ("hdd", "cdd"):
            valor = fila[campo]

            if valor == "":
                if estado not in ("AK", "HI"):
                    raise ValueError(
                        f"{campo} ausente en {estado}"
                    )

                if campo == "hdd":
                    faltantes_hdd += 1
                else:
                    faltantes_cdd += 1

            else:
                numero = Decimal(valor)

                if not numero.is_finite() or numero < 0:
                    raise ValueError(
                        f"{campo} invalido en {estado}"
                    )

        # Comprobar estado interno de completitud
        parcial = fila["hdd"] == "" or fila["cdd"] == ""
        revisable = fila["period"].startswith("2025-")

        categoria = "partial" if parcial else "complete"
        periodo = "revisable" if revisable else "historical"

        esperado = f"{categoria}_{periodo}"

        if fila["climate_data_status"] != esperado:
            raise ValueError(
                "Estado de calidad inconsistente"
            )

        if fila["climate_source"] != "NOAA/NCEI nClimDiv":
            raise ValueError("Fuente incorrecta")

        if fila["climate_vintage"] != "2026-11-05":
            raise ValueError("Vintage incorrecto")

        if fila["source_version"] != VERSION:
            raise ValueError("Version incorrecta")

    if faltantes_hdd != 144 or faltantes_cdd != 144:
        raise ValueError("Faltantes HDD/CDD inesperados")

    # Validar manifiesto contra el CSV real
    salida = manifest["output"]

    if salida["rows"] != len(filas):
        raise ValueError("Filas distintas al manifiesto")

    if salida["columns"] != COLUMNAS:
        raise ValueError("Columnas distintas al manifiesto")

    if salida["bytes"] != RUTA_SALIDA.stat().st_size:
        raise ValueError("Tamano CSV incorrecto")

    hash_real = calcular_sha256(RUTA_SALIDA)

    if salida["sha256"] != hash_real:
        raise ValueError("SHA-256 CSV incorrecto")

    # Verificar fuentes originales si estan disponibles
    verificadas = 0

    for fuente in manifest["source"]["files"]:
        ruta = RUTA_RAW / fuente["filename"]

        if not ruta.is_file():
            continue

        if ruta.stat().st_size != fuente["bytes"]:
            raise ValueError(
                f"Tamano incorrecto: {ruta.name}"
            )

        if calcular_sha256(ruta) != fuente["sha256"]:
            raise ValueError(
                f"SHA-256 incorrecto: {ruta.name}"
            )

        verificadas += 1

    print("\n=== VALIDACION REPRODUCIBLE NOAA ===")
    print("Filas:", len(filas))
    print("Estados:", len(FIPS))
    print("Meses por estado: 72")
    print("Duplicados: 0")
    print("HDD faltantes:", faltantes_hdd)
    print("CDD faltantes:", faltantes_cdd)
    print("SHA-256:", hash_real)
    print("Fuentes locales verificadas:", verificadas, "/ 5")

    if verificadas < 5:
        print(
            "Aviso: no se verificaron todas las fuentes "
            "originales porque faltan archivos locales."
        )

    print("\nVALIDACION NOAA COMPLETADA CORRECTAMENTE")


if __name__ == "__main__":
    import sys

    if len(sys.argv) == 2 and sys.argv[1] == "--validar":
        validar_entregables()

    elif len(sys.argv) == 1:
        generar_csv()
        generar_manifest()

    else:
        raise SystemExit(
            "Uso: python scripts/preparar_clima_estatal.py "
            "[--validar]"
        )