# Kaksha

**Kaksha** (कक्षा, "orbit") is an orbital operations console. It ingests public orbit data, predicts where satellites are, analyses how their orbits change, screens for close approaches, plans ground station passes and runs a simulated telemetry dashboard with alarms. A 3D globe and a 2D map are the visual layer; the analysis is the substance.

> **Not for operational use.** Positions and conjunctions come from public element sets propagated with SGP4 and are screening-grade. See [Known limits](docs/known-limits.md).

## Run it

With [Docker](https://docs.docker.com/get-docker/) and nothing else:

```bash
docker compose -f infra/compose.stack.yml -p kaksha-stack up --build
```

Then open <http://127.0.0.1:8080>. The first start builds the images and seeds the database from CelesTrak, NOAA SWPC and Launch Library 2; allow a few minutes. Space-Track is not needed. With [pnpm](https://pnpm.io) installed, `pnpm stack` runs the same command. To run it on a server, see [`docs/deploy.md`](docs/deploy.md).

## Five-minute tour

| Open | Question it answers | What to notice |
| --- | --- | --- |
| **Globe** (`/`) | Where is everything now? | Every object with a public element set, propagated in Web Workers over an Earth lit by the computed Sun; a one-minute tour for newcomers; click one for its element set's age, its position uncertainty at that age (the sphere) and links |
| **Your sky** (`/sky`) | What is above me right now? | Real stars, planets, the Moon and satellites from your own horizon, within 0.007° of Skyfield, and when to go outside for the Space Station |
| **Passes** (`/passes?sat=25544`) | When does the ISS pass over me? | Rise, peak and set refined by root finding, sky plot, Doppler; your station stays in your browser |
| **Orbit history** (`/sat/25544`) | Did it manoeuvre recently? When will it come down? | Trend charts with detected manoeuvres, and a reentry *range* for decaying objects |
| **Close approaches** (`/conjunctions`) | What came close? | Miss distance, relative speed and RTN position at closest approach; no probability of collision without a covariance |
| **Telemetry** (`/telemetry`) | Is the spacecraft healthy? | A synthetic satellite's CCSDS packets checked by limit, rate, z-score and combined rules; acknowledge alarms |
| **Beyond Earth** (`/solar`) | Where are the planets and deep-space spacecraft now? | Sun, Moon, planets and 15 spacecraft from JPL Horizons on the same time slider, true or logarithmic scale, light time from Earth; predicted paths dashed |
| **Launches and satellites** (`/industry`) | How many objects are up there, and whose? | Catalogue counts by status, type and owner from CelesTrak SATCAT, each with its source, definition and download time; an equal-area density map that turns into points when you zoom in or filter; launch sites, and upcoming launches from Launch Library 2 with a countdown no finer than each NET's precision and status changes pushed live (SSE); flown launches matched to the catalogued objects they put in orbit, with a stated confidence; detail panels for each satellite, launch, site, vehicle and owner, each ending with its source and download time |
| **Known limits** (`/limits`) | What do the models ignore? | Every approximation and its size, mirrored from [`docs/known-limits.md`](docs/known-limits.md) |
| **Help** (`/help`) | What does this page or button do? | Every view, control, column and term explained, with where each number comes from; mirrored from [`docs/help.md`](docs/help.md) |
| **Workbench** (`/workbench`) | Is the propagator right? | Paste a TLE or OMM, and re-run the 33 published SGP4 verification cases in the browser |

Every number on screen traces to a source, an epoch and a model. Each page opens with a plain sentence and keeps the full technical table under it; words with a dotted underline explain themselves.

## How it is checked

| Check | Reference | Result | Details |
| --- | --- | --- | --- |
| SGP4 | Vallado et al. verification vectors (33 cases) | 0.12 mm max | [sgp4-verification](docs/validation/sgp4-verification.md) |
| Frames | Skyfield, same models | 0.0015 mm max | [skyfield-crosscheck](docs/validation/skyfield-crosscheck.md) |
| Passes | Skyfield `find_events` | 0.17 s | [passes-crosscheck](docs/validation/passes-crosscheck.md) |
| Eclipses | Skyfield, DE421 | 0.27 s | [eclipse-crosscheck](docs/validation/eclipse-crosscheck.md) |
| Manoeuvre detector | 49 GPS NANUs, 8 ISS reboosts, 92 objects that cannot manoeuvre | ISS 8/8, GPS 37/46; 0.1–0.2 false detections per object-year | [manoeuvre-detector](docs/validation/manoeuvre-detector.md) |
| Decay estimate | 24 known reentries, half held out | Range held 91 % of held-out trials (nominal 80 %) | [decay-reentries](docs/validation/decay-reentries.md) |
| Position vs element age | A year of the tracked objects' own history | 0.6 km median after 1 day below 500 km | [staleness](docs/validation/staleness.md) |
| Sun, Moon, planets; ICRF to TEME | JPL DE421 through Skyfield | Within 1 arcmin; frame within 0.1 arcsec | [bodies-crosscheck](docs/validation/bodies-crosscheck.md) |
| The sky from a station | JPL DE421 through Skyfield, three stations | Planets 0.007°, stars 0.006°, darkness 4.2 s | [sky-crosscheck](docs/validation/sky-crosscheck.md) |
| Conjunction screening | Public CDMs of a test day | 22 of 22 events found, TCA within 0.43 s | [conjunctions-cdm](docs/validation/conjunctions-cdm.md) |
| Launch-to-object matching | LL2's own designators, 246 launches of 2026 | 236 of 236 matches agree; recall 99.2 % | [launch-matching](docs/validation/launch-matching.md) |
| Deep-space spacecraft | JPL Horizons hourly states at each spacecraft's hardest point | 15 stored; daily interpolation under 4 km on smooth arcs, up to 605,000 km near Juno's perijove, shown with matching precision | [horizons-spacecraft](docs/validation/horizons-spacecraft.md) |
| Telemetry alarms | Scheduled fault injection | Every fault raises its expected alarms, nothing else | [telemetry-faults](docs/validation/telemetry-faults.md) |

Still open: the frame-time budget on a real GPU ([measurements](docs/validation/performance.md)).

## How it is built

TypeScript end to end. `packages/astro` holds all the astrodynamics (SGP4 through a typed wrapper, frames, passes, eclipses, Doppler, decay, conjunctions) with no UI, network or database code, so the browser and the server run the same functions. `apps/worker` ingests and analyses on a schedule; `apps/api` (Fastify, OpenAPI from Zod) serves it and takes telemetry; `apps/web` (React, plain three.js, uPlot) draws it; `apps/telemetry-sim` is the synthetic spacecraft. PostgreSQL holds the catalogue and history; TimescaleDB holds telemetry. Reasons for each choice: [`docs/TECH_STACK.md`](docs/TECH_STACK.md) and [`docs/decisions/`](docs/decisions/README.md).

## Develop

```bash
pnpm install
pnpm check      # typecheck + lint + test (needs PostgreSQL and the telemetry container; see AGENTS.md)
pnpm dev        # the web app at http://localhost:5173
```

Backend: PostgreSQL 18 locally, Docker for the telemetry database, and `.env` copied from `.env.example`:

```bash
pnpm db:migrate         # create or update the tables
pnpm seed               # migrations, one CelesTrak, SWPC and Launch Library 2 ingestion, analyses, screening
pnpm telemetry:db       # TimescaleDB in Docker, then pnpm telemetry:migrate
pnpm api                # the API on port 3000; pnpm dev proxies /v1 to it
pnpm worker             # keep ingesting and analysing on a schedule
pnpm sim                # the synthetic spacecraft
```

On your own machine only, with a Space-Track account in `.env` and `KAKSHA_LOCAL_FEATURES=true`: `pnpm backfill:spacetrack` (two years of history), `pnpm spacetrack:snapshot` (the full catalogue and public CDMs), and the `pnpm validate:*` scripts that produced the results above. Space-Track data never leaves that machine.

Read [`AGENTS.md`](AGENTS.md) first, then the role guide in [`docs/`](docs/README.md) that fits the task. Requirements, phases and the performance budget live in [`kaksha-spec.md`](kaksha-spec.md).

## Data sources

CelesTrak, NOAA SWPC and The Space Devs Launch Library 2 (thespacedevs.com) in the public demo; Space-Track for local-only features. Earth imagery: NASA GIBS. Stars: Yale Bright Star Catalogue. Terms and attribution are in [`docs/data-sources.md`](docs/data-sources.md), also in the app at `/sources`.
