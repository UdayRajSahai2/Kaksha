# Decay estimator against known reentries

Spec HIST-04; week 11 "decay ranges compared with known reentries". Measured 15 November 2026 with `pnpm validate:decay` (decay-v1). The script needs the Space-Track history, so it runs on a local instance only; this page publishes only the summary.

## Method (fixed before the first run)

**Model.** `packages/astro/src/decay.ts`. A Theil-Sen slope of the mean semi-major axis over the shortest recent window (3 to 240 days) in which the fall is at least 10 robust standard deviations of the fit scatter. Density against altitude has the shape of the U.S. Standard Atmosphere 1976 (NASA-TM-X-74335, Table I); its level and the object's ballistic coefficient are absorbed into the fitted rate. The fall rate is integrated down to 120 km mean height. Solar activity is not forecast; instead, the nominal remaining time is scaled by an empirical band.

**Cases.** 24 objects that reentered between July 2024 and September 2026 (`apps/worker/src/validation/reentry-cases.ts`). They were chosen from the CelesTrak SATCAT before any estimate was run: near-circular (apogee minus perigee at most 60 km), at least 300 days in orbit, no known propulsion or drag manoeuvring, and 8 each of rocket bodies, debris and payloads spread over the decay dates. They alternate by decay date into a calibration set and a held-out set of 12 each.

**Reference.** The SATCAT decay date, a whole UTC day, taken as noon with ±12 h resolution. A range "contains" the reentry if it overlaps that day.

**Trials.** For each case, estimates "as of" 1, 2, 3, 5, 7, 10, 14, 21, 30, 45, 60, 90, 120, 180, 270 and 365 days before the reference, using only element sets with epochs by then. Remaining times count from the latest of those epochs, as the estimator's range does.

**Calibration.** Within each band of nominal remaining time, the low and high factors are the 10th and 90th percentiles of actual / nominal remaining time over the calibration trials: a nominal 80 % range. A band with fewer than 10 calibration trials reuses the next shorter band's factors.

## Cases

| Set | NORAD | Name | Type | Decay (SATCAT) | Element sets | First epoch |
| --- | --- | --- | --- | --- | --- | --- |
| calibration | 60218 | RESURS-P 1 DEB | DEB | 2024-07-12 | 9 | 2024-07-08 |
| held-out | 47957 | BEESAT-6 | PAY | 2024-07-14 | 678 | 2023-01-01 |
| calibration | 12155 | SL-3 R/B | R/B | 2024-08-23 | 1457 | 2023-01-01 |
| held-out | 51059 | KEPLER-17 (KARINA) | PAY | 2024-09-15 | 1149 | 2023-01-01 |
| calibration | 50578 | COSMOS 1408 DEB | DEB | 2024-10-04 | 998 | 2023-01-01 |
| held-out | 44820 | CZ-4C R/B | R/B | 2024-11-10 | 1412 | 2023-01-01 |
| calibration | 41234 | NOAA 16 DEB | DEB | 2024-11-29 | 780 | 2023-01-01 |
| held-out | 60954 | SAKURA | PAY | 2024-11-29 | 164 | 2024-09-03 |
| calibration | 46811 | CZ-2C R/B | R/B | 2025-01-14 | 1333 | 2023-01-01 |
| held-out | 33817 | COSMOS 2251 DEB | DEB | 2025-02-18 | 1387 | 2023-01-01 |
| calibration | 56180 | DEWASAT-2 | PAY | 2025-03-14 | 2530 | 2023-04-19 |
| held-out | 51823 | CZ-4C R/B | R/B | 2025-04-29 | 1709 | 2023-01-01 |
| calibration | 26218 | CZ-4B DEB | DEB | 2025-05-14 | 1583 | 2023-01-01 |
| held-out | 41841 | XPNAV-1 | PAY | 2025-06-11 | 3514 | 2023-01-01 |
| calibration | 44452 | CZ-2C R/B | R/B | 2025-07-24 | 1660 | 2023-01-01 |
| held-out | 61464 | CZ-6A DEB | DEB | 2025-09-30 | 523 | 2024-10-08 |
| calibration | 58470 | ROBUSTA-1E (ENSO) | PAY | 2025-11-09 | 2827 | 2023-12-02 |
| held-out | 25281 | PEGASUS R/B | R/B | 2025-12-08 | 2116 | 2023-01-01 |
| calibration | 40570 | DMSP 5D-2 F13 DEB | DEB | 2026-01-21 | 848 | 2023-01-02 |
| held-out | 44234 | PSLV R/B | R/B | 2026-02-24 | 2125 | 2023-01-01 |
| calibration | 39439 | FIRST-MOVE | PAY | 2026-02-26 | 2121 | 2023-01-01 |
| held-out | 48181 | NOAA 17 DEB | DEB | 2026-07-14 | 1017 | 2023-01-01 |
| calibration | 58287 | PICO-01B009 | PAY | 2026-08-06 | 3786 | 2023-11-28 |
| held-out | 48427 | CZ-2C R/B | R/B | 2026-09-20 | 2621 | 2023-01-01 |

