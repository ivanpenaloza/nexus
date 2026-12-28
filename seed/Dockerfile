# Creates the sample projects, then ends. Build from the repository root.
FROM python:3.12-slim

ENV PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1 PIP_NO_CACHE_DIR=1
# The seed prints its story; warnings of the libraries are for the tests.
ENV PYTHONWARNINGS=ignore
WORKDIR /app

# Installed first and from the metadata only, so code changes do not reinstall dependencies.
COPY kpi/pyproject.toml kpi/pyproject.toml
COPY blocks/pyproject.toml blocks/pyproject.toml
COPY api/pyproject.toml api/pyproject.toml
COPY runner/pyproject.toml runner/pyproject.toml
COPY seed/pyproject.toml seed/pyproject.toml
RUN mkdir -p kpi/nexus_kpi blocks/nexus_blocks api/nexus_api runner/nexus_runner seed/nexus_seed \
    && touch kpi/nexus_kpi/__init__.py blocks/nexus_blocks/__init__.py \
        api/nexus_api/__init__.py runner/nexus_runner/__init__.py seed/nexus_seed/__init__.py \
    && pip install --extra-index-url https://download.pytorch.org/whl/cpu \
        -e ./kpi -e ./blocks -e ./api -e ./runner -e ./seed

COPY kpi kpi
COPY blocks blocks
COPY api api
COPY runner runner
COPY seed seed

# The same user number as the API, so both can write the uploaded files.
RUN useradd --uid 1000 --create-home nexus
USER nexus
ENTRYPOINT ["python", "-m", "nexus_seed"]
