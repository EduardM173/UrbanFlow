FROM node:24.12.0-bookworm-slim AS deps
WORKDIR /urbanflow
ENV PRISMA_HIDE_UPDATE_MESSAGE=1
RUN apt-get update && apt-get install -y --no-install-recommends openssl ca-certificates && rm -rf /var/lib/apt/lists/*
COPY package.json package-lock.json ./
COPY apps/web/package.json apps/web/package.json
RUN npm ci --no-audit --no-fund --cache /tmp/npm && rm -rf /tmp/npm

FROM deps AS build
COPY . .
RUN npm run build && npm prune --omit=dev --no-audit --no-fund && npm cache clean --force

FROM node:24.12.0-bookworm-slim
WORKDIR /urbanflow
RUN apt-get update && apt-get install -y --no-install-recommends openssl ca-certificates && rm -rf /var/lib/apt/lists/*
COPY --from=build /urbanflow/node_modules ./node_modules
COPY --from=build /urbanflow/dist ./dist
COPY --from=build /urbanflow/apps/web/dist ./apps/web/dist
COPY package.json ./
COPY scripts ./scripts
COPY tests ./tests
COPY emulators/reader.mjs ./emulators/reader.mjs
ENV NODE_ENV=production
