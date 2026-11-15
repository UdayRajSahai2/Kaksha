# Manoeuvre detector against labelled manoeuvres

Spec HIST-03; week 10 "detector recall and false positives on labelled cases". Measured 15 November 2026 with `pnpm validate:manoeuvres` (detector manoeuvre-v1, derived elements derived-v1) on history from 15 November 2024 to 15 November 2026. The history comes from CelesTrak and the Space-Track backfill, so the script runs on a local instance only; this page publishes only the summary.

## Labels

All labels are in `apps/worker/src/validation/manoeuvre-labels.ts`, each with its source. They were collected before the detector was scored.

- **GPS, 49 manoeuvres.** Every NANU of type FCSTDV ("forecast delta-V") in the window, from CelesTrak's NANU mirror (`celestrak.org/GPS/NANU/<year>/`), read up to 11 November 2026. Times come from the paired FCSTSUMM (the actual outage) where one exists. Left out:
  - SVN51 (PRN 20 in 2025): PRN 20 was reassigned to SVN82 in 2026, and labels are matched to catalogue numbers by PRN.
  - Two FCSTSUMM messages with no FCSTDV.
  - All FCSTMX messages, which are clock maintenance, not manoeuvres.
- **ISS, 8 reboosts.** NASA space station blog posts from September 2025 to September 2026; most give the day, not the time. Left out:
  - The aborted 25 September 2025 burn.
  - A Progress 93 reboost whose post gives two conflicting dates.
  - NASA's blog reported no reboosts from December 2024 to August 2025. There must have been some, so the ISS is used for recall only.

## Method (fixed before the first run)

- A detected event lies between two element-set epochs (before, after). It matches a label on the same object if `after >= label start` and `before <= label end + 2 days`. The 2 days allow for the first element set after a burn still being a pre-burn fit.
- Day-only ISS labels span the UTC day plus 12 h, because a US-evening burn falls on the next UTC day. A label with a time spans 30 minutes from it.
- A label is scored only if the object has at least 8 element sets before it and 3 after: the detector needs a baseline and persistence.
- **False positives** are counted two ways:
  - GPS detections that match no label, up to 11 November 2026. NANUs announce every GPS manoeuvre, so these are wrong.
  - Every detection on a tracked rocket body or piece of debris (92 objects), none of which can manoeuvre.

## Result

| Labels | Listed | Scored | Detected | Detected with high confidence |
| --- | --- | --- | --- | --- |
| GPS (NANU FCSTDV) | 49 | 46 | **37 (80 %)** | 37 (80 %) |
| ISS (NASA blog) | 8 | 8 | **8 (100 %)** | 8 (100 %) |

| Objects | Count | Object-years | Detections | per object-year | High confidence | per object-year |
| --- | --- | --- | --- | --- | --- | --- |
| GPS, outside FCSTDV windows | 32 | 60.3 | 13 | **0.22** | 8 | 0.13 |
| Rocket bodies and debris | 92 | 182.9 | 19 | **0.10** | 6 | 0.03 |

## Reading it

- **ISS reboosts are found every time.** The detected steps in semi-major axis were 0.4 to 4.3 km (mean 2.0 km), far above the scatter of the ISS's frequent element sets.
- **GPS manoeuvres are found 4 times in 5.** Most of the misses are not missed steps, but steps placed too late. The 18th Space Defense Squadron often publishes the first post-manoeuvre GPS element set days later, and its GPS history has gaps of weeks: PRN 28 had 5 element sets between 3 February and 23 March 2025, and PRN 13 none for 24 days in September 2026. For PRN 10, 30, 08, 28 and 13, a detection whose first bracketing element set is 3 to 19 days after the labelled burn appears among the "false positives". **Post hoc**, not part of the fixed method: allowing 7 days of lag instead of 2 gives GPS recall 41 of 46 (89 %) and 9 unmatched detections (0.15 per object-year). The fixed 2-day result above is the one that counts.
- **On objects that cannot manoeuvre, about one detection per ten object-years.** More than half are one object, FREGAT DEB 49271 (11 of 19), whose decay is uneven. On 3–4 July 2026 four unrelated rocket bodies (5118, 28738, 52794 and, three days later, 20775) all show a step at the same time. That points to a common cause such as a geomagnetic storm raising drag, which Known limits already names; it was not checked against Kp for those dates.
- **Confidence carries information.** On rocket bodies and debris, only 6 of the 19 detections are high confidence, while every matched GPS and ISS label was matched by a high-confidence event.

## Not covered

- Small station-keeping burns on LEO payloads (for example Starlink) and low-thrust electric propulsion: no public labels were collected. A slow continuous burn has no step for this detector to find.
- Plane changes: no labelled plane change in this set; the 23 plane-change detections are unscored.
- The magnitude of the detected step against the real delta-V: NANUs and the blog rarely give one.
