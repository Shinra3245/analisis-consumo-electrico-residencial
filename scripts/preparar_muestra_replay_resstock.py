"""Exporta 12 intervalos de la vivienda simulada 259599 con su fecha original en UTC."""
import argparse
from datetime import timedelta, timezone
import json
from pathlib import Path

import pyarrow.parquet as pq


def load_events(parquet):
    columns = ["bldg_id", "timestamp_fin_local", "electricidad_kwh"]
    table = pq.read_table(parquet, columns=columns, filters=[("bldg_id", "=", 259599)])
    rows = table.sort_by("timestamp_fin_local").slice(0, 12).to_pylist()
    if len(rows) != 12:
        raise ValueError("La muestra requiere 12 intervalos del perfil 259599")
    for n, row in enumerate(rows, 1):
        start = row["timestamp_fin_local"] + timedelta(hours=5, minutes=-15)
        yield dict(
            event_id=f"rs-{n:02}", bldg_id=row["bldg_id"],
            timestamp_utc=start.replace(tzinfo=timezone.utc).isoformat().replace("+00:00", "Z"),
            kwh=round(row["electricidad_kwh"], 6),
        )


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("parquet", type=Path)
    parser.add_argument("salida", type=Path)
    args = parser.parse_args()
    with args.salida.open("x", encoding="utf-8") as output:
        for event in load_events(args.parquet):
            output.write(json.dumps(event, separators=(",", ":")) + "\n")
