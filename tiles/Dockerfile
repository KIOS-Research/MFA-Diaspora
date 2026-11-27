FROM alpine:3.23 AS pmtiles
ARG TARGETARCH
RUN apk add --no-cache ca-certificates curl
RUN set -eu; \
    version=1.31.2; \
    case "$TARGETARCH" in \
      amd64) arch=x86_64; checksum=3ed7dbf4ec2e6dfe5e25b6f70d1ffc932729f93c86db353bf514dd71010a312f ;; \
      arm64) arch=arm64; checksum=f8bd47e7ea866863489cad588fbaf2f31f42e5821f7a03f009b3769f05801cb1 ;; \
      *) echo "Unsupported architecture: $TARGETARCH" >&2; exit 1 ;; \
    esac; \
    curl --fail --silent --show-error --location --retry 3 \
      "https://github.com/protomaps/go-pmtiles/releases/download/v${version}/go-pmtiles_${version}_Linux_${arch}.tar.gz" \
      -o /tmp/pmtiles.tar.gz; \
    echo "$checksum  /tmp/pmtiles.tar.gz" | sha256sum -c -; \
    tar -xz -f /tmp/pmtiles.tar.gz -C /usr/local/bin pmtiles

FROM node:22-bookworm-slim AS frontend
WORKDIR /app
COPY frontend/package.json frontend/package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY frontend/index.html frontend/raster.html frontend/vite.raster.config.js ./
COPY frontend/src ./src
RUN npm run build && npx --no-install vite build --config vite.raster.config.js

FROM python:3.13-slim-bookworm AS builder
ENV PYTHONUNBUFFERED=1 PYTHONDONTWRITEBYTECODE=1
WORKDIR /app
RUN apt-get update && apt-get install -y --no-install-recommends \
      chromium-headless-shell fonts-liberation fonts-noto-core fonts-noto-cjk \
    && rm -rf /var/lib/apt/lists/*
COPY --from=pmtiles /usr/local/bin/pmtiles /usr/local/bin/pmtiles
COPY --from=frontend /usr/local/bin/node /usr/local/bin/node
COPY --from=frontend /app/node_modules/playwright-core /app/node_modules/playwright-core
COPY --from=frontend /app/dist-raster /app/dist-raster
COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt
COPY build_tiles.py raster_plan.py render_png.mjs .
ENTRYPOINT ["python", "/app/build_tiles.py"]

FROM nginx:1.28-alpine AS web
COPY nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=frontend /app/dist/ /usr/share/nginx/html/limitedtiles/