Element sets are counted once per epoch across CelesTrak and Space-Track. History was requested from 1 January 2023, so "First epoch" 2023-01-01 means the object was older than that.

## Result

| Set | Trials | Range contains reentry | Range too early | Range too late | Median error of the nominal time | Median range width / remaining time |
| --- | --- | --- | --- | --- | --- | --- |
| Calibration (in-sample) | 166 | 138 (83 %) | 14 | 14 | 20 % | 0.57 |
| **Held-out** | **173** | **157 (91 %)** | 4 | 12 | 15 % | 0.61 |

Held-out, by the band the nominal time fell in:

| Nominal remaining | Trials | Contains | Too early | Too late | Median nominal error | Median width / remaining |
| --- | --- | --- | --- | --- | --- | --- |
| up to 3 days | 27 | 24 (89 %) | 1 | 2 | 20 % | 0.53 |
| 3 to 10 days | 34 | 34 (100 %) | 0 | 0 | 11 % | 0.69 |
| 10 to 30 days | 46 | 42 (91 %) | 0 | 4 | 16 % | 0.43 |
| 30 to 90 days | 30 | 26 (87 %) | 2 | 2 | 10 % | 0.61 |
| 90 to 365 days | 32 | 29 (91 %) | 1 | 2 | 16 % | 0.85 |
| over 365 days | 4 | 2 (50 %) | 0 | 2 | 40 % | 1.26 |

Calibrated bands (`DECAY_BANDS` in `packages/astro/src/decay.ts`):

| Nominal remaining (days) | Calibration trials | Low factor | High factor |
| --- | --- | --- | --- |
| 0 to 3 | 27 | 1.058 | 1.672 |
| 3 to 10 | 38 | 0.785 | 1.532 |
| 10 to 30 | 34 | 0.964 | 1.471 |
| 30 to 90 | 31 | 0.847 | 1.512 |
| 90 to 365 | 34 | 0.789 | 1.689 |
| over 365 | 2 (reuses 90 to 365) | 0.789 | 1.689 |

Trials per lead time (all 24 cases): every case was fitted at 1 day; out-of-scope trials were RESURS-P 1 DEB at 2 and 3 days (too few element sets: it was catalogued 4 days before reentry), CZ-6A DEB at 60 and 90 days (eccentricity above 0.005 then), and cases whose history starts less than the lead time before reentry. No trial reported "no measurable decay".

## Reading it

- **The held-out range held 91 % of the time for a nominal 80 % range.** The calibration set is in-sample and comes out at 83 %, close to its 80 % target. The held-out set doing better than nominal is luck of a small sample, not a sign that the range is too wide.
- **The model falls early.** Most ratios of actual to nominal remaining time are above 1 (median about 1.1). The 1976 profile is one moderate-activity atmosphere. Its density falls with height more steeply or less steeply than the real thermosphere did during the 2024–2025 solar maximum, depending on the height. The band factors correct for the average bias; they do not remove it from the nominal time.
- **Over 365 days is not validated.** Only 2 calibration and 4 held-out trials had a nominal time that long, and 2 of the 4 were late. The app shows these ranges, and this page and Known limits say they are unvalidated.
- **Misses.** The worst held-out miss was COSMOS 2251 DEB (33817) one day out: the nominal 0.11 days from 199 km against 1 day actual (ratio 9). A 3-day fit window at the bottom of the descent caught the steepest part. NOAA 17 DEB (48181) and DMSP F13 DEB (40570) stopped receiving element sets 1 to 3 weeks before reentry. Counting from the last epoch, not from the as-of time, keeps those cases honest: an early version counted from the as-of time and was wrong for them.
- **The trials are not independent.** 16 lead times per object share the same object's drag behaviour. With 12 held-out objects, coverage between roughly 75 % and 95 % is consistent with an 80 % range. More cases would tighten that; adding them only needs a new list and `pnpm backfill:spacetrack`.

## Not tested here

- Eccentric orbits (refused above e = 0.005), objects above 1,000 km (outside the table) and objects that manoeuvre (the live estimator fits only after the last detected manoeuvre, but no case here manoeuvred).
- A different solar cycle phase. All 24 reentries fell in the 2024–2026 maximum and early decline; at solar minimum the bias and the band may differ.
