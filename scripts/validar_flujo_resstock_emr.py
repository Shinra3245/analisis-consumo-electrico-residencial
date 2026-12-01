"""Consume una muestra finita de Kinesis en EMR y verifica la escritura en S3."""
import argparse
import hashlib
import json
from time import monotonic

from pyspark.sql import SparkSession, functions as F


def run(stream, region, expected_path, output):
    spark = SparkSession.builder.appName("ResStockReplayValidation").getOrCreate()
    expected = spark.read.json(expected_path)
    expected_count = expected.count()
    if not 1 <= expected_count <= 1000:
        raise ValueError("La validación requiere entre 1 y 1000 eventos")
    incoming = (
        spark.readStream.format("aws-kinesis")
        .option("kinesis.region", region)
        .option("kinesis.endpointUrl", f"https://kinesis.{region}.amazonaws.com")
        .option("kinesis.failOnDataLoss", "true")
        .option("kinesis.streamName", stream)
        .option("kinesis.consumerType", "GetRecords")
        .option("kinesis.startingPosition", "TRIM_HORIZON")
        .load()
    )
    events = incoming.select(F.from_json(F.col("data").cast("string"), expected.schema).alias("event")).select("event.*")
    silver = f"{output}/silver"
    query = (
        events.writeStream.format("parquet").outputMode("append").option("path", silver)
        .option("checkpointLocation", f"{output}/checkpoint")
        .trigger(processingTime="5 seconds").start()
    )
    deadline = monotonic() + 180
    seen = {}
    try:
        while monotonic() < deadline:
            query.awaitTermination(2)
            if not query.isActive:
                raise RuntimeError("El consumidor se detuvo antes de recibir la muestra")
            for progress in query.recentProgress:
                seen[progress["batchId"]] = progress["numInputRows"]
            if sum(seen.values()) >= expected_count:
                break
        else:
            raise TimeoutError("Kinesis no entregó todos los registros dentro del plazo")
    finally:
        query.stop()

    actual = spark.read.parquet(silver).select(*expected.columns)
    count = actual.count()
    unique = actual.select("event_id").distinct().count()
    if (count != expected_count or unique != expected_count
            or actual.exceptAll(expected).count() or expected.exceptAll(actual).count()):
        raise ValueError("Los eventos escritos en S3 difieren de la muestra de origen")

    rows = [r.asDict() for r in actual.orderBy("event_id").collect()]
    digest = hashlib.sha256(json.dumps(rows, sort_keys=True, separators=(",", ":")).encode()).hexdigest()
    summary = [(stream, count, unique, len({r["bldg_id"] for r in rows}),
                rows[0]["timestamp_utc"], rows[-1]["timestamp_utc"],
                round(sum(r["kwh"] for r in rows), 6), digest)]
    spark.createDataFrame(summary,
        "stream string, eventos long, ids_unicos long, perfiles long, primera_utc string, ultima_utc string, kwh double, sha256 string"
    ).coalesce(1).write.mode("errorifexists").json(f"{output}/gold")
    spark.stop()


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    for arg in ("stream", "region", "expected", "output"):
        parser.add_argument(f"--{arg}", required=True)
    args = parser.parse_args()
    run(args.stream, args.region, args.expected, args.output)
