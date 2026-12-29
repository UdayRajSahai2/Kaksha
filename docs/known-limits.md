# Known limits

What Kaksha's models ignore, how large the resulting errors are, and how element age affects them. This file is mirrored by the **Known limits** page in the app (spec LIM-01). Update it whenever a change adds an approximation.

**Kaksha is not for operational use.** Results are screening-grade.

---

## Orbit propagation

- Positions come from SGP4/SDP4 applied to public GP element sets (OMM/TLE). Element sets are fitted to SGP4 theory and are only meaningful when propagated with SGP4.
- Typical accuracy is roughly a kilometre at epoch for low Earth orbit, degrading by a few kilometres per day depending on the object, drag and manoeuvres.
- A manoeuvre after the element set's epoch is not reflected until a new element set is published.
- SGP4 runs as published (satellite.js 7.1.0, WGS-72 constants, improved mode). Its optional "community decay check" is off, so an object that decayed long ago can still return positions until SGP4 itself reports an error.
- SGP4's velocity is not exactly the time derivative of its position: they differ by about 2e-5 km/s (2 cm/s) in LEO. This is a property of the theory, not of Kaksha's code.
- OMM epochs are truncated to whole milliseconds when loaded (a satellite.js limitation): under 1 ms of epoch error, under 8 m along-track in LEO. TLE epochs carry 1e-8 day (under 1 ms) to begin with.

## Ingested data

- Element sets come from CelesTrak's GP data (OMM JSON), fetched every 2 hours for the groups `stations`, `visual`, `gps-ops` and `active`. Objects outside these groups (most debris and rocket bodies) are not ingested from CelesTrak, so a public instance does not show or screen them; a local instance adds Space-Track's full catalogue (`pnpm spacetrack:snapshot`).
- History is kept for about 200 objects (204 on 12 November 2026): every member of `stations`, `visual` and `gps-ops`. Every other object keeps only its latest element set, so its history starts when it joins one of those groups.
- An element set is rejected if its epoch is more than one orbital period after the download. Most epochs are in the past, but CelesTrak publishes some deep-space objects with epochs ahead (CXO 20 h and XMM-Newton 8 h on 12 November 2026, both under one period). A bad epoch within one period of the download is not caught.
- Raw responses are kept for 14 days under `data/raw/`, so analyses can be replayed over that window without asking the source again.
- On a local instance, history before ingestion began comes from Space-Track (`pnpm backfill:spacetrack`, two years by default). Each object's history is downloaded once, as Space-Track asks; anything Space-Track corrects later is not picked up. A public instance has no Space-Track data and its history starts when its worker started.
- CelesTrak and Space-Track publish the same element sets but print the epoch to different precision (up to 0.86 ms apart on 15 November 2026). Readers treat element sets of one object within the same UTC second as one, and prefer the CelesTrak copy.
- Space weather: planetary Kp and the observed 10.7 cm solar flux from NOAA SWPC, every 3 hours. SWPC time tags carry no zone and are read as UTC, as SWPC's text products state. Only observed values are stored; forecasts are not.

## Globe and map

- Positions are propagated at 10 Hz and interpolated for drawing (direction and radius separately). Against SGP4 at the same instant, a LEO object is off by at most 0.5 m at 1× playback, 4 m at 60×, 350 m at 600× and 14 km at 3600× (`apps/web/src/workers/interpolate.test.ts`). The selection panel's numbers are propagated directly, not interpolated.
- Positions are stored as 32-bit floats for drawing: about 0.5 m resolution in LEO and 4 m at GEO.
- Orbit classes: LEO is apogee below 2,000 km and GEO is 35,786 ± 200 km at up to 15° inclination (the IADC protected regions); HEO is eccentricity 0.25 or more, a threshold Kaksha chose; MEO is everything else. Heights here are mean, not osculating.
- The orbit line shows one period of the orbit as it lies in space at the view time; the map's ground track shows the path over the rotating Earth.
- Performance targets are not yet shown to be met: see [validation/performance.md](validation/performance.md).

- The Earth's surface and city lights are NASA composites (Blue Marble, and Black Marble 2016), not live images: no clouds, no weather, no seasons. The night image's faint blue land is removed and its lights are brightened for the screen.
- The day and night sides follow the Sun's computed direction, blended over 6° either side of the horizon. The drawn brightness is illustrative.
- The images are laid on the ellipsoid by parametric latitude, up to 0.1° (11 km) from geodetic at mid latitudes. Satellite positions are not affected.
- The Moon is drawn at its true size and distance. Points for satellites and the station are far larger than the objects.
- "Above the horizon" counts use elevation above 0° with no terrain and no refraction.

