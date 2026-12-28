#!/usr/bin/env bash
# Tests the builder with the Airflow it will run in; needs the image that scripts/dev.sh builds.
set -euo pipefail
cd "$(dirname "$0")/../.."
# The image says that it belongs to the project "nexus". Without another label, Docker Compose takes
# this container for one of the Nexus that is running, and can fail when it ends.
docker run --rm --label com.docker.compose.project=nexus-tests \
  --network none --memory 1g --entrypoint bash \
  -e AIRFLOW_HOME=/tmp/airflow -e AIRFLOW__CORE__LOAD_EXAMPLES=false \
  -v "$PWD/orchestration/nexus_airflow:/opt/nexus/builder/nexus_airflow:ro" \
  -v "$PWD/blocks:/opt/nexus/src/blocks:ro" \
  -v "$PWD/orchestration/tests:/tests:ro" \
  nexus-airflow -c 'airflow db migrate >/dev/null 2>&1; cd /tests && python -W ignore -m unittest'
