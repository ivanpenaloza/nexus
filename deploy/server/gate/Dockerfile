# The gate of VS Code on the server: it asks Nexus who comes, and takes each one to their own.
FROM nginxinc/nginx-unprivileged:1.29.8-alpine
COPY gate.conf.template /etc/nginx/templates/default.conf.template
# Who knows the names in Docker. In Kubernetes it is another one.
ENV NEXUS_GATE_NAMES=127.0.0.11
