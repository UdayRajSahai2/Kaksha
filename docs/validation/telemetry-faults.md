# Telemetry: injected faults against the alarms they should raise

Spec TLM-01 to TLM-06; week 13 "injected faults raise the expected alarms". Measured 15 November 2026 by `apps/telemetry-sim/src/scenario.test.ts`, which runs in `pnpm test`.

## Method (fixed before the first run)

The synthetic spacecraft KAKSHA-SIM-1 (`apps/telemetry-sim/src/model.ts`) flies an ISS-like orbit for 8 hours, with sunlight from Kaksha's eclipse model, at 1 Hz. Its noise is deterministic for a seed. Every frame goes through the ground path:

- CCSDS packet encoding and decoding;
- the sequence check;
- dictionary decoding;
- the rule engine (`packages/shared/src/telemetry`).

The faults, and the alarms each one should raise:

| Time | Fault (TLM-02) | Expected alarms |
| --- | --- | --- |
| 0–1 h | none | **none** (false-alarm check) |
| 1 h | 20 packets lost on the link | Sequence gap on APID 100, value 20 |
| 2 h | Battery temperature +30 °C for 120 s | Battery temperature: red limit, rate of change, z-score, within 5 s |
| 3–4.5 h | Panel temperature sensor stuck | Combined rule "panel temperature not following the Sun", while it is stuck |
| 4–5 h | Battery capacity fades from 10 to 1.2 Ah | State of charge and battery voltage red, after 4 h |
| 7 h | Time-tagged command to SAFE mode | Mode alarm at 7 h |

No alarm on any other channel or rule may be raised, except a rate-of-change alarm when the stuck panel sensor recovers and jumps to the real temperature.

## Result

All 8 checks pass. In detail:

- 28,780 packets delivered of 28,800, the 20 dropped ones missing.
- The first hour is silent.
- Every fault raises its alarms at the expected time.
- Nothing else fires.

A live run through the API (`pnpm sim --speed 60` posting to `pnpm api`, 15 November 2026) raised the same sequence gap and battery-temperature alarms, stored in TimescaleDB, cleared when the values returned to normal, and acknowledged from the web view.

## Not covered

- The models are first-order and made up for the demonstration; they are not validated against any real spacecraft.
- The rule thresholds were set for this simulator's noise. A z-score threshold of 8 on a 300-sample window would need tuning on real data.
- Rule state is held in the API process: after a restart, rolling windows refill before z-score or stuck-sensor rules can fire again.
