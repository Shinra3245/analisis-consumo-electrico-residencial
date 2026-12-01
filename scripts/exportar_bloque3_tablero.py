#!/usr/bin/env python3
"""Lleva las salidas del Bloque 3 (modelo ML estatal y anomalias ResStock) al tablero Gold v2.

Lee los archivos versionados de datos/analitica_v2 (docs/modelo-ml-y-anomalias.md), escribe cuatro
tablas JSON en tablero/data/v2 y las registra en su manifest.json con filas, bytes, SHA-256 y el
SHA-256 de cada fuente. No modifica ninguna otra tabla del manifest.

Uso:
  python scripts/exportar_bloque3_tablero.py            # escribe en tablero/data/v2
  python scripts/exportar_bloque3_tablero.py --check    # solo verifica que el tablero este al dia
"""
import argparse
import csv
import hashlib
import json
import math
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
FUENTE = ROOT / "datos" / "analitica_v2"
DESTINO = ROOT / "tablero" / "data" / "v2"

ML_PRED = "ml_predicciones_estatales_r2.csv"
ML_METR = "ml_metricas_por_estado_r2.csv"
AN_METR = "anomalias_resstock_metricas_v1.csv"
AN_CASOS = "anomalias_resstock_casos_v1.csv"
ML_RES = "ml_resumen_r2.json"
PROY_CSV = "ml_proyeccion_co_2027_r1.csv"
PROY_RES = "ml_proyeccion_co_2027_resumen_r1.json"
AN_RES = "anomalias_resstock_resumen_v1.json"

# Modelos que se publican: dos baselines, el primario y la variante exploratoria con clima.
MODELOS = {"naive": "naive", "loglin": "loglin", "ml_ancla": "ml_primary", "ml_ancla_clima": "ml_climate"}
PARTICION = {"validacion": "validation", "prueba": "test"}


def sha256_bytes(b):
    return hashlib.sha256(b).hexdigest()


def leer_csv(nombre):
    with (FUENTE / nombre).open(newline="", encoding="utf-8") as f:
        return list(csv.DictReader(f))


def num(v):
    if v in ("", None):
        return None
    x = float(v)
    return None if math.isnan(x) else x


def tabla_forecast():
    out = []
    for r in leer_csv(ML_PRED):
        fila = {"state_code": r["estado"], "period": r["period"], "partition": PARTICION[r["particion"]],
                "actual_mwh": num(r["observado_mwh"])}
        for src, dst in MODELOS.items():
            fila[f"{dst}_mwh"] = num(r[f"{src}_mwh"])
        out.append(fila)
    return sorted(out, key=lambda f: (f["partition"], f["state_code"], f["period"]))


def tabla_metricas_ml():
    out = []
    for r in leer_csv(ML_METR):
        fila = {"partition": PARTICION[r["particion"]], "state_code": r["estado"]}
        for src, dst in MODELOS.items():
            fila[f"{dst}_smape_pct"] = num(r[f"{src}_sMAPE"])
            fila[f"{dst}_mae_mwh"] = num(r[f"{src}_MAE"])
        out.append(fila)
    return out


def tabla_metricas_anomalias():
    cols = ("n_events", "n_detected", "n_alerts", "n_true_alerts")
    out = []
    for r in leer_csv(AN_METR):
        fila = {"eval_set": r["eval_set"], "category": r["category"], "magnitude": r["magnitude"],
                **{c: (None if num(r[c]) is None else int(num(r[c]))) for c in cols},
                "recall": num(r["recall"]), "precision": num(r["precision"]), "f1": num(r["f1"]),
                "is_synthetic_labels": r["is_synthetic_labels"] == "True"}
        out.append(fila)
    return out


def tabla_casos():
    out = []
    for r in leer_csv(AN_CASOS):
        out.append({"case_id": r["case_id"], "kind": r["kind"], "outcome": r["outcome"],
                    "bldg_id": int(r["bldg_id"]), "state_code": r["state_code"], "housing_type": r["housing_type"],
                    "category": r["category"], "magnitude": r["magnitude"] or None,
                    "start_est": r["start_est"], "end_est": r["end_est"], "n_hours": int(r["n_hours"]),
                    "observed_kwh": num(r["observed_kwh"]), "baseline_kwh": num(r["baseline_kwh"]),
                    "trigger_metric": r["trigger_metric"] or None, "trigger_value": num(r["trigger_value"]),
                    "is_synthetic": r["is_synthetic"] == "True"})
    return out


def tabla_proyeccion_co():
    """Proyeccion futura 2027 solo CO (scripts/proyeccion_co_2027.py); no mezcla la evaluacion 2024-2025."""
    out = []
    for r in leer_csv(PROY_CSV):
        if r["state_code"] != "CO":
            raise SystemExit("La proyeccion 2027 debe contener unicamente Colorado")
        dep = {"True": True, "": None}[r["depends_on_estimated_2026"]]
        out.append({"period": r["period"], "state_code": r["state_code"], "row_type": r["row_type"],
                    "value_mwh": num(r["value_mwh"]), "value_status": r["value_status"],
                    "depends_on_estimated_2026": dep, "dependency_scope": r["dependency_scope"] or None,
                    "seasonal_anchor_mwh": num(r["seasonal_anchor_mwh"]), "sensitivity_mwh": num(r["sensitivity_mwh"])})
    return sorted(out, key=lambda f: f["period"])


