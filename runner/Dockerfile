# Where the code that people write in Nexus runs. Build from the repository root.
FROM python:3.12-slim

ENV PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1 PIP_NO_CACHE_DIR=1
WORKDIR /app
COPY runner/pyproject.toml pyproject.toml
# PyTorch comes from its own place, in the build without graphics-card libraries.
RUN mkdir nexus_runner && touch nexus_runner/__init__.py \
    && pip install --extra-index-url https://download.pytorch.org/whl/cpu -e .
COPY runner/nexus_runner nexus_runner

# /jobs is of the user of the API, who leaves the jobs there. The users of the jobs cannot enter.
RUN install -d -o 1000 -g 1000 -m 750 /jobs && install -d -m 711 /work
ENV NEXUS_JOBS=/jobs NEXUS_WORK=/work
CMD ["python", "-m", "nexus_runner.supervisor"]
