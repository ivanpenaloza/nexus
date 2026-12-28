#!/bin/sh
# Gives each tool its own database and user in the one Postgres server.
# Runs before the tools start and changes nothing when everything is already there.
set -eu

add() { # name, password
  psql -v ON_ERROR_STOP=1 -v name="$1" -v password="$2" -d postgres -q <<'SQL'
SELECT format('CREATE ROLE %I LOGIN', :'name')
WHERE NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = :'name') \gexec
ALTER ROLE :"name" PASSWORD :'password';
-- In a database managed by AWS, nexus is not the superuser: it needs to be a member of each user to
-- give it a database.
SELECT format('GRANT %I TO CURRENT_USER WITH INHERIT TRUE, SET TRUE', :'name')
WHERE NOT (SELECT rolsuper FROM pg_roles WHERE rolname = current_user) \gexec
SELECT format('CREATE DATABASE %I OWNER %I', :'name', :'name')
WHERE NOT EXISTS (SELECT 1 FROM pg_database WHERE datname = :'name') \gexec
REVOKE CONNECT ON DATABASE :"name" FROM PUBLIC;
SQL
}

add mlflow "$MLFLOW_DB_PASSWORD"
add airflow "$AIRFLOW_DB_PASSWORD"
# The tools cannot open the Nexus database.
psql -v ON_ERROR_STOP=1 -d postgres -qc 'REVOKE CONNECT ON DATABASE nexus FROM PUBLIC'
