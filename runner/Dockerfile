# Where the code that people write in Nexus runs. Build from the repository root.
# Everything it downloads has an exact version: this image, by its digest, which has both kinds of
# processor, and every library, by its hash, in requirements.lock (its first lines say how to make
# it again after changing pyproject.toml).
FROM python:3.12-slim@sha256:df5f432ededef71dda688441d1e57f631b2427541ac6cce5cf65da41745d3f76

ENV PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1 PIP_NO_CACHE_DIR=1 PIP_DISABLE_PIP_VERSION_CHECK=1
WORKDIR /app
COPY runner/requirements.lock requirements.lock
# PyTorch comes from its own place, in the build without graphics-card libraries.
RUN pip install --require-hashes --extra-index-url https://download.pytorch.org/whl/cpu \
    -r requirements.lock
COPY runner/nexus_runner nexus_runner

# /jobs is of the user of the API, who leaves the jobs there. The users of the jobs cannot enter.
RUN install -d -o 1000 -g 1000 -m 750 /jobs && install -d -m 711 /work
ENV PYTHONPATH=/app NEXUS_JOBS=/jobs NEXUS_WORK=/work
CMD ["python", "-m", "nexus_runner.supervisor"]
