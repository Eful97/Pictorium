FROM node:24-bookworm AS source
WORKDIR /src
ARG SOURCE_REPO=https://github.com/Eful97/Pictorium.git
ARG SOURCE_REF=master
COPY . .
# node:24-bookworm already ships git: install it only if a base swap drops it.
# Never disable apt's Release expiry check (it guards against stale-mirror replay).
RUN if [ ! -f package.json ]; then \
      if ! command -v git >/dev/null 2>&1; then \
        apt-get update && apt-get install -y --no-install-recommends git ca-certificates && rm -rf /var/lib/apt/lists/*; \
      fi && \
      git clone --depth 1 --branch "$SOURCE_REF" "$SOURCE_REPO" /tmp/pictorium && \
      cp -a /tmp/pictorium/. .; \
    fi && test -f package.json

FROM node:24-bookworm AS builder
WORKDIR /app
COPY --from=source /src/package.json /src/package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY --from=source /src ./
# Versione di rilascio passata dalle build CI (il context esclude .git, quindi il
# generator non può contare i commit). Se assente, resta la base del package.json.
ARG APP_VERSION
RUN npm run build
# npm also installs the Alpine (musl) build of sharp, which Debian cannot load.
RUN rm -rf .next/standalone/node_modules/@img/*linuxmusl*

# Slim base: about 70% less to download. The full image is only needed to build.
FROM node:24-bookworm-slim AS runner
WORKDIR /app
LABEL org.opencontainers.image.title="Pictorium"
LABEL org.opencontainers.image.description="Dynamic cinematic poster generator for Stremio and media centers"
LABEL org.opencontainers.image.source="https://github.com/Eful97/Pictorium"
LABEL org.opencontainers.image.authors="Eful97"
LABEL org.opencontainers.image.licenses="AGPL-3.0-only"
# CI images get version/revision from docker/metadata-action; this covers manual builds.
ARG APP_VERSION
LABEL org.opencontainers.image.version="${APP_VERSION}"
ENV NODE_ENV=production
ENV NEXT_TELEMETRY_DISABLED=1
ENV PORT=8080
ENV HOSTNAME=0.0.0.0
# Cap memoria JS configurabile per piattaforma: default 384MB (Koyeb tier 512MB).
# Chi ha più RAM (es. HF Spaces 16GB) può alzarlo via build-arg o env di piattaforma.
ARG NODE_MAX_OLD_SPACE=384
ENV NODE_OPTIONS="--max-old-space-size=${NODE_MAX_OLD_SPACE}"
ENV SHARP_CONCURRENCY=2
# Pool libuv condiviso da sharp, resvg renderAsync, fs e DNS dei fetch: il
# default (4) mette in coda le risoluzioni DNS dietro i render concorrenti.
ENV UV_THREADPOOL_SIZE=8
ENV SHARP_CACHE_MEMORY_MB=64
ENV PICTORIUM_DATA_DIR=/data

# In node:24-bookworm-slim l'utente 'node' ha già uid 1000 / gid 1000,
# che coincide esattamente con l'owner dello storage HF Spaces (persistenza distribuita).
# Testo completo AGPL-3.0 a bordo immagine (anche senza .git nel context).
COPY --from=source /src/LICENSE ./LICENSE
# No second node_modules copy: .next/standalone already carries the traced
# production deps (serverExternalPackages: @resvg/resvg-js, sharp, ioredis).
COPY --from=builder /app/public ./public
COPY --from=builder --chown=node:node /app/.next/standalone ./
COPY --from=builder --chown=node:node /app/.next/static ./.next/static
COPY --from=builder /app/entrypoint.sh /entrypoint.sh
# curl: entrypoint.sh uses it for the self-warmup and the slim base lacks it.
RUN apt-get update && apt-get install -y --no-install-recommends tini curl && rm -rf /var/lib/apt/lists/* \
    && chmod +x /entrypoint.sh && mkdir -p /data && chown -R node:node /data

# Esegui il server come utente non-root (principio del minimo privilegio).
USER node

EXPOSE 8080

HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
  CMD node -e "fetch('http://localhost:' + (process.env.PORT || 8080) + '/api/health?probe=1').then(r => r.ok ? process.exit(0) : process.exit(1)).catch(() => process.exit(1))"

# tini reaps orphans (self-warmup subshell) and forwards signals; -s keeps it a
# subreaper even when not PID 1 (e.g. `docker run --init`).
ENTRYPOINT ["/usr/bin/tini", "-s", "--", "/entrypoint.sh"]
