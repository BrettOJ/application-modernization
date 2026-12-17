#!/usr/bin/env bash
set -euo pipefail
workspace=$(mktemp -d)
container=''
cleanup() {
  if [[ -n "$container" ]]; then docker rm -f "$container" >/dev/null; fi
  rm -rf -- "$workspace"
}
trap cleanup EXIT
cp -R examples/service "$workspace/application"
export DOCKERHUB_NAMESPACE=example
node bin/modernize.cjs prepare "$workspace/application" . "$workspace/out"
bash scripts/validate-chart.sh "$workspace/out/preview/artifacts/local/sample-orders/chart" "$workspace/out/overrides.json"
docker build --tag modernize-sample:ci "$workspace/application"
container=$(docker run --detach --user 10001:10001 --cap-drop ALL --security-opt no-new-privileges \
  --publish 127.0.0.1::8080 modernize-sample:ci)
addr=$(docker port "$container" 8080/tcp)
curl --fail --retry 10 --retry-connrefused --retry-delay 1 "http://$addr/ready" | grep -q '"ready":true'
