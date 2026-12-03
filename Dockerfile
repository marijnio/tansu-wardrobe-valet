# Stage 1: Build shared, client, and server
FROM node:24-slim AS builder

WORKDIR /app

COPY package.json package-lock.json tsconfig.base.json ./
COPY shared/package.json shared/tsconfig.json ./shared/
COPY server/package.json server/tsconfig.json ./server/
COPY client/package.json client/tsconfig.json ./client/

RUN npm ci

COPY shared ./shared
COPY server ./server
COPY client ./client
COPY config ./config

RUN npm run build && npm prune --omit=dev

# Stage 2: Slim single-container runtime
FROM node:24-slim AS runner

WORKDIR /app

ENV NODE_ENV=production \
    PORT=3000 \
    DATA_DIR=/data \
    TRUST_PROXY=true \
    MALLOC_ARENA_MAX=2 \
    NODE_OPTIONS="--max-old-space-size=512"

LABEL org.opencontainers.image.source="https://github.com/marijnio/tansu-wardrobe-valet" \
      org.opencontainers.image.description="Tansu — Self-hosted AI capsule wardrobe manager with manga-styled wardrobe valets"

COPY --from=builder /app/package.json ./package.json
COPY --from=builder /app/node_modules ./node_modules
COPY --from=builder /app/shared/package.json ./shared/package.json
COPY --from=builder /app/shared/dist ./shared/dist
COPY --from=builder /app/server/package.json ./server/package.json
COPY --from=builder /app/server/dist ./server/dist
COPY --from=builder /app/client/dist ./client/dist
COPY --from=builder /app/config ./config

RUN mkdir -p /data/uploads /data/valets

VOLUME ["/data"]
EXPOSE 3000

HEALTHCHECK --interval=30s --timeout=5s --start-period=15s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:' + (process.env.PORT || 3000) + '/api/health').then(r => process.exit(r.ok ? 0 : 1)).catch(() => process.exit(1))"

CMD ["node", "server/dist/index.js"]
