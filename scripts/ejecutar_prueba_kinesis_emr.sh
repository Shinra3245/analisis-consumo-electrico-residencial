#!/usr/bin/env bash
set -euo pipefail
if [[ $# -ne 1 || ! -f "$1" ]]; then
    echo "Uso: bash scripts/ejecutar_prueba_kinesis_emr.sh muestra.jsonl" >&2
    exit 2
fi
sample=$1
script_dir=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)
expected=$(wc -l < "$sample")
if (( expected < 1 || expected > 1000 )); then
    echo "Se requieren entre 1 y 1000 registros JSONL terminados en salto de línea" >&2
    exit 2
fi
export AWS_DEFAULT_REGION=us-east-1 AWS_PAGER=
bucket=$(aws s3api list-buckets --query "Buckets[?starts_with(Name, 'bigdata-consumo-residencial-lab')].Name" --output text)
[[ "$bucket" =~ ^bigdata-consumo-residencial-lab[a-z0-9-]+$ ]]
subnet=$(aws ec2 describe-subnets --filters Name=default-for-az,Values=true --query 'Subnets[?State==`available`]|[0].SubnetId' --output text)
[[ "$subnet" =~ ^subnet-[a-f0-9]+$ ]]
name=resstock-e2e-$(date -u +%Y%m%d%H%M%S)
prefix="validation/kinesis-emr/$name"
dest="s3://$bucket/$prefix"
cluster=
stream_created=false
cleanup() {
    if [[ -n "$cluster" ]]; then
        aws emr terminate-clusters --cluster-ids "$cluster" >/dev/null || true
    fi
    if "$stream_created"; then
        aws kinesis delete-stream --stream-name "$name"
        timeout 120 aws kinesis wait stream-not-exists --stream-name "$name" && echo STREAM_ELIMINADO
    fi
}
trap cleanup EXIT
printf 'EVIDENCIA_S3=%s\n' "$prefix"
aws s3 cp "$script_dir/validar_flujo_resstock_emr.py" "$dest/input/consumer.py" --sse AES256 --only-show-errors
aws s3 cp "$sample" "$dest/input/events.jsonl" --sse AES256 --only-show-errors
aws kinesis create-stream --stream-name "$name" --shard-count 1 --stream-mode-details StreamMode=PROVISIONED
stream_created=true
timeout 150 aws kinesis wait stream-exists --stream-name "$name"
while IFS= read -r event; do
    aws kinesis put-record --stream-name "$name" --partition-key replay --data "$(printf '%s' "$event" | base64 -w0)" >/dev/null
done < "$sample"
printf 'ENVIADOS=%s\n' "$expected"
steps=$(python -c 'import json,sys; d,s=sys.argv[1:]; print(json.dumps([dict(Type="CUSTOM_JAR",Name="ResStock Kinesis Spark S3",ActionOnFailure="TERMINATE_CLUSTER",Jar="command-runner.jar",Args=["spark-submit","--master","yarn","--deploy-mode","cluster",d+"/input/consumer.py","--stream",s,"--region","us-east-1","--expected",d+"/input/events.jsonl","--output",d])]))' "$dest" "$name")
cluster=$(aws emr create-cluster --name "$name" --release-label emr-7.1.0 --applications Name=Spark --service-role EMR_DefaultRole --ec2-attributes "InstanceProfile=LabInstanceProfile,SubnetId=$subnet" --instance-type m5.xlarge --instance-count 1 --no-termination-protected --auto-terminate --auto-termination-policy IdleTimeout=300 --log-uri "$dest/logs/" --steps "$steps" --query ClusterId --output text)

echo CLUSTER_CREADO
timeout 900 aws emr wait cluster-terminated --cluster-id "$cluster"
aws emr describe-cluster --cluster-id "$cluster" --query 'Cluster.Status.[State,StateChangeReason.Code]' --output text
step=$(aws emr list-steps --cluster-id "$cluster" --query 'Steps[0].Status.State' --output text)
printf 'PASO=%s\n' "$step"
test "$step" = COMPLETED
gold=$(aws s3api list-objects-v2 --bucket "$bucket" --prefix "$prefix/gold/part-" --query 'Contents[0].Key' --output text)
aws s3 cp "s3://$bucket/$gold" - --only-show-errors
aws s3api list-objects-v2 --bucket "$bucket" --prefix "$prefix/checkpoint/" --query 'length(Contents || `[]`)' --output text
echo VALIDACION_COMPLETA
