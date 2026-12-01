#!/usr/bin/env python3
"""Importa y valida una fila Gold del flujo Kinesis → Spark/EMR → S3 para el dashboard.

Descarga AWS a un archivo de entrada por separado (por ejemplo, con `aws s3 cp ... -`).
Este script solo valida bytes locales y escribe una copia trazable para el frontend; no accede
a AWS, no guarda nombres de bucket ni credenciales y no convierte la evidencia en tiempo real.
"""
import argparse
import hashlib
import json
import os
import re
import sys
import tempfile
from pathlib import Path


ROOT = Path(__file__).resolve().parents[1]
DEFAULT_OUTPUT = ROOT / "tablero/data"
EXPECTED_KEYS = {
    "stream", "eventos", "ids_unicos", "perfiles", "primera_utc", "ultima_utc", "kwh", "sha256"
}
# The S3 Silver/checkpoint/Gold inventories are verified out of band for this
# captured run. Pin its key and object hash so the importer cannot silently
# reuse those counts for another run. Add a run only with its own verified inventory.
VERIFIED_RUNS = {
    "resstock-e2e-20261201035716": {
        "source_key": (
            "validation/kinesis-emr/resstock-e2e-20261201035716/gold/"
            "part-00000-d3e01ba1-d8ba-4bbf-8e56-528931b289e4-c000.json"
        ),
        "source_sha256": "64a9ef8bc62198d7d77b7191d4670f72c9d1737bf450c9a344cd399363fd6c81",
        "silver_parquet_objects": 3,
        "checkpoint_objects": 10,
        "gold_objects": 2,
    },
}


def sha256(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()


def read_input(path: str) -> bytes:
    if path == "-":
        return sys.stdin.buffer.read()
    return Path(path).read_bytes()


def safe_write(path: Path, data: bytes) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    fd, tmp_name = tempfile.mkstemp(prefix=f".{path.name}.", suffix=".tmp", dir=path.parent)
    try:
        with os.fdopen(fd, "wb") as f:
            f.write(data)
            f.flush()
            os.fsync(f.fileno())
        os.replace(tmp_name, path)
    except Exception:
        try:
            os.unlink(tmp_name)
        except FileNotFoundError:
            pass
        raise


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--input", required=True, help="Gold JSON local o '-' para stdin")
    parser.add_argument("--source-key", required=True, help="Clave relativa S3 del objeto Gold, sin bucket")
    parser.add_argument("--source-sha256", required=True, help="SHA-256 del objeto descargado desde S3")
    parser.add_argument("--output-dir", type=Path, default=DEFAULT_OUTPUT)
    args = parser.parse_args()

    if not re.fullmatch(r"validation/kinesis-emr/[A-Za-z0-9._-]+/gold/part-[A-Za-z0-9._-]+\.json", args.source_key):
        parser.error("--source-key debe ser un objeto Gold bajo validation/kinesis-emr/<corrida>/gold/")
    if not re.fullmatch(r"[0-9a-f]{64}", args.source_sha256):
        parser.error("--source-sha256 debe ser un SHA-256 hexadecimal de 64 caracteres")

    raw = read_input(args.input)
    actual_sha = sha256(raw)
    if actual_sha != args.source_sha256:
        raise SystemExit(f"Hash del Gold descargado no coincide: esperado {args.source_sha256}, recibido {actual_sha}")
    try:
        row = json.loads(raw)
    except json.JSONDecodeError as exc:
        raise SystemExit(f"Gold JSON inválido: {exc}") from exc
    if not isinstance(row, dict) or set(row) != EXPECTED_KEYS:
        raise SystemExit("El objeto Gold debe contener exactamente los campos del contrato Kinesis/EMR.")
    if row["eventos"] != row["ids_unicos"] or row["eventos"] != row["perfiles"] * 12:
        raise SystemExit("Conteos Gold incoherentes: eventos, ids únicos y muestra de 12 intervalos no coinciden.")
    if row["stream"] not in args.source_key or not re.fullmatch(r"[0-9a-f]{64}", str(row["sha256"])):
        raise SystemExit("La corrida del Gold no coincide con su clave o el hash de entrada no es válido.")
    if not isinstance(row["kwh"], (int, float)) or row["kwh"] < 0:
        raise SystemExit("El consumo Gold debe ser numérico y no negativo.")

    run_id = row["stream"]
    verified = VERIFIED_RUNS.get(run_id)
    if verified is None:
        raise SystemExit("Corrida sin inventario S3 verificado; no se importará al dashboard.")
    if args.source_key != verified["source_key"] or actual_sha != verified["source_sha256"]:
        raise SystemExit("La clave o el SHA-256 no coinciden con la evidencia verificada de esta corrida.")
    manifest = {
        "schema_version": "1.0",
        "evidence_type": "kinesis_emr_spark_gold_snapshot",
        "region": "us-east-1",
        "source": {
            "run_id": run_id,
            "object_key": args.source_key,
            "object_bytes": len(raw),
            "object_sha256": actual_sha,
            "input_events_sha256": row["sha256"],
            "expected_events": row["eventos"],
            "silver_parquet_objects": verified["silver_parquet_objects"],
            "checkpoint_objects": verified["checkpoint_objects"],
            "gold_objects": verified["gold_objects"],
        },
        "artifact": {
            "file": "aws-flow-summary.json",
            "rows": 1,
            "bytes": len(raw),
            "sha256": actual_sha,
        },
        "presentation_note": (
            "Snapshot of the verified Gold result in private S3. The dashboard validates and displays "
            "this release artifact; it does not poll Kinesis or query S3 at runtime."
        ),
    }
    out = args.output_dir.resolve()
    safe_write(out / "aws-flow-summary.json", raw)
    manifest_bytes = (json.dumps(manifest, indent=2, ensure_ascii=False) + "\n").encode("utf-8")
    safe_write(out / "aws-flow-manifest.json", manifest_bytes)
    print(json.dumps({"status": "VALIDATED", "events": row["eventos"], "run_id": run_id,
                      "source_bytes": len(raw), "source_sha256": actual_sha,
                      "output_dir": str(out)}, ensure_ascii=False))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
