"""Construye los resúmenes anuales AMY 2018 desde el Parquet nacional oficial."""
import argparse
import hashlib
import json
from pathlib import Path

import numpy as np
import pyarrow.parquet as pq

from preparar_datos import ENERGY, METADATA, STATES, TYPE


def summarize(path):
    columns = ["bldg_id", "completed_status", "in.state", TYPE, "weight", ENERGY]
    data = pq.read_table(path, columns=columns).to_pandas()
    models = data.loc[data.completed_status == "Success"].copy()
    if models[columns].isna().any().any() or models.bldg_id.duplicated().any():
        raise ValueError("Modelo exitoso incompleto o duplicado")
    if not np.isfinite(models[[ENERGY, "weight"]]).all().all() or (models.weight <= 0).any():
        raise ValueError("Energía o peso inválido")
    if set(models["in.state"]) != STATES:
        raise ValueError("Cobertura geográfica distinta de los 50 estados y DC")
    models["weighted_kwh"] = models[ENERGY] * models.weight
    rows = []
    for state, group in models.groupby("in.state", observed=True):
        rows.append(dict(state_code=state, year=2018, models=len(group),
                         total_mwh=round(group.weighted_kwh.sum() / 1000, 3),
                         mean_kwh=round(group.weighted_kwh.sum() / group.weight.sum(), 2),
                         housing_types=sorted(group[TYPE].unique().tolist())))
    return rows


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("parquet", type=Path, help=METADATA)
    parser.add_argument("output", type=Path)
    args = parser.parse_args()
    with args.parquet.open("rb") as src:
        digest = hashlib.file_digest(src, "sha256").hexdigest()
    rows = summarize(args.parquet)
    args.output.write_text(json.dumps(dict(source=METADATA, sha256=digest, rows=rows),
                                      ensure_ascii=False, indent=2) + "\n")
