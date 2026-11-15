# Conjunction screening against public CDMs

Spec CONJ-01 to CONJ-06; week 12 "screening finds known CDM events for a test day". Measured 15 November 2026 with `pnpm validate:conjunctions`. The CDMs and the full catalogue come from Space-Track (`pnpm spacetrack:snapshot`), so this runs on a local instance only; this page publishes only the summary.

## Method (fixed before the first run)

- **Reference.** Space-Track's public CDMs (class `cdm_public`) are produced by the 18th Space Defense Squadron from its own special-perturbations orbits, not from the public element sets Kaksha uses. 3,277 CDMs were downloaded at 09:25 UTC on 15 November 2026, with TCAs from 16 October to 18 November.
- **Catalogue.** The newest element set of each of 32,966 objects: Space-Track's latest GP catalogue plus CelesTrak.
- **Test day.** The first full UTC day after the download: **16 November 2026**. CDMs for the same pair within 60 s of TCA are one event, described by the most recently created CDM.
- **Screening.** For each event, `SAT_1` against the whole catalogue over TCA ±30 min, 10 km threshold, 60 s step, TCA refined to 1 ms (`packages/astro/src/conjunction.ts`).
- **Found.** `SAT_2` is listed with its TCA within 300 s of the CDM's.

## Result

| Test day | CDMs | Events | Found | Not found | Object not in the public catalogue |
| --- | --- | --- | --- | --- | --- |
| **16 Nov 2026** (fixed in advance) | 49 | 22 | **22** | 0 | 0 |
| 17 Nov 2026 (second check, chosen after the first) | 33 | 16 | 15 | 0 | 1 |

Agreement on the found events, 16 November:

| Comparison | Median | 90th percentile | Max |
| --- | --- | --- | --- |
| TCA difference | 0.03 s | 0.12 s | 0.43 s |
| Miss distance difference | 0.14 km | 2.1 km | 5.6 km |
| Kaksha miss / CDM `MIN_RNG` (read as metres) | 1.18 | 33 | 43 |
| Element age at TCA, older of the pair | 2.1 days | 2.7 days | 3.0 days |

On 17 November the TCA differences were at most 0.11 s and the miss differences at most 2.7 km. The one event not screened involves object 81167, an analyst object with no public element set.

## Reading it

- **Screening finds what the 18th SDS finds, at the right time.** All 22 events of the test day, and every screenable event of the next day, were found, with TCAs within half a second. TCA is set by the relative geometry, which both orbit sources agree on.
- **The miss distance is the weak number, as expected.** Element sets 2–3 days old put each object a few kilometres off along-track (`staleness.md`: 5 km median at 3 days below 500 km). The miss distance from element sets can therefore be 30 to 40 times the CDM's when the CDM's is tens of metres. This is why Kaksha shows miss distance as a screening result and never a probability of collision.
- **Units.** Space-Track's model definition gives `MIN_RNG` as a bare double. Read as metres, the median ratio to Kaksha's miss is 1.18; read as kilometres it would be about 0.001. So it is metres, and the API converts it to km.

## Not tested here

- Events below the CDM reporting criteria: public CDMs list only some close approaches, so this measures recall of CDM events, not of all approaches.
- Past days: only the latest element sets are kept for most objects, so a day before the download cannot be screened fairly.
- The co-located filter (docked vehicles): checked in unit tests and by eye on the ISS (10 docked or co-located objects dropped on 15 November).
