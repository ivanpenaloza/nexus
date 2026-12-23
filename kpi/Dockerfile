FROM python:3.12-slim

ENV PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1
WORKDIR /app

COPY pyproject.toml ./
COPY nexus_kpi ./nexus_kpi
RUN pip install --no-cache-dir . && useradd --uid 10001 --no-create-home app

USER 10001
EXPOSE 8080
CMD ["uvicorn", "nexus_kpi.api:app", "--host", "0.0.0.0", "--port", "8080"]
