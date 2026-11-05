# Hotel: builds the web and bundles the server from source, then runs it on a small image.
# Build from the repository root:   docker compose -f docker/compose.yaml up -d --build
# Node 22 also exists for 32-bit ARM (Raspberry Pi 3), so this works on amd64, arm64 and armv7.

FROM node:22-alpine AS build
WORKDIR /src
COPY package.json package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY . .
RUN npm run build \
 && npx esbuild server/index.ts --bundle --platform=node --format=esm --target=node20 \
      --outfile=server-bundle/index.mjs --log-level=warning \
      --banner:js="import { createRequire } from 'node:module'; const require = createRequire(import.meta.url);"

FROM node:22-alpine
WORKDIR /app
COPY --from=build /src/dist ./dist
COPY --from=build /src/server-bundle ./server
# data/: saved rooms, stats and (optionally) turn.json. Kept in a volume.
RUN mkdir -p data && chown node:node data

ENV NODE_ENV=production PORT=3000 HOST=0.0.0.0 HOTEL_LAN=0
USER node
VOLUME /app/data
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=5s CMD wget -qO- http://127.0.0.1:3000/api/rooms >/dev/null || exit 1
CMD ["node", "server/index.mjs"]
