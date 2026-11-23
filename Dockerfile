# syntax=docker/dockerfile:1

FROM node:26.13.1-bookworm-slim AS build
WORKDIR /app
COPY package.json package-lock.json ./
# better-sqlite3 ships prebuilt binaries; skipping scripts avoids needing Python and a compiler.
RUN npm ci --ignore-scripts
COPY tsconfig.json tsconfig.server.json vite.config.ts index.html ./
COPY src ./src
RUN npm run build

FROM node:26.13.1-bookworm-slim AS runtime
ENV NODE_ENV=production
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev --ignore-scripts && npm cache clean --force
COPY --from=build /app/dist ./dist
COPY drizzle ./drizzle
# The named volume inherits this directory's owner, so the app can write as node.
RUN mkdir -p /data && chown node:node /data
USER node
EXPOSE 4321
CMD ["node", "dist/cli.js", "serve", "--foreground", "--host", "0.0.0.0", "--port", "4321", "--data-dir", "/data"]