## Your sky

- Directions are geometric: no refraction, which lifts objects near the horizon by about 0.5°, no annual aberration (up to 20.5 arcseconds), and UT1 taken as UTC (up to 13.5 arcseconds). Against Skyfield the Sun, Moon and planets are within 0.007° and stars within 0.006°: see [validation/sky-crosscheck.md](validation/sky-crosscheck.md).
- Stars: the Yale Bright Star Catalogue to magnitude 5.5 (2,887 stars), with proper motion applied to mid-2026 and then fixed. The error grows by a few arcseconds a year for the fastest of them.
- Star sizes, star colours and the colour of the sky are illustrative. Moonlight, city light and weather are not modelled, so a real sky usually shows fewer stars.
- The Sun and Moon are drawn larger than life. Constellation lines are a drawing aid, not a catalogue.
- "Dark" means the Sun is 6° or more below the horizon, the same rule as visible passes. The faintest stars need 12° to 18°.
- Every satellite above the horizon can be drawn, whatever its brightness; most cannot be seen by eye.

## Passes

- Passes are computed in the browser (the same `packages/astro` code the API would run), so a visitor's station never reaches the server. A 7-day prediction for the ISS takes about 40 ms.

## Frames and time

- SGP4 output is in TEME. TEME → Earth-fixed rotates by GMST (IAU-1982 model) only.
- Polar motion is ignored, so the Earth-fixed frame is the pseudo-Earth-fixed frame (PEF), not ITRF. They differ by a few tenths of an arcsecond, up to about 15 m at the surface.
- Ignored: UT1-UTC (UTC is used for Earth rotation), length-of-day variation, and solar and lunar perturbations beyond what SGP4/SDP4 includes.
- Geodetic coordinates use the WGS-84 ellipsoid; SGP4 internally uses WGS-72 gravity constants, as the theory requires.
- CZML exports give Earth-fixed positions in Cesium's FIXED frame, which is ITRF; Kaksha's Earth-fixed frame ignores polar motion, so they differ by up to about 15 m at the surface. Samples are every 60 s, with Lagrange interpolation in Cesium.
- Leap seconds: instants are stored as UTC milliseconds since 1970, like Unix time, so every day is treated as 86 400 s and a leap second is not represented. Intervals that span a leap second are off by that second. No leap second has been inserted since 31 December 2016.
- UT1 is approximated by UTC for Earth rotation. The IERS keeps |UT1 - UTC| below 0.9 s: about 0.4 km at the equator on the ground, and proportionally more for distant objects (9.2 km measured for an object 107 000 km out, against Skyfield).
- Time resolution: Julian dates are float64, which resolves about 40 microseconds near the present. GMST is computed from milliseconds instead, so Earth rotation does not carry that rounding.

## Measured errors

| Comparison | Cases | Points | Max position error | RMS position error | Details |
| --- | --- | --- | --- | --- | --- |
| SGP4 verification vectors (Vallado et al., AIAA 2006-6753) | 33 | 666 | 0.12 mm | 0.011 mm | [`validation/sgp4-verification.md`](validation/sgp4-verification.md) |
| Skyfield 1.55 and python-sgp4 2.27: TEME and Earth-fixed transform, same models | 32 | 95 | 0.0015 mm | 0.00024 mm | [`validation/skyfield-crosscheck.md`](validation/skyfield-crosscheck.md) |
| Skyfield full IAU 2000/2006 chain with real UT1 | 32 | 95 | 9.2 km | 1.6 km | Almost all Earth rotation over UT1 - UTC; 4.3 mm remains after removing it |

The verification vectors measure the implementation against the reference code, not SGP4 against reality. With real element sets the model error (about a kilometre at epoch, growing with age) is about ten million times larger.

Frame transforms are checked against independent values: GMST against Vallado's example 3-5 (to 1e-7 deg) and satellite.js (to 5e-9 rad); geodetic conversion against satellite.js (to 1e-9 deg and 1 mm) and by round trip from the surface to beyond GEO (to 10 micrometres).

## Passes, eclipses and Doppler

