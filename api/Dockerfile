# The Nexus API. Build from the repository root: docker build -f api/Dockerfile .
FROM python:3.12-slim

ENV PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1 PIP_NO_CACHE_DIR=1
WORKDIR /app

# Installed first and from the metadata only, so code changes do not reinstall dependencies.
COPY kpi/pyproject.toml kpi/pyproject.toml
COPY blocks/pyproject.toml blocks/pyproject.toml
COPY api/pyproject.toml api/pyproject.toml
RUN mkdir -p kpi/nexus_kpi blocks/nexus_blocks api/nexus_api \
    && touch kpi/nexus_kpi/__init__.py blocks/nexus_blocks/__init__.py api/nexus_api/__init__.py \
    && pip install -e ./kpi -e ./blocks -e ./api

COPY kpi kpi
COPY blocks blocks
COPY api api

# /dags is where Nexus leaves the pipelines for Airflow, and /jobs the code of people to run.
RUN useradd --create-home nexus && mkdir -p /data /dags && chown nexus /data /dags \
    && install -d -o nexus -g nexus -m 750 /jobs
USER nexus
WORKDIR /app/api
ENV NEXUS_STORAGE_URL=file:///data
EXPOSE 8000

# Bring the database up to date, then serve.
CMD ["sh", "-c", "alembic upgrade head && uvicorn nexus_api.main:app --host 0.0.0.0 --port 8000"]
