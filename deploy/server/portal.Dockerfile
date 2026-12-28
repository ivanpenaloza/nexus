# Only makes the screens as plain files, which scripts/server.sh leaves in S3.
# docker build -f deploy/server/portal.Dockerfile --output FOLDER .
FROM node:24-slim AS build
WORKDIR /app
COPY portal/package.json portal/package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY portal ./
RUN npm run build

FROM scratch
COPY --from=build /app/dist /