- Elevation is geometric: atmospheric refraction (about 0.5 deg at the horizon) is not applied, so real rise is slightly earlier and set slightly later.
- Passes: 30 s coarse step, events refined to 1 ms; passes too short to show at a sample are caught by searching each local elevation maximum. Checked against Skyfield's `find_events`: rise and set within 0.17 s, peak elevation within 0.013 deg ([`validation/passes-crosscheck.md`](validation/passes-crosscheck.md)).
- Sun position: the Astronomical Almanac low-precision series (0.01 deg, 1950 to 2050), returned as TEME; nutation (up to 17 arcseconds) and TT - UTC (69 s) are inside that.
- Eclipses: cylindrical shadow of the equatorial radius; no penumbra and no Earth flattening, so entry and exit are sharp where reality spreads them over 10 to 20 s in LEO. Checked against the closed-form shadow duration to 30 s.
- Visible to the eye means sunlit while the Sun is 6 deg or more below the station's horizon; brightness and weather are not considered. When a pass is not visible, the reason given (bright sky or shadow) is the one at its highest point.
- Doppler is first order (-f0 * range rate / c); the relativistic term (about 1e-10 of f0) is ignored.

## Beyond Earth

- The Sun, Moon and planets come from astronomy-engine 2.1.19 in the browser (VSOP87 planets, a truncated lunar series): within one arcminute of JPL DE421 from 2020 to 2030, distances within 2e-5 for the planets and 1.1e-4 (42 km) for the Moon ([`validation/bodies-crosscheck.md`](validation/bodies-crosscheck.md)).
- ICRF is taken as the J2000 mean equator and equinox: the 23 mas frame bias is ignored. ICRF to TEME uses IAU 2006 precession and IAU 2000B nutation, then the equation of the equinoxes. Against Skyfield's TEME it is within 0.10 arcsec, a rotation in right ascension growing from 0.05 to 0.09 arcsec over 2020 to 2030 that comes from how each defines TEME.
- The eclipse Sun (low-precision series) and the solar-system Sun agree within 0.01 deg in TEME.
- The solar-system view draws markers, not bodies to scale; the logarithmic scale compresses distance from the centre and keeps directions. The Moon is drawn at its true distance from the Earth, so it sits on the Earth's marker except when close in.

- Deep-space spacecraft come from JPL Horizons as daily heliocentric states (ICRF axes, geometric), fetched weekly for a year either side of the fetch, and interpolated with cubic Hermite. That is under 4 km between daily samples for spacecraft cruising on smooth arcs (Voyagers, New Horizons, JWST). Near a close pass it is much worse, as measured against Horizons' hourly states ([validation](validation/horizons-spacecraft.md)): up to 605,000 km and 14.7 km/s for Juno at Jupiter, 233,000 km and 9 km/s for Parker Solar Probe, and 35,000 to 45,000 km for MRO (which orbits Mars every 2 hours) and flybys. The table estimates this error at the view time and shows each spacecraft value only to the decimals it allows, marked ≈; the estimate was never smaller than the real error in the 9 cases checked, but it is not a proven bound. Paths on the map are drawn through the daily states and can cut corners at those times.
- Horizons publishes predictions for some spacecraft only to a fixed date (on 21 Nov 2026: BepiColombo to 11 Apr 2027, Hayabusa2 to 29 Jan 2027, MRO to 18 Jan 2027); their dashed paths end there.
- Horizons time tags are TDB; they are converted with UTC = TDB - 69.184 s (37 leap seconds plus 32.184 s), ignoring TDB - TT (under 1.7 ms). A new leap second would need that constant changed.
- Spacecraft states after the fetch time are labelled predicted and drawn dashed. Horizons may itself still be predicting some of the time before the fetch (trajectories are refitted weekly or monthly), so "past" means "as Horizons gave it then", not always reconstructed.

## Space industry

