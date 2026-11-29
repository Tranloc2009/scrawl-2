FROM node:22-bookworm-slim AS base
WORKDIR /app

# Install native build & image libs for better-sqlite3 and sharp
RUN apt-get update && apt-get install -y --no-install-recommends \
    python3 make g++ libvips-dev ca-certificates curl \
  && rm -rf /var/lib/apt/lists/*

COPY package.json ./
RUN npm install --no-audit --no-fund

COPY . .
RUN npm run build

ENV NODE_ENV=production
ENV PORT=3000
EXPOSE 3000

HEALTHCHECK --interval=30s --timeout=5s --start-period=15s --retries=3 \
  CMD curl -fsS http://127.0.0.1:3000/api/health || exit 1

CMD ["npx", "tsx", "server.ts"]
