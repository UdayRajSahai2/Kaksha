# Kaksha images (spec OPS-04): one workspace install, two targets.
#   app: the API, worker and telemetry simulator (Node runs the TypeScript sources directly)
#   web: the built web app behind Caddy, which also proxies /v1 (and its WebSocket) to the API
# Built by infra/compose.stack.yml; the context is the repository root.

FROM node:24.22.1-bookworm-slim AS deps
WORKDIR /app
RUN corepack enable && corepack prepare pnpm@12.18.0 --activate
COPY . .
RUN pnpm install --frozen-lockfile

FROM deps AS web-build
RUN pnpm --filter @kaksha/web build

FROM caddy:2.11.7-alpine AS web
COPY infra/Caddyfile /etc/caddy/Caddyfile
COPY --from=web-build /app/apps/web/dist /srv

FROM deps AS app
ENV NODE_ENV=production
RUN mkdir -p /app/data/raw && chown -R node:node /app/data
USER node
