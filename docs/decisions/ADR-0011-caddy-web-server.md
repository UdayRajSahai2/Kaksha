# ADR-0011: Caddy serves the web app and proxies the API in the stack

**Status:** Accepted, 21 November 2026. Added in week 14 as "pending approval"; approved by the owner on 21 November 2026.

## Context

The Docker stack (`infra/compose.stack.yml`, `pnpm stack`) needs one origin for the built web app and the API, so the browser needs no CORS. Three paths under `/v1` stay open for a long time:

- the telemetry WebSocket, `/v1/telemetry/*/stream`;
- the launch Server-Sent Events, `/v1/launches/stream`;
- everything else, which is ordinary requests.

Development already uses one origin: Vite proxies `/v1` to the API.

## Decision

- A `web` container from `caddy:2.11.7-alpine`, configured by `infra/Caddyfile`:
  - serves the built app from `/srv`, falling back to `index.html` for client routes;
  - reverse-proxies `/v1/*` to `api:3000`;
  - gzip, and the headers `X-Content-Type-Options`, `Referrer-Policy` and `X-Frame-Options`.
- It listens on 8080, bound to loopback unless `KAKSHA_BIND` says otherwise. A public deployment puts HTTPS in front (`docs/deploy.md`), for which a host Caddy is suggested because it obtains and renews certificates itself; any proxy that passes WebSocket upgrades and unbuffered event streams works.
- The API trusts `X-Forwarded-For` only because Caddy is the one container that can reach it.

## Alternatives

- **nginx.** Equally capable. Needs explicit settings for the WebSocket upgrade and for not buffering the event stream, and does no certificate management.
- **The API serves the static files.** One fewer container, but it mixes serving pages into the API process and puts static traffic through Node.

## Consequences

- One more image in the stack, pinned like the others.
- Caddy's reverse proxy passes WebSocket upgrades as is and flushes `text/event-stream` responses immediately (Caddy documentation, `reverse_proxy`, `flush_interval`). For Kaksha this was checked in the running stack: telemetry in week 14, launch events on 21 November 2026 (`docs/deploy.md`).
