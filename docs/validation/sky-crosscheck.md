# The sky from a station, against Skyfield

Spec SKY-01 to SKY-03. Measured 29 December 2026 by `packages/astro/src/sky.crosscheck.test.ts` (runs in `pnpm test`).

**Reference.** `notebooks/skyfield_crosscheck.py sky` writes `packages/astro/src/__fixtures__/skyfield/skyfield-sky.json`: apparent places (light time, aberration and deflection included, no refraction) from JPL DE421 through Skyfield 1.55, seen from Bengaluru, near Kiruna and Santiago at 12 instants from 2024 to 2028.

| Check | Cases | Tolerance set before the run | Worst |
| --- | --- | --- | --- |
| Sun, Moon and planets: direction in the sky | 180 | 0.03° | 0.0067° |
| Stars: ICRF direction to azimuth and elevation | 144 | 0.012° | 0.0062° |
| Moon: lit fraction of the disc | 12 | 0.002 | 0.00003 |
| Darkness (Sun 6° below the horizon): start and end | 33 nights | 30 s | 4.2 s, near Kiruna |

The rest is mostly what Kaksha leaves out: annual aberration (up to 20.5 arcsec, 0.0057°) and UT1 - UTC (up to 13.5 arcsec). For scale, the full Moon is about 0.5° wide.

Not covered: refraction, which lifts everything near the horizon by about 0.5° in a real sky, and how bright anything looks.
