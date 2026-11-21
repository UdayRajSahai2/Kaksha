# Launch-to-object matching against LL2's designators

Spec MAP-04; week 20 "matching tested on past launches with stated precision". Measured 21 November 2026 with `pnpm validate:launch-matching` (matcher `launch-match-1`). Inputs:

- **Launches:** every orbital launch Launch Library 2 lists with NET from 1 January to 22 October 2026, UTC: 246 launches, in 3 requests under Kaksha's LL2 budget.
- **Objects:** CelesTrak SATCAT, downloaded 16 November 2026.

The window ends a month before the run, so CelesTrak has had time to catalogue the objects.

## Method (fixed before the first run)

- The matcher pairs an LL2 launch with a SATCAT launch group, meaning every object whose international designator starts with the same `YYYY-NNN`. It uses only the launch site (LL2 location, through Kaksha's crosswalk to SATCAT site codes) and the UTC launch date. The rules and the confidence each states are in `apps/worker/src/jobs/match-launches.ts`:
  - **high:** one launch and one group on the same site and UTC day;
  - **medium:** several launches and groups on the same site and UTC day, paired in launch order;
  - **low:** the only unclaimed group a day either side, at the same site; or, for a launch whose site has no SATCAT code, the only unclaimed group that day.
- **Reference:** LL2's own `launch_designator`. The matcher never reads it, so the check is independent of the rule. Launches without one are counted but not scored.
- **Precision:** of the matches whose launch has a reference, the share that agree. The 95 % interval is a Wilson score interval.
- **Recall:** of the launches whose LL2 designator is a SATCAT group, the share matched to it.

## Result

| Confidence | Matches | Scored | Agree | Precision | 95 % interval |
| --- | ---: | ---: | ---: | ---: | --- |
| high | 229 | 229 | 229 | 100.0 % | 98.4 % to 100.0 % |
| medium | 4 | 4 | 4 | 100.0 % | 51.0 % to 100.0 % |
| low | 3 | 3 | 3 | 100.0 % | 43.9 % to 100.0 % |
| all | 236 | 236 | 236 | 100.0 % | 98.4 % to 100.0 % |

Recall: 236 of 238 (99.2 %, 95 % interval 97.0 % to 99.8 %). Outcomes for the 246 launches: 236 matched, 2 ambiguous, 8 not found.

**What this supports:** for high confidence, precision of at least about 98 %. Medium and low have only 4 and 3 cases. They agreed every time, but the data cannot tell them apart from a coin toss at 95 %. Treat them as "probably right, check".

**First run, before one fix.** The first run scored 234 of 234 matches correct, with recall 98.3 %. Two Smart Dragon 3 launches were missed (2026-027 and 2026-078). LL2 files every sea launch staged from Haiyang under location 185, but SATCAT splits them by sea, and LL2 pad 251, "South China Sea (launch location 3)", is SATCAT's `SCSLA`, not `YSLA`. A pad-level exception (`PAD_SITE_OVERRIDES` in `packages/shared/src/launches.ts`) fixed both. The fix was found on this same set, so the second run's recall is not an independent measure of it; the precision figures are unaffected, since no match was wrong in either run.

### Medium and low matches

| NET (UTC) | Launch | Site | Kaksha | LL2 |
| --- | --- | --- | --- | --- |
| 2026-04-07 02:50 | Falcon 9, Starlink Group 17-35 | AFWTR | 2026-073, medium, launch order | 2026-073 |
| 2026-04-07 11:33 | Minotaur IV, STP-S29A | AFWTR | 2026-074, medium, launch order | 2026-074 |
| 2026-05-29 12:57 | Falcon 9, Starlink Group 10-53 | AFETR | 2026-117, medium, launch order | 2026-117 |
| 2026-05-29 23:53 | Atlas V 551, Amazon Leo (LA-07) | AFETR | 2026-118, medium, launch order | 2026-118 |
| 2026-07-03 08:36 | Pegasus XL, Swift Boost Mission | none (air launch) | 2026-152, low, date only | 2026-152 |
| 2026-10-16 00:01 | Falcon 9, USSF-481 | AFWTR | 2026-235, low, a day apart | 2026-235 |
| 2026-10-20 11:04 | Falcon 9, Bandwagon 5 | AFETR | 2026-237, low, a day apart | 2026-237 |

SATCAT dates USSF-481 and Bandwagon 5 a day away from LL2's NET, so a few SATCAT launch dates are off by one from the UTC launch time. The one-day rule exists for this.

### Missed

| NET (UTC) | Launch | Why |
| --- | --- | --- |
| 2026-10-01 15:10 | Falcon 9, Crew-13 (2026-226) | SATCAT dates it 2 October, the same day as NROL-97. That leaves one launch and two groups at AFETR on 2 October, so both are ambiguous. Transporter 18 (2026-227), launched between them from Vandenberg, is dated 1 October in both sources, which supports SATCAT's date for Crew-13 being the outlier. |
| 2026-10-02 03:54 | Falcon Heavy, NROL-97 (2026-228) | As above |

Kaksha names no group rather than guess. Neither launch was matched wrongly.

### Not found, with no LL2 designator either

Six failed launches and two launches that LL2 calls successful but that neither source gives a designator: Project Starfall Demonstration Mission (Falcon 9, 23 June) and Pallas-1 Demo Flight (1 September). "Not found" is the right answer for all eight.

## Limits of this check

- LL2's designators may themselves be copied from the catalogue, so this measures agreement with the public record, not with an independent truth.
- The window holds 2026 launches only. Older years (different sites, more same-day launches) are not tested; the live matcher only sees the latest 100 flown launches anyway.
- A launch less than a few days old is usually "not found" because CelesTrak has not catalogued it yet. That is expected and is said on screen.
