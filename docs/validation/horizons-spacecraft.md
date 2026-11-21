# Deep-space spacecraft from JPL Horizons

Spec BEY-02; week 17, "15 spacecraft stored; past and predicted paths drawn differently; validation note written". Fetched 21 November 2026 with `pnpm horizons` and checked with `pnpm validate:horizons`:

- **Stored data:** daily heliocentric states, ICRF axes, geometric, km and km/s, a year either side of the fetch. Horizons API version 1.2.
- **Checks:** the stored data, plus one hourly reference request per spacecraft that the screen below flags.

## Method (fixed before the first run)

- **Labels:** the target name Horizons printed must contain the expected name, so a wrong ID is never stored under the wrong label.
- **Past and predicted:** the view draws states before the download time solid and states after it dashed.
- **Two-day screen:** every other daily state is dropped and interpolated (cubic Hermite, as the view does) from its neighbours two days apart, then compared with Horizons' own state. This shows where daily sampling is weak.
- **One-day check:** for each spacecraft over 10,000 km on the screen, Horizons' hourly states over the two days around its worst point are the reference. The view's interpolation of the stored daily states is compared with them at each hour.

## Result: labels, coverage, past and predicted

All 15 stored.

| Spacecraft | Horizons target name | Daily states | Past / predicted | From the Sun at fetch |
| --- | --- | ---: | ---: | ---: |
| BepiColombo | MPO-BepiColombo (Spacecraft) (-121) | 506 | 366 / 140 | 0.344 au |
| Europa Clipper | Europa Clipper (spacecraft) (-159) | 731 | 366 / 365 | 0.919 au |
| Hayabusa2 | Hayabusa 2 (spacecraft) (-37) | 434 | 366 / 68 | 1.059 au |
| James Webb Space Telescope | James Webb Space Telescope (spacecraft) (-170) | 731 | 366 / 365 | 0.998 au |
| JUICE | JUICE (spacecraft) (-28) | 731 | 366 / 365 | 0.864 au |
| Juno | Juno (spacecraft) (-61) | 731 | 366 / 365 | 5.317 au |
| Lucy | Lucy (spacecraft) (-49) | 731 | 366 / 365 | 5.227 au |
| Mars Reconnaissance Orbiter | Mars Reconnaissance Orbiter (spacecraft) (-74) | 423 | 366 / 57 | 1.616 au |
| New Horizons | New Horizons (spacecraft) (-98) | 731 | 366 / 365 | 66.119 au |
| OSIRIS-APEX | OSIRIS-REx (spacecraft) (-64) | 731 | 366 / 365 | 0.916 au |
| Parker Solar Probe | Parker Solar Probe (spacecraft) (-96) | 731 | 366 / 365 | 0.397 au |
| Psyche | Psyche (spacecraft) (-255) | 731 | 366 / 365 | 1.889 au |
| Solar Orbiter | Solar Orbiter (spacecraft) (-144) | 731 | 366 / 365 | 0.890 au |
| Voyager 1 | Voyager 1 (spacecraft) (-31) | 731 | 366 / 365 | 172.424 au |
| Voyager 2 | Voyager 2 (spacecraft) (-32) | 731 | 366 / 365 | 144.537 au |

Three predictions end early because Horizons publishes no ephemeris beyond these dates:

- BepiColombo, 11 April 2027;
- Hayabusa2, 29 January 2027;
- Mars Reconnaissance Orbiter, 18 January 2027.

The first fetch failed for all three. The job now reads the end date from Horizons' error and asks once more, up to the day before it. Those three show shorter dashed paths.

Two fixes came from this run:

- **The early-end retry above**, in `apps/worker/src/jobs/ingest-horizons.ts`.
- **A label fix:** Horizons names Hayabusa2 "Hayabusa 2", and the label check rejected it until the expected name was corrected.

## Result: interpolation

Two-day screen (worst day per spacecraft):

| Spacecraft | Worst miss at 2-day spacing | When |
| --- | ---: | --- |
| Voyager 1, Voyager 2 | under 1 m | |
| New Horizons | 3 m | |
| James Webb Space Telescope | 3.5 km | 2026-11-04 |
| Hayabusa2 | 2,994 km | 2026-08-04 |
| Lucy | 6,550 km | 2027-04-03 |
| JUICE | 10,407 km | 2026-09-27 |
| Europa Clipper | 82,995 km | 2026-12-02 |
| Solar Orbiter | 87,804 km | 2026-12-24 |
| OSIRIS-APEX | 102,742 km | 2027-03-16 |
| BepiColombo | 104,264 km | 2027-03-06 |
| Mars Reconnaissance Orbiter | 133,006 km | 2026-04-06 |
| Juno | 901,641 km | 2027-08-01 |
| Psyche | 984,028 km | 2027-02-28 |
| Parker Solar Probe | 1,957,531 km | 2027-05-27 |

At the view's own one-day spacing, against Horizons' hourly states over the two days around each worst point:

| Spacecraft | Max position error | Max speed error | Likely cause (not checked against mission timelines unless stated) |
| --- | ---: | ---: | --- |
| Juno | 605,310 km | 14.71 km/s | Juno orbits Jupiter; most likely a close pass (perijove) |
| Parker Solar Probe | 233,193 km | 8.95 km/s | Most likely a perihelion, where it moves fastest and turns hardest |
| Solar Orbiter | 45,278 km | 1.47 km/s | A sharp turn; likely a planetary flyby |
| Mars Reconnaissance Orbiter | 40,192 km | 4.29 km/s | It orbits Mars in about 2 hours, so daily states alias the orbit |
| BepiColombo | 40,108 km | 3.78 km/s | A sharp turn; likely a planetary flyby |
| OSIRIS-APEX | 35,462 km | 4.02 km/s | A sharp turn; likely a planetary flyby |
| JUICE | 86 km | 0.00 km/s | |
| Europa Clipper | 17 km | 0.00 km/s | |
| Psyche | 0 km | 0.00 km/s | The trajectory bends exactly at a day boundary (likely a modelled burn), which one-day intervals never straddle |

**What this means on screen.** For most spacecraft most of the time, the error is far below what the table shows (3 decimals of an au is 150,000 km). Near the events above, it is not. Juno's speed could be off by 15 km/s, and its distance in the third decimal.

**Fix.** The view now estimates the error at the view time from the samples themselves (`interpolationError` in `packages/astro/src/hermite.ts`). It runs the same leave-one-out test, on the samples either side of the view time only, and shows each spacecraft value only to the decimals that error allows, marked ≈ when any were dropped; hovering gives the size. The estimate is not a proven bound. In all 9 hourly comparisons above it was at least as large as the real one-day error: 1.5 to 8.4 times larger for the six with large errors, and over 100 times larger for JUICE, Europa Clipper and Psyche. The rule of thumb that the error falls with the fourth power of the spacing does not hold for an orbiter whose orbit is shorter than a day, so it is not used.

## Limits of this check

- The reference is Horizons itself at a finer step, so this measures the view's interpolation, not Horizons' accuracy. Horizons' own trajectories are reconstructions or plans from the mission teams.
- The hourly reference covers only the two days around each spacecraft's worst point. Elsewhere, the two-day screen and the on-screen estimate are the evidence.
- A planet orbiter's position on a solar-system scale is close to its planet's. Kaksha does not snap it to the planet; it shows the interpolated state with its stated precision.
