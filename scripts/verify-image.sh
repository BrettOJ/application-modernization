#!/usr/bin/env bash
set -euo pipefail
: "$IMAGE" "$PLATFORMS"
[[ "$IMAGE" =~ @sha256:[a-f0-9]{64}$ ]] || { echo "Missing immutable digest" >&2; exit 1; }
[[ -n "$PLATFORMS" ]]
IFS=, read -ra targets <<< "$PLATFORMS"
for target in "${targets[@]}"; do
  case "$target" in
    linux/amd64|linux/arm64) ;;
    *) echo "Unsupported architecture" >&2; exit 1 ;;
  esac
  # Pull and check the actual platform, including single-arch vendor manifests.
  docker pull --platform "$target" "$IMAGE"
  format='{{.Os}}/{{.Architecture}}'
  actual=$(docker image inspect --platform "$target" --format "$format" "$IMAGE" 2>/dev/null ||
           docker image inspect --format "$format" "$IMAGE")
  [[ "$actual" == "$target" ]] || { echo "Expected $target, got $actual" >&2; exit 1; }
  trivy image --image-src remote --platform "$target" --scanners vuln \
    --severity HIGH,CRITICAL --ignore-unfixed --exit-code 1 --timeout 10m "$IMAGE"
done
printf 'image=%s\n' "$IMAGE" >> "$GITHUB_OUTPUT"
printf 'Verified image \x60%s\x60 for %s\n' "$IMAGE" "$PLATFORMS" >> "$GITHUB_STEP_SUMMARY"
