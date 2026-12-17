#!/usr/bin/env bash
set -euo pipefail
chart=$1
override=$2
helm lint --strict "$chart" --values "$override"
manifest=$(mktemp)
trap 'rm -f "$manifest"' EXIT
helm template smoke "$chart" --values "$override" > "$manifest"
grep -q '^kind: Deployment$' "$manifest"
grep -q '^kind: Service$' "$manifest"
grep -Eq 'image: ".+@sha256:[0-9a-f]{64}"' "$manifest"
