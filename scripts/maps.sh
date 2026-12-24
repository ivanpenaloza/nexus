#!/usr/bin/env bash
# Downloads the street map (OpenStreetMap) that the portal shows, about 165 MB.
# It is needed once; run it again to get newer streets. Nexus does not have to be running.
set -euo pipefail
cd "$(dirname "$0")/.."

mkdir -p portal/public/maps
docker run --rm --name nexus-maps --memory 1500m --memory-swap 1500m \
  --user "$(id -u):$(id -g)" --env HOME=/tmp --env PIP_NO_CACHE_DIR=1 \
  --volume "$PWD/scripts/maps:/work:ro" --volume "$PWD/portal/public/maps:/out" \
  python:3.12-slim sh -c \
  "pip install --quiet --disable-pip-version-check --root-user-action=ignore --target /tmp/lib pmtiles==3.7.0 \
   && PYTHONPATH=/tmp/lib python /work/build_streets.py /out/streets.pmtiles"
