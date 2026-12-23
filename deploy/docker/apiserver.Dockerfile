# Michelangelo's API server, built from the source in this repository.
#
# Upstream publishes this image, but its published build does not serve the
# evaluation report API. This repository switches that service on
# (michelangelo/go/cmd/apiserver/main.go), so the image is built here.
#
# Build context: the michelangelo/ folder.
FROM golang:1.26 AS build
WORKDIR /src
COPY go ./go
COPY proto-go ./proto-go
WORKDIR /src/go
RUN --mount=type=cache,target=/root/.cache/go-build \
    --mount=type=cache,target=/go/pkg/mod \
    CGO_ENABLED=0 go build -buildvcs=false -o /out/apiserver ./cmd/apiserver

# Same base as michelangelo/docker/service.Dockerfile.
FROM gcr.io/distroless/base-nossl-debian12:latest@sha256:e35893f8ca1cabfbd60394af94899c20930c4615355adf97c5da660a51b61bca
COPY --from=build /out/apiserver /app
COPY go/cmd/apiserver/config /config
ENTRYPOINT ["/app"]
