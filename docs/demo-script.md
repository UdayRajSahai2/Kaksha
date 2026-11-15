# Demo video script

About four minutes, recorded from a running instance (`pnpm stack`, or the public demo). Week 14 asks for a video; this is the plan for recording it. The audience is engineers at space companies, who judge correctness first: show the checks, not just the globe.

## Before recording

- Start the simulator at `--speed 60` about ten minutes earlier (`SIM_SPEED=60` for the stack), so the telemetry page has alarms to show.
- Light mode, browser at 1440 × 900, zoom 100 %. Close other tabs.

## Shots

| Time | Screen | Say (roughly) |
| --- | --- | --- |
| 0:00 | Globe, rotating slowly | "Kaksha is an orbital operations console built from public data. Every number on screen comes with a source, an epoch and a model, and the models are checked against independent references." |
| 0:20 | Click the ISS. Selection panel | "Here is the ISS from the latest CelesTrak element set. The element set is 9 hours old; from a year of its own history, an element set this old is typically half a kilometre off, so the sphere has that size." |
| 0:45 | Passes, your city | "When does it pass over me? Rise, peak and set are refined by root finding, and they match Skyfield to 0.2 seconds. The station never leaves the browser." |
| 1:15 | Orbit history, ISS | "Did it manoeuvre recently? The detector looks for steps in the mean semi-major axis beyond the drag drift. On eight ISS reboosts reported by NASA it found all eight, and on GPS it found four out of five announced manoeuvres." |
| 1:45 | Orbit history, a decaying rocket body | "When will this come down? A date range, never a single date. It was calibrated on twelve known reentries and tested on twelve others: the range held 91 % of the time." |
| 2:15 | Conjunctions, Hubble | "What came close? One satellite screened against the whole catalogue. For a test day it found all 22 events in the public conjunction messages, with the time of closest approach within half a second. No probability of collision: that needs a covariance, which public element sets don't have." |
| 2:50 | Telemetry | "This spacecraft is synthetic. Its CCSDS packets go through the same path real ones would: decoding with a dictionary, sequence checks, then limit, rate, z-score and combined rules. Here a stuck temperature sensor was caught because it didn't respond to sunrise." Acknowledge an alarm. |
| 3:25 | Known limits page | "What it ignores is written down, with sizes: polar motion, UT1, the penumbra, and so on." |
| 3:45 | GitHub README, the "How it is checked" table | "Everything here is reproducible from the repository with one command." |

## After

- Keep it under five minutes. Upload unlisted and link it from the README.
- If a number on screen differs from this script on the day (element age, counts), say what is on screen, not what is written here.
