# Brings MLflow's tables up to date, then serves with its own login.
# Someone without a permission sees nothing: default_permission is NO_PERMISSIONS.
set -eu
umask 077
CONFIG=$(mktemp)
cat > "$CONFIG" <<INI
[mlflow]
default_permission = NO_PERMISSIONS
database_uri = ${MLFLOW_BACKEND_STORE_URI}
admin_username = nexus-service
authorization_function = mlflow.server.auth:authenticate_request_basic_auth
auth_cache_ttl_seconds = 60
INI
export MLFLOW_AUTH_CONFIG_PATH="$CONFIG"
mlflow db upgrade "$MLFLOW_BACKEND_STORE_URI"
python -m mlflow.server.auth db upgrade --url "$MLFLOW_BACKEND_STORE_URI"
exec mlflow server --app-name basic-auth
