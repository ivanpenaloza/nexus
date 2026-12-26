# Airflow's API. Nexus is its only user, and its password comes from .env.
set -eu
umask 077
printf '{"nexus": "%s"}' "$NEXUS_AIRFLOW_PASSWORD" > "$AIRFLOW__CORE__SIMPLE_AUTH_MANAGER_PASSWORDS_FILE"
exec airflow api-server
