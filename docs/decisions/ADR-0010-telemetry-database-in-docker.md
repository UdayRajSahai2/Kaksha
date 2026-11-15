# ADR-0010: Telemetry in its own TimescaleDB container

**Status:** Accepted, 15 November 2026 (week 13). Amends ADR-0004, which planned TimescaleDB as an extension of the one native database.

## Context

TimescaleDB is not available for the native Windows PostgreSQL 18 install. ADR-0004's fallback was to move the whole database into the `timescale/timescaledb` image. Docker Desktop costs memory on the 8 GB laptop, and the main database (element sets, history, derived data) works well natively.

## Decision

- Telemetry and alarms live in a **separate database in Docker**, `timescale/timescaledb:2.31.0-pg18` (released 20 October 2026), started by `pnpm telemetry:db` from `infra/docker-compose.yml`. The port is bound to loopback only, memory is capped at 512 MB, and `shared_buffers` is 128 MB.
- The main database stays native PostgreSQL 18.
- The API is the only writer of the telemetry database (ingest path) and the only reader; it connects when `TELEMETRY_DATABASE_URL` is set and runs without telemetry otherwise.
- Migrations for it are in `infra/telemetry-migrations/`, applied by `pnpm telemetry:migrate`. The migration runner moved to `@kaksha/shared/migrate` so both databases use the same code.
- The default image includes features under the Timescale License (continuous aggregates, retention policies). Self-hosting them, as here, is allowed. Offering TimescaleDB itself as a service is not, and Kaksha does not.

## Alternatives

- **Move everything into the container** (ADR-0004's fallback). One database, but Docker's memory cost all day, and a dump and restore of 400,000 history rows for no gain in the analyses.
- **Plain PostgreSQL tables for telemetry.** No new service, but hand-written retention and roll-ups, against the stack plan.

## Consequences

- Two connection strings. Nothing joins across them: telemetry is about the synthetic spacecraft, not the catalogue.
- Telemetry tests need TimescaleDB: locally the same container (`kaksha_telemetry_test`), in CI a second service with the same image.
- Week 14's Compose file adds the other services around this one.
