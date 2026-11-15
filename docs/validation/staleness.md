# Position error against element age

Spec HIST-05: "element age at the viewing time and an uncertainty overlay that grows with age". Measured 15 November 2026 with `pnpm validate:staleness` (staleness-v1) on history up to 2026-11-15 05:36 UTC. The script reads Space-Track history on a local instance; this page publishes only the summary.

## Method (fixed before the first run)

- **Objects.** The 204 tracked objects (CelesTrak groups `stations`, `visual` and `gps-ops`), with CelesTrak and Space-Track history counted once per element set.
- **Anchors.** For each object, one element set about every 2 days over the year to 15 November 2026.
- **Pairs.** For each anchor and each age bin (0.5, 1, 2, 3, 5, 7, 10, 14, 21 and 30 days), the later element set whose epoch is closest to anchor + age, within ±15 % of the age. Pairs that straddle a detected manoeuvre (detector manoeuvre-v1) are left out.
- **Error.** The distance in TEME between the anchor propagated to the later set's epoch and the later set at its own epoch.
- **Regimes.** By the anchor's mean orbit: LEO with perigee below 500 km (drag dominates), LEO with perigee 500 km or higher, and MEO between 18,000 km perigee and 23,000 km apogee (the GPS constellation). An object whose perigee crossed 500 km during the year counts in both LEO regimes: 55 + 118 + 32 objects.

**What this measures.** It measures how far a prediction drifts from the next fits, not from the true position. The later element set has its own fit error, of order a kilometre in LEO (Known limits), so the smallest ages are understated. Each age bin also includes the object-to-object spread: the 95th percentile is set by the objects that drift most, such as low, high-drag debris.

## Result

LEO, perigee below 500 km (55 objects):

| Age (days) | Pairs | Median (km) | 95th percentile (km) |
| --- | --- | --- | --- |
| 0.5 | 2,141 | 0.26 | 1.8 |
| 1 | 5,442 | 0.62 | 8.3 |
| 2 | 6,443 | 2.1 | 27 |
| 3 | 6,819 | 4.9 | 59 |
| 5 | 6,848 | 15 | 163 |
| 7 | 6,747 | 32 | 330 |
| 10 | 6,558 | 69 | 677 |
| 14 | 6,309 | 150 | 1,390 |
| 21 | 5,887 | 373 | 3,121 |
| 30 | 5,460 | 732 | 5,998 |

LEO, perigee 500 km or higher (118 objects):

| Age (days) | Pairs | Median (km) | 95th percentile (km) |
| --- | --- | --- | --- |
| 0.5 | 6,454 | 0.08 | 0.50 |
| 1 | 14,230 | 0.15 | 0.93 |
| 2 | 16,727 | 0.30 | 2.3 |
| 3 | 17,668 | 0.46 | 4.3 |
| 5 | 17,848 | 0.77 | 11 |
| 7 | 17,816 | 1.5 | 22 |
| 10 | 17,661 | 3.7 | 47 |
| 14 | 17,434 | 8.6 | 98 |
| 21 | 17,083 | 22 | 224 |
| 30 | 16,638 | 45 | 434 |

MEO, GPS (32 objects):

| Age (days) | Pairs | Median (km) | 95th percentile (km) |
| --- | --- | --- | --- |
| 0.5 | 983 | 0.11 | 0.74 |
| 1 | 2,282 | 0.17 | 0.71 |
| 2 | 2,560 | 0.33 | 1.0 |
| 3 | 2,628 | 0.52 | 1.5 |
| 5 | 3,334 | 1.1 | 2.9 |
| 7 | 3,523 | 1.9 | 4.8 |
| 10 | 3,536 | 3.8 | 8.6 |
| 14 | 3,524 | 7.5 | 15 |
| 21 | 3,411 | 17 | 31 |
| 30 | 3,250 | 36 | 58 |

The full values are in `STALENESS_TABLE` (`packages/astro/src/staleness.ts`). The largest single differences in every regime reach thousands of kilometres. These are manoeuvres the detector missed and occasional bad element sets, and the 95th percentile is robust to them.

## Reading it

- **Growth is close to a power law, and drag makes it steep.** Below 500 km the median grows about 1,000-fold from 1 to 30 days. Along-track error from a mis-modelled drag grows with the square of time, and the drag itself changes with solar activity. Above 500 km the median is 15 to 20 times smaller at the same age; GPS orbits, with no drag, are slower still.
- **The overlay uses these numbers directly.** `positionUncertainty` interpolates log-log between the bins, holds the first bin for ages under 12 h, and gives no number past 30 days or for orbits not measured here (GEO, HEO, other MEO). Each column is made non-decreasing first: the MEO 95th percentile measured 0.74 km at 12 h and 0.71 km at 1 day, which is sampling noise.
- **On the globe**, the selected object carries a sphere with the 95th percentile radius; below a few kilometres it is smaller than a pixel at globe scale. The selection panel gives the median and 95th percentile in text.

## Not covered

- The error is not split into along-track, cross-track and radial components. Most of it is along-track in LEO, so a sphere overstates the cross-track and radial spread.
- GEO and HEO are not measured: no tracked object samples them.
- A manoeuvre after the epoch is not in these numbers. The app says separately that manoeuvres after the epoch are not reflected.