- Counts are entries in CelesTrak's SATCAT as published, downloaded at most once in 12 hours (CelesTrak updates it once or twice a day). Kaksha does not correct or re-classify them; the download time is on every count.
- "Active" is CelesTrak's definition: status +, P, B, S or X. It does not require power or communications. Most debris and rocket bodies carry no status, shown as "None given".
- "Owner" is the SATCAT source code, a country or an organisation, not the operator. Four codes in the 16 November 2026 file (JOR, KWT, SVK, UGA) are not on CelesTrak's source-code page yet; they are shown as the bare code.
- Map positions are the globe's (SGP4 on CelesTrak element sets, screening-grade). An object with an element set but no SATCAT entry yet (newly catalogued) is drawn only when no filter is set.
- The density cells are square on an Equal Earth projection, which is equal-area, so each cell covers the same surface area (about 2 degrees of longitude at the equator on a 1,000 px map). Cells cut by the map's edge are partly empty. Darkness is linear in count, scaled to the fullest cell on screen.

- Launches are The Space Devs Launch Library 2 as published: the nearest 100 orbital launches by NET (suborbital flights left out), downloaded every 10 minutes. A status change reaches an open page up to about 10 minutes and 10 seconds after LL2 publishes it; the time shown is when Kaksha saw it, not when it happened. A change that LL2 makes and reverts between two downloads is never seen.
- A countdown appears only for NETs given to the second, minute or hour (hour: rounded, marked ~). Coarser NETs are LL2 placeholders (on 21 Nov 2026, month and year NETs sat on the period's last day, one Q1 NET on 31 January), so only the day, month or period is shown. On 21 Nov 2026, 17 of the 100 listed launches had a countdown.
- Launch sites are LL2 locations on Earth with coordinates (51 on 21 Nov 2026); air launches and "Sea Launch" have none and are not drawn. The pairing of LL2 sites with CelesTrak SATCAT site codes (35 sites; Cape Canaveral and Kennedy both map to AFETR) is Kaksha's, made by hand from names and places; 16 LL2 sites have no SATCAT code yet.
- Countdowns run on the viewer's device clock; a wrong clock gives a wrong countdown.
- Launch-to-object matching (MAP-04) pairs an LL2 launch with a SATCAT launch group (objects sharing `YYYY-NNN`) by launch site and UTC date only; LL2 and SATCAT share no key. Confidence is a stated rule, not a probability. On 246 launches of 2026 ([validation](validation/launch-matching.md)), 236 of 236 scored matches agreed with LL2's own designator (high confidence: 95 % interval 98.4 % to 100 %); medium and low had only 4 and 3 cases. Where counts on one site and day do not add up, Kaksha says "ambiguous" rather than guess (2 of 246, both from one SATCAT date that is a day late).
- Only the flown launches Kaksha holds are matched: the latest 100 orbital launches, downloaded daily (about three months), plus launches that passed through the upcoming list. An older object's panel names no launch. A launch from the last few days is usually "not found" until CelesTrak catalogues its objects.
- LL2 files the Haiyang sea launches of both seas under one location; Kaksha splits them by pad (pad 251, South China Sea, is SATCAT's SCSLA). Other LL2 locations whose launches SATCAT splits by pad would be mismatched until added.
- Vehicle panels count outcomes only among the launches Kaksha holds, and say from which date; they are not a vehicle's full record. Site panels' catalogue counts are per SATCAT site code, shared by every LL2 location with that code (Cape Canaveral and Kennedy share AFETR).

## Telemetry (synthetic)

- KAKSHA-SIM-1 is made up: first-order power, thermal and attitude models with plausible numbers, not a real spacecraft. Every view and API response says it is synthetic.
- Its sunlight comes from Kaksha's eclipse model (cylindrical shadow), so the power and thermal curves inherit that model's sharp shadow edges.
- Packets are a simplified CCSDS Space Packet: telemetry only, no segmentation, no error control field. Time is CUC with Kaksha's own epoch (1970-01-01 UTC), with leap seconds not counted.
- The 14-bit sequence count wraps at 16,384, so a gap that long cannot be told from none. A restart of the simulator resets its counter, which the ground reports as a gap.
- Rule thresholds are tuned to the simulator's noise. Rule state lives in the API process, so after a restart the rolling windows refill (5 minutes) before z-score and stuck-sensor rules can fire.
- Raw samples are kept for 14 days; longer views use 1-minute means. Anyone can acknowledge an alarm on the demo.
- All faults in the test scenario raise their expected alarms, and nothing else fires ([`validation/telemetry-faults.md`](validation/telemetry-faults.md)).

## Analyses

- Conjunctions from element sets alone report miss distance only. Kaksha computes no probability of collision; a local instance shows the public CDM's own Pc, credited to the 18th Space Defense Squadron.
- Screening (screen-v1): one primary against the newest element set of every object, on a 60 s grid, with closest approach refined to 1 ms by golden-section search. Between grid points the relative motion is taken as a straight line, with a margin twice the bend that the gravity difference between the two objects can cause over one step. On a test day it found all 22 public CDM events, with TCA within 0.43 s; miss distances differed by a median of 0.14 km and at most 5.6 km ([`validation/conjunctions-cdm.md`](validation/conjunctions-cdm.md)).
  - A public instance screens only CelesTrak's groups (mostly payloads), so it misses debris and rocket bodies. A local instance adds Space-Track's full catalogue.
  - Objects that stay within the threshold for the whole window (docked vehicles) are dropped as co-located.
  - Spec CONJ-01 names a grid hash or k-d tree. With one primary, a per-step distance check does the same work as hashing the candidates on each step, so no spatial index is built; all-against-all screening would need one.
  - The RTN frame is built from the primary's TEME state, treated as inertial over the encounter.
- Decay estimates (decay-v1) are ranges, never single dates. Drag is fitted to the object's recent fall in mean semi-major axis and integrated down to 120 km with the density profile of the U.S. Standard Atmosphere 1976; the range is the nominal time scaled by factors calibrated on 12 known reentries. On 12 other reentries the range held the real decay day in 157 of 173 trials (91 %, for a nominal 80 % range); the nominal time was off by a median 15 % ([`validation/decay-reentries.md`](validation/decay-reentries.md)).
  - Solar activity and geomagnetic storms are not forecast. The calibration cases all fell in the 2024–2026 solar maximum and early decline; at solar minimum the range may be biased.
  - Ranges with more than a year to go are not validated (4 held-out trials).
  - Only near-circular orbits (e ≤ 0.005) between 120 and 1,000 km are estimated; the mean height stands in for the perigee, and lift, attitude changes and Earth's oblateness in the density height are ignored.
  - The fit uses only element sets after the last detected manoeuvre and assumes no further manoeuvres. The ISS and other manoeuvring objects get a range that holds only if they stop manoeuvring.
  - The range counts from the latest element set. If tracking stops before reentry (it did for 1 to 3 weeks for some debris in the validation), the range can pass with no new data; the app then says the object has probably reentered.
  - Decay is estimated only for the tracked objects, which keep history.
- Derived mean elements (semi-major axis, perigee and apogee heights, period) come from SGP4's Brouwer mean motion with WGS-72 constants, the values SGP4 itself propagates with. Kepler's law on the published Kozai mean motion gives a semi-major axis about a kilometre different in LEO; Space-Track's published SEMIMAJOR_AXIS uses the Kozai value and a different mu (398600.4418), so the two disagree by that much. Heights are above a 6,378.135 km sphere, not the ellipsoid.
- Staleness: the position uncertainty shown for an element age is measured, not modelled: SGP4 predictions against later element sets of the tracked objects over a year, by regime (LEO below and above 500 km perigee, GPS-like MEO). A LEO object below 500 km is typically 0.6 km off after 1 day and 5 km after 3 days, with a 95th percentile of 8 and 59 km ([`validation/staleness.md`](validation/staleness.md)). It is measured against the next fit, not the truth, so it understates the error at small ages. It is one radius, not split into along-track, cross-track and radial, so the sphere on the globe overstates the cross-track spread. No number is given past 30 days, or for GEO and HEO, which no tracked object samples.
- Manoeuvre detection (detector manoeuvre-v1) is statistical: a step in semi-major axis or inclination beyond the drift, at 6 robust standard deviations of the fit noise, that persists for two more element sets. Steps smaller than the fit noise are missed, a manoeuvre is placed only between two element-set epochs (often a day apart), and drag changes during solar storms can look like steps. Measured on labelled cases ([`validation/manoeuvre-detector.md`](validation/manoeuvre-detector.md)): all 8 labelled ISS reboosts and 37 of 46 GPS manoeuvres (80 %) found; 0.22 false detections per object-year on GPS and 0.10 on rocket bodies and debris. Most GPS misses are steps placed days late, because GPS element sets are sometimes published days after a manoeuvre, with gaps of weeks. Several unrelated rocket bodies showing a step on the same day points to a geomagnetic storm, not a manoeuvre. On synthetic histories it finds 0.8 km steps and 0.05° plane changes and makes no detections on 60 noise-only series.
