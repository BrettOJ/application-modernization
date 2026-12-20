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

# Render the pilot's local and cloud settings without depending on a live GitOps repo.
cp -R test/jetson "$workspace/desired"
export GITHUB_REPOSITORY="${GITHUB_REPOSITORY:-example/pilot}"
export GITHUB_SHA="${GITHUB_SHA:-0000000000000000000000000000000000000000}"
export TOOL_SHA="$GITHUB_SHA" APP_NAME=sample-orders
PLAN=$(sed -n 's/^plan=//p' "$GITHUB_OUTPUT")
IMAGE=$(sed -n 's/^image=//p' "$GITHUB_OUTPUT")
export PLAN IMAGE EXPECTED_DIGEST="${IMAGE#*@}"
node bin/modernize.cjs stage "$workspace/desired" "$workspace/local"
node bin/modernize.cjs promote "$workspace/desired" "$workspace/cloud"
diff -r "$workspace/desired/artifacts/local/$APP_NAME" "$workspace/desired/artifacts/cloud/$APP_NAME"
for target in local cloud; do
  chart="$workspace/desired/artifacts/$target/$APP_NAME/chart"
  values="$workspace/$target/overrides.json"
  bash scripts/validate-chart.sh "$chart" "$values"
  helm template "$APP_NAME" "$chart" --values "$values" > "$workspace/$target.yaml"
  grep -Fq 'values: ["amd64","arm64"]' "$workspace/$target.yaml"
  grep -Fq 'name: "application-gitops"' "$workspace/desired/clusters/$target/apps/$APP_NAME.yaml"
done
grep -Fq 'name: "registry-read"' "$workspace/local.yaml"
if grep -Fq 'registry-read' "$workspace/cloud.yaml"; then exit 1; fi
echo "Verified both Helm targets and the local-only pull secret"

for arch in amd64 arm64; do
  tag="modernize-sample:$arch"
  docker buildx build --platform "linux/$arch" --load --provenance=false --tag "$tag" "$workspace/application"
  actual=$(docker image inspect --format '{{.Os}}/{{.Architecture}}' "$tag")
  [[ "$actual" == "linux/$arch" ]]
  container=$(docker run --platform "linux/$arch" --detach --user 10001:10001 --cap-drop ALL \
    --security-opt no-new-privileges --publish 127.0.0.1::8080 "$tag")
  # Ensure the actual final filesystem excludes even an unlinked global npm installation.
  docker exec "$container" sh -ec '
    test "$(id -u)" = 10001
    test ! -e /usr/local/lib/node_modules/npm
    for tool in npm npx yarn; do
      if command -v "$tool" >/dev/null; then echo "Unexpected $tool in runtime" >&2; exit 1; fi
    done
    node --version
  '
  echo "Verified non-root Node runtime without npm, npx or yarn on $actual"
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
