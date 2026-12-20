#!/usr/bin/env bash
# Run from the repository root. Exercise the release gate without a registry.
set -euo pipefail
tmp=$(mktemp -d)
trap 'rm -rf -- "$tmp"' EXIT
export GITHUB_OUTPUT="$tmp/out" GITHUB_STEP_SUMMARY="$tmp/summary" SCANS="$tmp/scans"
export PLATFORMS=linux/amd64,linux/arm64
export IMAGE=example.invalid/test/app@sha256:$(printf '%064d' 1)

docker() {
  case "$1" in
    pull) [[ "$3" != "$FAIL_PULL" ]] ;;
    image) printf '%s\n' "$4" ;;
    *) return 2 ;;
  esac
}
trivy() {
  [[ "$*" == "image --image-src remote --platform $5 --scanners vuln --severity HIGH,CRITICAL --ignore-unfixed --exit-code 1 --timeout 10m $IMAGE" ]] || return 2
  echo "$5" >> "$SCANS"
  [[ "$5" != "$FAIL_SCAN" ]]
}
export -f docker trivy

check_rejection() {
  : > "$GITHUB_OUTPUT"
  : > "$SCANS"
  if bash scripts/verify-image.sh > "$tmp/log" 2>&1; then
    echo 'Unexpected release approval' >&2
    exit 1
  fi
  [[ ! -s "$GITHUB_OUTPUT" && "$(cat "$SCANS")" == "$1" ]]
}

both=$'linux/amd64\nlinux/arm64'
export FAIL_SCAN=linux/amd64 FAIL_PULL=''
check_rejection "$both"
FAIL_SCAN=linux/arm64
check_rejection "$both"
FAIL_SCAN=''
FAIL_PULL=linux/amd64
check_rejection linux/arm64
FAIL_PULL=''
IMAGE=example.invalid/test/app:latest check_rejection ''
: > "$SCANS"
bash scripts/verify-image.sh
[[ "$(cat "$SCANS")" == "$both" && "$(cat "$GITHUB_OUTPUT")" == "image=$IMAGE" ]]
echo 'Verified both platform scans, failure handling and immutable output'