TABLAS = {
    "gold_ml_state_forecast": ("gold_ml_state_forecast.json", ["partition", "state_code", "period"], tabla_forecast, [ML_PRED]),
    "gold_ml_state_metrics": ("gold_ml_state_metrics.json", ["partition", "state_code"], tabla_metricas_ml, [ML_METR]),
    "gold_ml_co_projection_2027": ("gold_ml_co_projection_2027.json", ["period"], tabla_proyeccion_co, [PROY_CSV, PROY_RES]),
    "gold_resstock_anomaly_metrics": ("gold_resstock_anomaly_metrics.json", ["eval_set", "category", "magnitude"],
                                      tabla_metricas_anomalias, [AN_METR]),
    "gold_resstock_anomaly_cases": ("gold_resstock_anomaly_cases.json", ["case_id"], tabla_casos, [AN_CASOS]),
}


def resumen_bloque3():
    ml = json.loads((FUENTE / ML_RES).read_text(encoding="utf-8"))
    an = json.loads((FUENTE / AN_RES).read_text(encoding="utf-8"))
    return {
        "protocol": "docs/modelo-ml-y-anomalias.md",
        "state_forecast": {
            "task": "Monthly EIA-861M residential sales per state; rolling yearly origin (Dec of Y-1), horizon 1-12 months",
            "validation_year": 2024, "test_year": 2025,
            "primary_model": "ml_ancla (RandomForest with seasonal anchor)",
            "climate_variant": "ml_ancla_clima: training-period climate normals and t-12 climate anomaly; "
                               "its 2025 test is exploratory because 2025 had already been observed",
            "conclusion": "No demonstrated improvement: the ML must beat BOTH baselines; on pooled 2025 sMAPE "
                          "Seasonal Naive (5.34) beats ml_ancla (5.47) and ml_ancla_clima (5.40).",
            "hyperparameters": ml["hiperparametros_elegidos_en_validacion"],
            "backtest_not_projection": True},
        "co_projection_2027": json.loads((FUENTE / PROY_RES).read_text(encoding="utf-8")),
        "resstock_anomalies": {
            "profiles": an["conjuntos"], "calibration_state": "NY", "evaluation_state": "CO",
            "parameters": an["parametros_elegidos"], "method": an["metodo"],
            "conclusion": "Missing hours fully detected; strong drops moderately detected; "
                          "multiplicative increases up to x3 not detectable with this baseline (negative result).",
            "unlabeled_alerts_are_not_faults": True},
    }


def construir():
    tablas, meta = {}, {}
    for nombre, (archivo, pk, fn, fuentes) in TABLAS.items():
        filas = fn()
        claves = [tuple(f[k] for k in pk) for f in filas]
        if len(set(claves)) != len(claves):
            raise SystemExit(f"{nombre}: clave primaria {pk} duplicada")
        contenido = json.dumps(filas, indent=2, ensure_ascii=False).encode("utf-8")
        tablas[archivo] = contenido
        meta[nombre] = {"file": archivo, "rows": len(filas), "bytes": len(contenido), "sha256": sha256_bytes(contenido),
                        "primary_key": pk, "source_files": [f"datos/analitica_v2/{s}" for s in fuentes],
                        "source_sha256": {s: sha256_bytes((FUENTE / s).read_bytes()) for s in fuentes}}
    return tablas, meta


def main(argv=None):
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--destino", default=str(DESTINO))
    ap.add_argument("--check", action="store_true", help="Falla si el tablero no coincide con las salidas del Bloque 3.")
    a = ap.parse_args(argv)
    destino = Path(a.destino)
    man_path = destino / "manifest.json"
    manifest = json.loads(man_path.read_text(encoding="utf-8"))
    tablas, meta = construir()
    bloque = resumen_bloque3()

    if a.check:
        mal = [n for n, m in meta.items()
               if manifest.get("tables", {}).get(n) != m or not (destino / m["file"]).is_file()
               or (destino / m["file"]).read_bytes() != tablas[m["file"]]]
        if manifest.get("block3_analytics") != bloque:
            mal.append("block3_analytics")
        print("Bloque 3 en el tablero: " + ("al dia" if not mal else f"desactualizado {mal}"))
        return 1 if mal else 0

    for archivo, contenido in tablas.items():
        (destino / archivo).write_bytes(contenido)
    manifest.setdefault("tables", {}).update(meta)
    manifest["block3_analytics"] = bloque
    manifest.setdefault("coverage_summary", {})["block3_ml_anomalies"] = (
        "EIA state ML backtest: validation 2024 and test 2025, 51 jurisdictions; "
        "ResStock anomaly evaluation: 10 profiles (NY calibration, CO evaluation), AMY 2018, hourly")
    with man_path.open("w", encoding="utf-8", newline="\n") as f:
        json.dump(manifest, f, indent=2, ensure_ascii=False)
    for n, m in meta.items():
        print(f"{n:<32} {m['rows']:>5} filas {m['bytes']:>8} bytes  {m['sha256'][:12]}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
