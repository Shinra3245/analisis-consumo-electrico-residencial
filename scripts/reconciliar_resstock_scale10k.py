"""Verifica el release Scale-10k en S3 y exporta un resumen mensual de la muestra."""
import argparse
from collections import Counter, defaultdict
from hashlib import sha256
from io import BytesIO
import json
import math
from pathlib import Path
import tempfile
import shutil

import pyarrow.parquet as pq

import procesar_resstock_s3_lotes as processing


PERIODS = {f"2018-{month:02}" for month in range(1, 13)}
COLUMNS = ["bldg_id", "source_period", "state_code", "kwh_month", "n_intervals"]


def summarize_batch(rows, expected_states):
    periods_by_profile = defaultdict(set)
    intervals = Counter()
    monthly = defaultdict(list)
    for row in rows:
        profile, period, state, kwh, count = (row[key] for key in COLUMNS)
        if profile not in expected_states or state != expected_states[profile]:
            raise ValueError("Perfil o estado fuera de la selección")
        if period not in PERIODS or period in periods_by_profile[profile]:
            raise ValueError("Mes fuera de cobertura o repetido por perfil")
        if not math.isfinite(kwh) or kwh < 0 or not isinstance(count, int) or count <= 0:
            raise ValueError("Energía o conteo de intervalos inválido")
        periods_by_profile[profile].add(period)
        intervals[profile] += count
        monthly[state, period].append(kwh)
    if set(intervals) != set(expected_states) or any(
        periods != PERIODS or intervals[profile] != processing.ing.STOCK_ROWS
        for profile, periods in periods_by_profile.items()
    ):
        raise ValueError("Gold debe cubrir los 12 meses y 35,040 intervalos de cada perfil")
    return monthly


def gold_rows(s3, bucket, commit):
    for obj in commit["publicado"]:
        if obj["tabla"] != "gold_resstock_monthly":
            continue
        body = s3.get_object(Bucket=bucket, Key=obj["key"])["Body"]
        with body:
            raw = body.read(obj["bytes"] + 1)
        if len(raw) != obj["bytes"] or sha256(raw).hexdigest() != obj["sha256"]:
            raise ValueError("El Gold mensual leído difiere de la marca del lote")
        yield from pq.read_table(BytesIO(raw), columns=COLUMNS).to_pylist()


def reconcile(args):
    selection_hash, batches = processing.load_plan(args)
    if len(batches) != 50 or any(len(batch["rows"]) != 200 for batch in batches):
        raise ValueError("La corrida final requiere 50 ventanas de 200 perfiles")
    session = processing.raw3.make_session()
    s3 = session.client("s3")
    processing.raw3.preflight(s3, session.client("sts"), args.bucket, session.region_name, args)
    ctx = dict(args=args, s3=s3, selection_sha=selection_hash)
    seen = set()
    monthly = defaultdict(list)
    silver_rows = 0
    for batch in batches:
        key = processing.commit_key(args.processing_release, batch["lote"])
        commit = processing.verify_commit(ctx, batch, key)
        roster = commit["roster"]["bldg_ids"]
        if seen.intersection(roster) or commit["spark"]["reglas"] != 21:
            raise ValueError("Perfil repetido entre lotes o controles Spark incompletos")
        seen.update(roster)
        silver_rows += commit["spark"]["silver_filas"]
        states = {row["bldg_id"]: row["estado"] for row in batch["rows"]}
        for group, values in summarize_batch(gold_rows(s3, args.bucket, commit), states).items():
            monthly[group].extend(values)
    if len(seen) != 10_000 or silver_rows != 350_400_000:
        raise ValueError("La reconciliación global no alcanza los conteos comprometidos")
    return dict(
        release=args.processing_release, seleccion_sha256=selection_hash,
        estado="verificado", lotes=len(batches), perfiles=len(seen), silver_filas=silver_rows,
        atribucion=processing.raw3.ATTRIBUTION,
        filas=[dict(state_code=state, period=period, profiles=len(values),
                    mean_kwh=round(math.fsum(values) / len(values), 2))
               for (state, period), values in sorted(monthly.items())],
    )


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--bucket", required=True)
    parser.add_argument("--salida", type=Path, required=True)
    args = parser.parse_args()
    if args.salida.exists():
        parser.error("La salida ya existe")
    args.datos = processing.REPO / "datos/releases/resstock-seleccion-final-v2"
    args.seed = 22030511
    args.esperados = 10_000
    args.offset = args.lote_inicio = 0
    args.lote_tam, args.max_lotes = 200, 50
    args.release = processing.raw3.RELEASE_DEFAULT
    args.output_release = None
    args.readback_commit = False
    result = reconcile(args)
    with tempfile.TemporaryDirectory(dir=args.salida.parent) as staging:
        draft = Path(staging) / args.salida.name
        shutil.copytree(processing.REPO / "tablero/data/v2", draft)
        table = "gold_resstock_scale10k_monthly"
        artifact = draft / f"{table}.json"
        rows = result.pop("filas")
        processing.write_json(artifact, rows)
        manifest_path = draft / "manifest.json"
        manifest = json.loads(manifest_path.read_text(encoding="utf-8"))
        manifest["scale10k"] = result
        manifest["tables"][table] = dict(file=artifact.name, rows=len(rows),
            bytes=artifact.stat().st_size, sha256=sha256(artifact.read_bytes()).hexdigest(),
            primary_key=["state_code", "period"])
        processing.write_json(manifest_path, manifest)
        draft.rename(args.salida)


if __name__ == "__main__":
    main()
