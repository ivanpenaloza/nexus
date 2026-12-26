# Passwords of the containers and the sample people: made once, kept in .env, never in git.
# Used by the other scripts, from the root of the repository.
secret() {
  grep -qs "^$1=" .env || echo "$1=$(head -c 24 /dev/urandom | od -An -tx1 | tr -d ' \n')" >> .env
}
touch .env && chmod 600 .env
secret NEXUS_MLFLOW_DB_PASSWORD
secret NEXUS_MLFLOW_ADMIN_PASSWORD
secret NEXUS_MLFLOW_SECRET_KEY
secret NEXUS_SEED_PASSWORD
secret NEXUS_AIRFLOW_DB_PASSWORD
secret NEXUS_AIRFLOW_PASSWORD
secret NEXUS_AIRFLOW_JWT_SECRET
