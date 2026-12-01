#!/usr/bin/env python3
"""Consultas de ejemplo sobre la base MongoDB del proyecto (requiere scripts/cargar_gold_mongodb.py).

Cada consulta responde una pregunta del proyecto con el framework de agregación de MongoDB.
Las mismas consultas están en mongodb/consultas.js para ejecutarlas desde mongosh o Compass.

Uso:
  python scripts/consultas_mongodb.py [--uri mongodb://127.0.0.1:27018] [--db consumo_electrico]
"""
import argparse
import sys

from pymongo import MongoClient


def consultas(db):
    yield ("1. Estados con mayor venta residencial por habitante en 2025 (kWh/persona)",
           db.demography_state_year.aggregate([
               {"$match": {"year": 2025}},
               {"$sort": {"residential_kwh_per_capita": -1}},
               {"$limit": 5},
               {"$project": {"_id": 0, "state_code": 1, "kwh_per_capita": {"$round": ["$residential_kwh_per_capita", 0]},
                             "population": "$population_estimate"}}]))

    yield ("2. Ventas residenciales anuales de Colorado, solo datos definitivos (MWh)",
           db.eia_monthly.aggregate([
               {"$match": {"state_code": "CO", "data_status": "Final"}},
               {"$group": {"_id": {"$substrBytes": ["$period", 0, 4]}, "mwh": {"$sum": "$sales_mwh"}, "months": {"$sum": 1}}},
               {"$match": {"months": 12}},
               {"$sort": {"_id": 1}},
               {"$project": {"_id": 0, "year": "$_id", "mwh": {"$round": ["$mwh", 0]}}}]))

    yield ("3. Clima y ventas de Nueva York por mes en 2024 (unión con $lookup)",
           db.climate_noaa_monthly.aggregate([
               {"$match": {"state_code": "NY", "period": {"$regex": "^2024-"}}},
               {"$lookup": {"from": "eia_monthly", "let": {"s": "$state_code", "p": "$period"},
                            "pipeline": [{"$match": {"$expr": {"$and": [{"$eq": ["$state_code", "$$s"]}, {"$eq": ["$period", "$$p"]}]}}},
                                         {"$project": {"_id": 0, "sales_mwh": 1}}],
                            "as": "eia"}},
               {"$unwind": "$eia"},
               {"$sort": {"period": 1}},
               {"$project": {"_id": 0, "period": 1, "temp_c": {"$round": ["$temperature_mean_c", 1]}, "hdd": 1, "cdd": 1,
                             "sales_mwh": {"$round": ["$eia.sales_mwh", 0]}}}]))

    yield ("4. Prueba 2025: estados donde el modelo ML principal gana a ambas baselines",
           db.ml_state_metrics.aggregate([
               {"$match": {"partition": "test",
                           "$expr": {"$lt": ["$ml_primary_smape_pct", {"$min": ["$naive_smape_pct", "$loglin_smape_pct"]}]}}},
               {"$group": {"_id": None, "states": {"$sum": 1}, "list": {"$push": "$state_code"}}},
               {"$project": {"_id": 0, "states": 1, "list": 1}}]))

    yield ("5. Detector ResStock en Colorado: recall y precisión por tipo de evento (eventos sintéticos)",
           db.resstock_anomaly_metrics.find(
               {"eval_set": "evaluation", "magnitude": "all"},
               {"_id": 0, "category": 1, "n_events": 1, "n_detected": 1, "recall": 1, "precision": 1}))

    yield ("6. Avisos sin etiqueta sobre datos originales por estado y tipo (no son fallas)",
           db.resstock_anomaly_cases.aggregate([
               {"$match": {"is_synthetic": False}},
               {"$group": {"_id": {"state": "$state_code", "category": "$category"}, "alerts": {"$sum": 1},
                           "hours": {"$sum": "$n_hours"}}},
               {"$sort": {"_id.state": 1, "_id.category": 1}},
               {"$project": {"_id": 0, "state": "$_id.state", "category": "$_id.category", "alerts": 1, "hours": 1}}]))

    yield ("7. Vivienda simulada con mayor consumo anual y su mes de mayor consumo (documento anidado)",
           db.resstock_profiles.aggregate([
               {"$sort": {"annual_kwh": -1}},
               {"$limit": 1},
               {"$unwind": "$monthly"},
               {"$sort": {"monthly.kwh_month": -1}},
               {"$limit": 1},
               {"$project": {"_id": 0, "bldg_id": 1, "state_code": 1, "housing_type": 1,
                             "annual_kwh": {"$round": ["$annual_kwh", 0]},
                             "peak_month": "$monthly.source_period", "peak_month_kwh": {"$round": ["$monthly.kwh_month", 0]}}}]))

    yield ("8. Última carga registrada y evidencia del flujo AWS",
           db.pipeline_runs.find({}, {"_id": 0, "loaded_at_utc": 1, "source_manifest_sha256": 1,
                                      "aws_flow_evidence.summary": 1}).sort("loaded_at_utc", -1).limit(1))


def main(argv=None):
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--uri", default="mongodb://127.0.0.1:27018")
    ap.add_argument("--db", default="consumo_electrico")
    a = ap.parse_args(argv)
    db = MongoClient(a.uri, serverSelectionTimeoutMS=5000)[a.db]
    for titulo, cursor in consultas(db):
        print(f"\n{titulo}")
        filas = list(cursor)
        if not filas:
            raise SystemExit("  Sin resultados: ¿se ejecutó scripts/cargar_gold_mongodb.py?")
        for f in filas:
            print("  ", f)
    return 0


if __name__ == "__main__":
    sys.exit(main())
