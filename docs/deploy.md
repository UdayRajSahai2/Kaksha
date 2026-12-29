# Deploying the public demo

How to run Kaksha on a server for others to see (spec OPS-04, week 14). The demo has no Space-Track data and no CDMs (spec ING-08): `KAKSHA_LOCAL_FEATURES` is `false` in `infra/compose.stack.yml` and must stay so.

## What it needs

- A Linux server with Docker Engine and the Compose plugin. Two vCPUs and 4 GB of memory is enough; the containers use about 2 GB together.
- A domain name pointing at the server, for HTTPS.
- About 10 GB of disk: images, the databases (the catalogue keeps only the latest element set for most objects; telemetry keeps 14 days of raw samples) and the raw response cache.

## First start

1. Clone the repository on the server.
2. Create `deploy.env` in the folder above the repository, never committed, with long random values (`openssl rand -hex 32`):

   ```bash
   KAKSHA_DB_PASSWORD=...           # main database
   TELEMETRY_DB_PASSWORD=...        # telemetry database
   TELEMETRY_INGEST_TOKEN=...       # 32+ random characters; only the simulator uses it
   KAKSHA_CONTACT=you@example.org   # sent in the User-Agent to CelesTrak and SWPC, as their policies ask
   KAKSHA_BIND=127.0.0.1            # the web container listens on loopback; the TLS proxy below faces the internet
   ```

3. Start it:

   ```bash
   docker compose -f infra/compose.stack.yml -p kaksha-stack --env-file ../deploy.env up -d --build
   ```

   The `seed` container migrates both databases and fetches CelesTrak and SWPC once. Then `worker`, `api`, `sim` and `web` run. Check with `docker compose -p kaksha-stack ps` and `curl http://127.0.0.1:8080/v1/health`.

4. Put HTTPS in front, in one of two ways.

   **Caddy on the host** (`/etc/caddy/Caddyfile`; open ports 80 and 443):

   ```
   kaksha.example.org {
   	reverse_proxy 127.0.0.1:8080 {
   		header_up -Cf-Connecting-Ip
   	}
   }
   ```

   Caddy obtains and renews the certificate itself. The `header_up` line matters: the stack trusts that header to name the visitor, so a proxy that is not Cloudflare must remove it, or a visitor could write any address there and escape the rate limit. Any other proxy works too, as long as it passes WebSocket upgrades on `/v1/telemetry/*/stream` and does not buffer or compress the launch event stream `/v1/launches/stream` (`text/event-stream`).

   **Cloudflare Tunnel** (no open web ports, no certificate to manage; the domain is on Cloudflare): in the Cloudflare dashboard create a tunnel of type Cloudflared, run the install command it shows on the server (it holds a secret token), and add a public hostname with the service `HTTP`, `localhost:8080`. Cloudflare adds the DNS record. Leave "Cache Everything" and Rocket Loader off for this hostname. Only SSH needs to be open in the firewall.

   Checked 29 December 2026 with this Caddyfile: a `Cf-Connecting-Ip` header reaches the API as the visitor's address, and an address written by the visitor into `X-Forwarded-For` does not.

   Checked 21 November 2026 through the stack's own Caddy (`web`, port 8080): a status change written to the database reached an open `/v1/launches/stream` 5 s later, inside the API's 10 s poll, with the connection still open and the response uncompressed even when the client accepts gzip (the API sends `Cache-Control: no-transform`).

## Running it

| Task | Command (from the repository, with `-f infra/compose.stack.yml -p kaksha-stack`) |
| --- | --- |
| Logs | `docker compose ... logs -f worker api` |
| Health and ingestion lag | `curl http://127.0.0.1:8080/v1/health` |
| Update to a new commit | `git pull`, then `docker compose ... --env-file ../deploy.env up -d --build` (migrations run first) |
| Back up the catalogue | `docker compose ... exec db pg_dump -U postgres kaksha > kaksha.sql` |
| Stop everything | `docker compose ... down` (data stays in the volumes; `down -v` deletes it) |

**A source stopped us.** CelesTrak answers HTTP 403 to a second download inside one 2-hour update, and blocks addresses that keep erring. Kaksha's clients stop at the first non-200 answer and record a halt; later runs skip that source. The health endpoint's ingestion lag grows, and the log says `Source asked us to stop`. Read the logged reason. When it is safe, wait for the source's next update, then resume once:

```bash
docker compose ... exec worker node apps/worker/src/ingest.ts --resume
```

Do not loop this. A restarted container on the same address within the same update window gets the same 403.

## Safety checklist before making it public

- [ ] `deploy.env` has new random secrets, not the laptop defaults in `compose.stack.yml`, and is not in git.
- [ ] `KAKSHA_LOCAL_FEATURES` is `false`, so no Space-Track rows or CDMs can be served.
- [ ] `KAKSHA_CONTACT` is set, so data providers can reach you.
- [ ] Only the TLS proxy is reachable from outside. The database ports are not published in `compose.stack.yml`; check the server firewall too.
- [ ] The telemetry ingest endpoint rejects requests without the token (`curl -X POST .../v1/telemetry/KAKSHA-SIM-1/packets` answers 401).
- [ ] The site shows "not for operational use" and the Known limits and Data sources pages (`/limits`, `/sources`).
