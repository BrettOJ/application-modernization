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
export IMAGE_REPOSITORY=example/sample
export GITHUB_OUTPUT="$workspace/outputs"
node bin/modernize.cjs prepare "$workspace/application" . "$workspace/out"
bash scripts/validate-chart.sh "$workspace/out/preview/artifacts/local/sample-orders/chart" "$workspace/out/overrides.json"
grep -Fxq 'repository=docker.io/example/sample' "$GITHUB_OUTPUT"
grep -Fxq 'platforms=linux/amd64,linux/arm64' "$GITHUB_OUTPUT"
for arch in amd64 arm64; do
  tag="modernize-sample:$arch"
  docker buildx build --platform "linux/$arch" --load --provenance=false --tag "$tag" "$workspace/application"
  actual=$(docker image inspect --format '{{.Os}}/{{.Architecture}}' "$tag")
  [[ "$actual" == "linux/$arch" ]]
  container=$(docker run --platform "linux/$arch" --detach --user 10001:10001 --cap-drop ALL \
    --security-opt no-new-privileges --publish 127.0.0.1::8080 "$tag")
  addr=$(docker port "$container" 8080/tcp)
  # Docker can accept a connection before Node starts listening, then reset it.
  if ! curl --silent --show-error --fail --max-time 4 --retry 20 --retry-all-errors \
      --retry-delay 1 --output "$workspace/ready.json" "http://$addr/ready" ||
      ! grep -Fq '"ready":true' "$workspace/ready.json"; then
    docker logs "$container" >&2
    exit 1
  fi
  echo "Ready on $actual"
  docker rm -f "$container" >/dev/null
  container=''
done
