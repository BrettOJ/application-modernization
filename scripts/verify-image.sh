#!/usr/bin/env bash
set -euo pipefail
: "$IMAGE" "$PLATFORMS"
[[ "$IMAGE" =~ @sha256:[a-f0-9]{64}$ ]] || { echo "Missing immutable digest" >&2; exit 1; }
[[ -n "$PLATFORMS" ]]
IFS=, read -ra targets <<< "$PLATFORMS"
failed=()
for target in "${targets[@]}"; do
  case "$target" in
    linux/amd64|linux/arm64) ;;
    *) echo "Unsupported architecture" >&2; exit 1 ;;
  esac
  # Pull and check the actual platform, including single-arch vendor manifests.
  echo "Verifying $target"
  if ! docker pull --platform "$target" "$IMAGE"; then
    failed+=("$target (pull)")
    continue
  fi
  format='{{.Os}}/{{.Architecture}}'
  if ! actual=$(docker image inspect --platform "$target" --format "$format" "$IMAGE" 2>/dev/null ||
                docker image inspect --format "$format" "$IMAGE") || [[ "$actual" != "$target" ]]; then
    echo "Could not verify $target, got $actual" >&2
    failed+=("$target (architecture)")
    continue
  fi
  if ! bash "$(dirname "$0")/scan-image.sh" remote "$target" "$IMAGE"; then
    failed+=("$target (Trivy)")
  fi
done
if ((${#failed[@]})); then
  printf 'Image verification failed for %s\n' "${failed[@]}" | tee -a "$GITHUB_STEP_SUMMARY" >&2
  exit 1
fi
printf 'image=%s\n' "$IMAGE" >> "$GITHUB_OUTPUT"
printf 'Verified image \x60%s\x60 for %s\n' "$IMAGE" "$PLATFORMS" >> "$GITHUB_STEP_SUMMARY"
