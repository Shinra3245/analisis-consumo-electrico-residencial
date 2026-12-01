"""Extrae una semana UTC de demanda reportada por PJM desde el CSV EIA-930."""
import argparse
import csv
from datetime import datetime, timedelta
import json
from pathlib import Path

SOURCE = "https://www.eia.gov/electricity/gridmonitor/sixMonthFiles/EIA930_BALANCE_2025_Jan_Jun.csv"
START = datetime(2025, 1, 2)
END = START + timedelta(days=7)


def extract(path):
    selected = {}
    with path.open(encoding="utf-8-sig", newline="") as source:
        for row in csv.DictReader(source):
            if row["Balancing Authority"] != "PJM":
                continue
            hour = datetime.strptime(row["UTC Time at End of Hour"], "%m/%d/%Y %I:%M:%S %p")
            if START <= hour < END:
                demand = int(row["Demand (MW)"])
                if hour in selected or demand <= 0:
                    raise ValueError(f"Demanda inválida o duplicada para {hour}")
                selected[hour] = demand
    expected = {START + timedelta(hours=i) for i in range(168)}
    if set(selected) != expected:
        raise ValueError("Se esperaban 168 horas consecutivas para PJM")
    return [
        dict(timestamp_end_utc=hour.isoformat() + "Z", balancing_authority="PJM", demand_mw=demand)
        for hour, demand in sorted(selected.items())
    ]


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("csv", type=Path, help=SOURCE)
    parser.add_argument("output", type=Path)
    args = parser.parse_args()
    args.output.write_text(json.dumps(extract(args.csv), indent=2) + "\n", encoding="utf-8")
