#!/usr/bin/env bash
# Exercise the release gate without Docker, registry writes or a vulnerability DB.
set -euo pipefail
tmp=$(mktemp -d)
trap 'rm -rf -- "$tmp"' EXIT
export GITHUB_OUTPUT="$tmp/out" GITHUB_STEP_SUMMARY="$tmp/summary" SCANS="$tmp/scans"
export PLATFORMS=linux/amd64,linux/arm64
repo=example.invalid/test/app
export IMAGE="$repo@sha256:$(printf '%064d' 1)"
export AMD="$repo@sha256:$(printf '%064d' 2)" ARM="$repo@sha256:$(printf '%064d' 3)"
amd='{"platform":{"os":"linux","architecture":"amd64"},"digest":"'"${AMD#*@}"'"}'
arm='{"platform":{"os":"linux","architecture":"arm64"},"digest":"'"${ARM#*@}"'"}'
attestation='{"platform":{"os":"unknown","architecture":"unknown"},"digest":"'"${IMAGE#*@}"'"}'
export INDEX='{"manifests":['"$arm,$attestation,$amd"']}'
export FAIL_SCAN='' FAIL_PULL='' WRONG_ARCH=''

expect_ref() {
  case "$1" in
    linux/amd64) [[ "$2" == "$AMD" ]] ;;
    linux/arm64) [[ "$2" == "$ARM" ]] ;;
    *) return 2 ;;
  esac
}
docker() {
  case "$1" in
    buildx)
      [[ "$*" == "buildx imagetools inspect --raw $IMAGE" && "$PLATFORMS" == *,* ]] || return 2
      echo "$INDEX" ;;
    pull)
      [[ "$2" == --platform && "$3" != "$FAIL_PULL" ]] && expect_ref "$3" "$4" ;;
    image)
      [[ "$2" == inspect && "$3" == --platform ]] && expect_ref "$4" "$7" || return 2
      if [[ "$4" == "$WRONG_ARCH" ]]; then echo linux/386; else echo "$4"; fi ;;
    *) return 2 ;;
  esac
}
trivy() {
  expect_ref "$5" "${!#}" || return 2
  [[ "$*" == "image --image-src remote --platform $5 --scanners vuln --severity HIGH,CRITICAL --ignore-unfixed --exit-code 1 --timeout 10m ${!#}" ]] || return 2
  echo "$5" >> "$SCANS"
  [[ "$5" != "$FAIL_SCAN" ]]
}
export -f docker trivy expect_ref

check_rejection() {
  : > "$GITHUB_OUTPUT"
  : > "$SCANS"
  if bash scripts/verify-image.sh > "$tmp/log" 2>&1; then
    echo 'Unexpected release approval' >&2
    exit 1
  fi
  [[ ! -s "$GITHUB_OUTPUT" && "$(cat "$SCANS")" == "$1" ]] || { cat "$tmp/log" >&2; exit 1; }
}

check_success() {
  : > "$GITHUB_OUTPUT"
  : > "$SCANS"
  bash scripts/verify-image.sh
  [[ "$(cat "$SCANS")" == "$1" && "$(cat "$GITHUB_OUTPUT")" == "image=$IMAGE" ]]
}

both=$'linux/amd64\nlinux/arm64'
FAIL_SCAN=linux/amd64 check_rejection "$both"
FAIL_SCAN=linux/arm64 check_rejection "$both"
FAIL_PULL=linux/amd64 check_rejection linux/arm64
FAIL_PULL=linux/arm64 check_rejection linux/amd64
WRONG_ARCH=linux/arm64 check_rejection linux/amd64
INDEX="{\"manifests\":[$amd]}" check_rejection linux/amd64
INDEX="{\"manifests\":[$amd,$arm,$arm]}" check_rejection linux/amd64
INDEX="{\"manifests\":[$amd,${arm/sha256:/bad:}]}" check_rejection linux/amd64
IMAGE=example.invalid/test/app:latest check_rejection ''
check_success "$both"
# A single-platform vendor manifest has no child index.
PLATFORMS=linux/arm64 IMAGE="$ARM" check_success linux/arm64
echo 'Verified child references, scan failures and immutable release output'
