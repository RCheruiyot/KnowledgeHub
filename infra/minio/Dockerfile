# MinIO community images are no longer publicly distributed. Build pinned
# upstream releases instead of depending on Docker Hub or Quay mirrors.
FROM golang:1.25-alpine AS server-build
ARG MINIO_VERSION=RELEASE.2025-10-15T17-29-55Z
RUN CGO_ENABLED=0 go install github.com/minio/minio@${MINIO_VERSION}

FROM golang:1.25-alpine AS client-build
ARG MC_VERSION=RELEASE.2025-08-13T08-35-41Z
RUN CGO_ENABLED=0 go install github.com/minio/mc@${MC_VERSION}

FROM alpine:3.22 AS runtime
RUN apk add --no-cache ca-certificates

FROM runtime AS server
COPY --from=server-build /go/bin/minio /usr/local/bin/minio
EXPOSE 9000 9001
ENTRYPOINT ["minio"]
CMD ["server", "/data", "--console-address", ":9001"]

FROM runtime AS client
COPY --from=client-build /go/bin/mc /usr/local/bin/mc
ENTRYPOINT ["mc"]
