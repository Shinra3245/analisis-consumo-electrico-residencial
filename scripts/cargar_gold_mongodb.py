#!/usr/bin/env python3
"""Carga las tablas Gold v2 del tablero en MongoDB (capa de servicio NoSQL).

Fuente de verdad: tablero/data/v2/manifest.json. Antes de insertar se verifica que los bytes y el
SHA-256 de cada tabla coincidan con el manifest. Cada tabla se carga 1:1 en una colección con un
índice único sobre su clave primaria, y se comprueba que el número de documentos sea igual al de
filas declaradas. Además se construyen dos colecciones de documentos:

  * resstock_profiles: un documento por vivienda simulada, con su resumen y sus series mensual y
    diaria anidadas (modelo de documento, en lugar de tres tablas unidas por bldg_id).
  * pipeline_runs: una carga por ejecución, con hashes del manifest, conteos y la evidencia del
    flujo Kinesis -> Spark en EMR -> S3 (tablero/data/aws-flow-*.json).

La carga es idempotente: cada colección se reemplaza completa en cada ejecución.

Uso:
  docker compose -f mongodb/docker-compose.yml up -d
  python scripts/cargar_gold_mongodb.py                       # mongodb://127.0.0.1:27018, base consumo_electrico
  python scripts/cargar_gold_mongodb.py --uri "mongodb+srv://..." --db consumo_electrico
"""
import argparse
import hashlib
import json
import sys
from datetime import datetime, timezone
from pathlib import Path

from pymongo import ASCENDING, MongoClient

ROOT = Path(__file__).resolve().parents[1]
DATOS = ROOT / "tablero" / "data" / "v2"
FLUJO_MANIFEST = ROOT / "tablero" / "data" / "aws-flow-manifest.json"
FLUJO_RESUMEN = ROOT / "tablero" / "data" / "aws-flow-summary.json"


def nombre_coleccion(tabla):
    return tabla[5:] if tabla.startswith("gold_") else tabla


def leer_verificado(datos, entrada):
    contenido = (datos / entrada["file"]).read_bytes()
    if len(contenido) != entrada["bytes"] or hashlib.sha256(contenido).hexdigest() != entrada["sha256"]:
        raise SystemExit(f"{entrada['file']}: bytes o SHA-256 distintos del manifest; no se carga nada")
    filas = json.loads(contenido)
    if len(filas) != entrada["rows"]:
        raise SystemExit(f"{entrada['file']}: {len(filas)} filas, el manifest declara {entrada['rows']}")
    return filas


def perfiles(tablas):
    """Un documento por vivienda: resumen + consumo mensual + consumo diario anidados."""
    mensual, diario = {}, {}
    for r in tablas.get("gold_resstock_monthly", []):
        mensual.setdefault(r["bldg_id"], []).append({k: v for k, v in r.items() if k != "bldg_id"})
    for r in tablas.get("gold_resstock_daily", []):
        diario.setdefault(r["bldg_id"], []).append({k: v for k, v in r.items() if k != "bldg_id"})
    docs = []
    for s in tablas.get("gold_resstock_profile_summary", []):
        b = s["bldg_id"]
        docs.append({"_id": b, **s,
                     "monthly": sorted(mensual.get(b, []), key=lambda x: x.get("source_period", "")),
                     "daily": sorted(diario.get(b, []), key=lambda x: x.get("date", ""))})
    return docs


def main(argv=None):
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--uri", default="mongodb://127.0.0.1:27018")
    ap.add_argument("--db", default="consumo_electrico")
    ap.add_argument("--datos", default=str(DATOS))
    a = ap.parse_args(argv)

    datos = Path(a.datos)
    manifest_bytes = (datos / "manifest.json").read_bytes()
    manifest = json.loads(manifest_bytes)

    # 1) Verificar TODO antes de escribir nada.
    tablas = {t: leer_verificado(datos, e) for t, e in sorted(manifest["tables"].items())}

    cliente = MongoClient(a.uri, serverSelectionTimeoutMS=5000)
    cliente.admin.command("ping")
    db = cliente[a.db]

    # 2) Cargar 1:1 con índice único en la clave primaria.
    conteos = {}
    for t, filas in tablas.items():
        entrada = manifest["tables"][t]
        col = db[nombre_coleccion(t)]
        col.drop()
        pk = entrada["primary_key"]
        col.create_index([(k, ASCENDING) for k in pk], unique=True, name="pk_" + "_".join(pk))
        if filas:
            col.insert_many([dict(f) for f in filas], ordered=True)
        n = col.count_documents({})
        if n != entrada["rows"]:
            raise SystemExit(f"{t}: {n} documentos en MongoDB, se esperaban {entrada['rows']}")
        conteos[nombre_coleccion(t)] = n

    # Índices de consulta frecuentes del tablero.
    db["eia_monthly"].create_index([("state_code", ASCENDING), ("period", ASCENDING)])
    db["climate_noaa_monthly"].create_index([("state_code", ASCENDING), ("period", ASCENDING)])
    db["resstock_anomaly_cases"].create_index([("state_code", ASCENDING), ("kind", ASCENDING), ("category", ASCENDING)])
    db["ml_state_forecast"].create_index([("state_code", ASCENDING), ("partition", ASCENDING)])

    # 3) Colección de documentos anidados por vivienda.
    docs = perfiles(tablas)
    db["resstock_profiles"].drop()
    if docs:
        db["resstock_profiles"].insert_many(docs)
        db["resstock_profiles"].create_index([("state_code", ASCENDING), ("housing_type", ASCENDING)])
    conteos["resstock_profiles"] = db["resstock_profiles"].count_documents({})

    # 4) Registro de la carga y evidencia del flujo AWS.
    flujo = None
    if FLUJO_MANIFEST.is_file() and FLUJO_RESUMEN.is_file():
        fm = json.loads(FLUJO_MANIFEST.read_text(encoding="utf-8"))
        fr_bytes = FLUJO_RESUMEN.read_bytes()
        if hashlib.sha256(fr_bytes).hexdigest() != fm["artifact"]["sha256"]:
            raise SystemExit("aws-flow-summary.json no coincide con su manifiesto")
        flujo = {"manifest": fm, "summary": json.loads(fr_bytes)}
    run = {
        "loaded_at_utc": datetime.now(timezone.utc).isoformat(),
        "source_manifest": str((datos / "manifest.json").relative_to(ROOT)) if datos.is_relative_to(ROOT) else str(datos),
        "source_manifest_sha256": hashlib.sha256(manifest_bytes).hexdigest(),
        "publication_version": manifest.get("publication_version"),
        "data_status": manifest.get("data_status"),
        "tables": {nombre_coleccion(t): {"rows": e["rows"], "sha256": e["sha256"], "primary_key": e["primary_key"]}
                   for t, e in manifest["tables"].items()},
        "collections_count": conteos,
        "aws_flow_evidence": flujo,
        "block3_analytics": manifest.get("block3_analytics"),
    }
    db["pipeline_runs"].insert_one(run)

    total = sum(v for k, v in conteos.items())
    print(f"MongoDB {a.uri} / base {a.db}: {len(conteos)} colecciones, {total} documentos")
    for k, v in sorted(conteos.items()):
        print(f"  {k:<34} {v:>6}")
    print(f"  pipeline_runs: {db['pipeline_runs'].count_documents({})} cargas registradas")
    return 0


if __name__ == "__main__":
    sys.exit(main())
