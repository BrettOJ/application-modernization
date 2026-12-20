#!/usr/bin/env bash
# Apply the same vulnerability policy to local CI images and published digests.
set -euo pipefail
source_type=$1
platform=$2
image=$3
echo "Scanning $platform ($source_type)"
trivy image --image-src "$source_type" --platform "$platform" --scanners vuln \
  --severity HIGH,CRITICAL --ignore-unfixed --exit-code 1 --timeout 10m "$image"
