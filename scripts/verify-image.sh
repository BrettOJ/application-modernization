#!/usr/bin/env bash
set -euo pipefail
: "$IMAGE" "$PLATFORMS"
[[ "$IMAGE" =~ @sha256:[a-f0-9]{64}$ ]] || { echo "Missing immutable digest" >&2; exit 1; }
[[ -n "$PLATFORMS" ]]
IFS=, read -ra targets <<< "$PLATFORMS"
# A classic Docker store cannot bind one index digest to two platform images.
# Resolve the immutable index once. Single-platform vendor images need no index.
if (( ${#targets[@]} > 1 )); then
  if ! index=$(docker buildx imagetools inspect --raw "$IMAGE"); then
    echo 'Could not read the multi-platform image index' | tee -a "$GITHUB_STEP_SUMMARY" >&2
    exit 1
  fi
fi

platform_digest() {
  node -e '
    const {manifests} = JSON.parse(require("node:fs").readFileSync(0, "utf8"));
    const [os, arch] = process.argv[1].split("/");
    const matches = manifests.filter(m =>
      m.platform?.os === os && m.platform?.architecture === arch &&
      m.annotations?.["vnd.docker.reference.type"] !== "attestation-manifest");
    if (matches.length !== 1 || !/^sha256:[0-9a-f]{64}$/.test(matches[0].digest)) process.exit(1);
    process.stdout.write(matches[0].digest);
  ' "$1" <<< "$index"
}

failed=()
for target in "${targets[@]}"; do
  case "$target" in
    linux/amd64|linux/arm64) ;;
    *) echo "Unsupported architecture" >&2; exit 1 ;;
  esac
  ref=$IMAGE
  if (( ${#targets[@]} > 1 )); then
    if ! digest=$(platform_digest "$target"); then
      echo "Expected exactly one valid image manifest for $target" >&2
      failed+=("$target (manifest)")
      continue
    fi
    ref="${IMAGE%@*}@$digest"
  fi
  # Check the image config as well as the platform advertised in the index.
  echo "Verifying $target ($ref)"
  if ! docker pull --platform "$target" "$ref"; then
    failed+=("$target (pull)")
    continue
  fi
  format='{{.Os}}/{{.Architecture}}'
  if ! actual=$(docker image inspect --platform "$target" --format "$format" "$ref" 2>/dev/null ||
                docker image inspect --format "$format" "$ref") || [[ "$actual" != "$target" ]]; then
    echo "Could not verify $target, got $actual" >&2
    failed+=("$target (architecture)")
    continue
  fi
  if ! bash "$(dirname "$0")/scan-image.sh" remote "$target" "$ref"; then
    failed+=("$target (Trivy)")
  fi
done
if ((${#failed[@]})); then
  printf 'Image verification failed for %s\n' "${failed[@]}" | tee -a "$GITHUB_STEP_SUMMARY" >&2
  exit 1
fi
printf 'image=%s\n' "$IMAGE" >> "$GITHUB_OUTPUT"
printf 'Verified image \x60%s\x60 for %s\n' "$IMAGE" "$PLATFORMS" >> "$GITHUB_STEP_SUMMARY"
