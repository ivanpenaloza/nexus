# The MLflow server. Nexus shows its contents, so people rarely open it directly.
FROM python:3.12-slim
# The API and the blocks must use this same version.
ARG MLFLOW_VERSION=3.19.0
RUN pip install --no-cache-dir "mlflow[auth]==${MLFLOW_VERSION}" "psycopg[binary]" boto3
RUN useradd --uid 1000 --create-home mlflow && install -d -o mlflow /artifacts
COPY start.sh /start.sh
USER mlflow
EXPOSE 5000
CMD ["sh", "/start.sh"]
