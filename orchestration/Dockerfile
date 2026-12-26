# Airflow, which runs the pipelines of Nexus. Build from the repository root.
# People use Nexus; Airflow's own screen is for whoever looks after the server.
FROM apache/airflow:slim-3.4.1-python3.12

RUN pip install --no-cache-dir "apache-airflow==3.4.1" apache-airflow-providers-postgres \
      --constraint https://raw.githubusercontent.com/apache/airflow/constraints-3.4.1/constraints-3.12.txt

USER root
RUN install -d -o airflow -g 0 -m 775 /opt/nexus \
    && install -d -o 1000 -g 0 -m 775 /opt/nexus/dags /data
USER airflow

# The blocks have their own Python, so their libraries never meet the ones Airflow needs.
COPY orchestration/needs.py kpi/pyproject.toml /tmp/kpi/
COPY blocks/pyproject.toml /tmp/blocks/
RUN python /tmp/kpi/needs.py /tmp/kpi/pyproject.toml /tmp/blocks/pyproject.toml > /tmp/needs.txt \
    && python -m venv /opt/nexus/venv \
    && /opt/nexus/venv/bin/pip install --no-cache-dir -r /tmp/needs.txt

# On a laptop docker-compose.yml puts the folders of the repository over these.
COPY kpi /opt/nexus/src/kpi
COPY blocks /opt/nexus/src/blocks
COPY seed /opt/nexus/src/seed
COPY orchestration/nexus_airflow /opt/nexus/builder/nexus_airflow
COPY orchestration/init.sh orchestration/api.sh /opt/nexus/
ENV PYTHONPATH=/opt/nexus/builder PYTHONDONTWRITEBYTECODE=1
