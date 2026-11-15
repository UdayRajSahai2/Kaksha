# Eclipse cross-check against Skyfield

Spec ECL-01; week 9 "eclipse times validated against a reference". Measured 12 November 2026.

**Reference.** `notebooks/skyfield_crosscheck.py eclipses` writes `packages/astro/src/__fixtures__/skyfield/skyfield-eclipses.json`: for four LEO cases from the SGP4 verification set (6251, 28057, 29238, 88888), one day from each epoch, every shadow entry and exit from Skyfield's `is_sunlit` with the JPL DE421 ephemeris, found by `find_discrete` on a 1-minute grid.

**Compared.** `packages/astro/src/eclipse.crosscheck.test.ts` runs Kaksha's `eclipseIntervals` (30 s step, bisection to 1 ms) on the same windows.

**Models differ on purpose.** Kaksha: a cylinder of the Earth's equatorial radius, and the Astronomical Almanac low-precision Sun (0.01°). Skyfield: the line from the satellite to the Sun's centre against the Earth's sphere, with DE421. Both put the boundary at the Sun's centre, not at the penumbra edges.

| Transitions | Max error | Median | RMS | Tolerance (fixed before the run) |
| --- | --- | --- | --- | --- |
| 123 | 0.27 s | 0.09 s | 0.12 s | 5 s, and the same count and order |

Real shadow edges are spread over 10 to 20 s in LEO by the penumbra; Kaksha reports the centre of that band.
