# Multi-stage Dockerfile for Glyph Mania multiplayer backend (ARM64 & x64)
FROM node:22-slim AS builder

WORKDIR /app

COPY package.json ./
RUN npm install --no-audit --no-fund

COPY server.ts tsconfig.json ./
COPY server ./server
COPY src/engine ./src/engine

RUN npm run build:server

# Build a minimal package.json with only runtime dependencies needed by server.js
RUN node -e "\
  const fs = require('node:fs'); \
  const pkg = JSON.parse(fs.readFileSync('package.json', 'utf8')); \
  const keep = ['express', 'ws', '@tensorflow/tfjs']; \
  const deps = {}; \
  for (const name of keep) { if (pkg.dependencies?.[name]) deps[name] = pkg.dependencies[name]; } \
  fs.writeFileSync('runtime-package.json', JSON.stringify({ name: pkg.name, version: pkg.version, type: pkg.type, dependencies: deps }, null, 2)); \
"

FROM node:22-slim AS runtime

WORKDIR /app

COPY --from=builder /app/runtime-package.json ./package.json
RUN npm install --omit=dev --no-audit --no-fund && npm cache clean --force

COPY --from=builder /app/server.js ./server.js

# Copy only the 3 TF.js model artifacts loaded by server/serverRecognizer.ts
RUN mkdir -p ./public/assets/aistudio
COPY public/assets/aistudio/model_b652eae4.json ./public/assets/aistudio/
COPY public/assets/aistudio/group1-shard1of1.bin ./public/assets/aistudio/
COPY public/assets/aistudio/condense_classifier_v4_model_02c5a057.json ./public/assets/aistudio/

ENV NODE_ENV=production
ENV BACKEND_ONLY=true
ENV PORT=3000

EXPOSE 3000

HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:3000/healthz').then(r => process.exit(r.ok ? 0 : 1)).catch(() => process.exit(1))"

USER node

CMD ["node", "server.js"]
