/**
 * Known reentries for checking the decay estimator (spec HIST-04, week 11 "decay ranges
 * compared with known reentries").
 *
 * Source: CelesTrak SATCAT, celestrak.org/pub/satcat.csv, downloaded 15 November 2026. Decay
 * dates are whole UTC days (the SATCAT gives no time of day).
 *
 * Selection, fixed before any estimate was run: decayed between 2024-06-01 and 2026-10-31, at
 * least 300 days in orbit, last catalogued apogee at most 1,000 km and apogee minus perigee at
 * most 60 km (near-circular), and no known propulsion or drag manoeuvring (Starlink, OneWeb,
 * Flock, ICEYE, crewed and cargo vehicles and unidentified "OBJECT" entries excluded). Then
 * eight rocket bodies, eight debris and eight payloads, evenly spread over the decay dates, and
 * alternated by decay date into a calibration set (used to set the range width) and a held-out
 * set (used only to report how often the range contains the real date).
 *
 * The history for these objects comes from the Space-Track backfill (local only); only the
 * summary statistics are published.
 */
export type ReentryCase = {
  readonly noradId: number;
  readonly name: string;
  readonly objectType: 'R/B' | 'DEB' | 'PAY';
  /** UTC calendar day of reentry, YYYY-MM-DD. */
  readonly decayDate: string;
  readonly set: 'calibration' | 'held-out';
};

export const REENTRY_CASES: readonly ReentryCase[] = [
  { noradId: 60218, name: 'RESURS-P 1 DEB', objectType: 'DEB', decayDate: '2024-07-12', set: 'calibration' },
  { noradId: 47957, name: 'BEESAT-6', objectType: 'PAY', decayDate: '2024-07-14', set: 'held-out' },
  { noradId: 12155, name: 'SL-3 R/B', objectType: 'R/B', decayDate: '2024-08-23', set: 'calibration' },
  { noradId: 51059, name: 'KEPLER-17 (KARINA)', objectType: 'PAY', decayDate: '2024-09-15', set: 'held-out' },
  { noradId: 50578, name: 'COSMOS 1408 DEB', objectType: 'DEB', decayDate: '2024-10-04', set: 'calibration' },
  { noradId: 44820, name: 'CZ-4C R/B', objectType: 'R/B', decayDate: '2024-11-10', set: 'held-out' },
  { noradId: 41234, name: 'NOAA 16 DEB', objectType: 'DEB', decayDate: '2024-11-29', set: 'calibration' },
  { noradId: 60954, name: 'SAKURA', objectType: 'PAY', decayDate: '2024-11-29', set: 'held-out' },
  { noradId: 46811, name: 'CZ-2C R/B', objectType: 'R/B', decayDate: '2025-01-14', set: 'calibration' },
  { noradId: 33817, name: 'COSMOS 2251 DEB', objectType: 'DEB', decayDate: '2025-02-18', set: 'held-out' },
  { noradId: 56180, name: 'DEWASAT-2', objectType: 'PAY', decayDate: '2025-03-14', set: 'calibration' },
  { noradId: 51823, name: 'CZ-4C R/B', objectType: 'R/B', decayDate: '2025-04-29', set: 'held-out' },
  { noradId: 26218, name: 'CZ-4B DEB', objectType: 'DEB', decayDate: '2025-05-14', set: 'calibration' },
  { noradId: 41841, name: 'XPNAV-1', objectType: 'PAY', decayDate: '2025-06-11', set: 'held-out' },
  { noradId: 44452, name: 'CZ-2C R/B', objectType: 'R/B', decayDate: '2025-07-24', set: 'calibration' },
  { noradId: 61464, name: 'CZ-6A DEB', objectType: 'DEB', decayDate: '2025-09-30', set: 'held-out' },
  {
    noradId: 58470,
    name: 'ROBUSTA-1E (ENSO)',
    objectType: 'PAY',
    decayDate: '2025-11-09',
    set: 'calibration',
  },
  { noradId: 25281, name: 'PEGASUS R/B', objectType: 'R/B', decayDate: '2025-12-08', set: 'held-out' },
  {
    noradId: 40570,
    name: 'DMSP 5D-2 F13 DEB',
    objectType: 'DEB',
    decayDate: '2026-01-21',
    set: 'calibration',
  },
  { noradId: 44234, name: 'PSLV R/B', objectType: 'R/B', decayDate: '2026-02-24', set: 'held-out' },
  { noradId: 39439, name: 'FIRST-MOVE', objectType: 'PAY', decayDate: '2026-02-26', set: 'calibration' },
  { noradId: 48181, name: 'NOAA 17 DEB', objectType: 'DEB', decayDate: '2026-07-14', set: 'held-out' },
  { noradId: 58287, name: 'PICO-01B009', objectType: 'PAY', decayDate: '2026-08-06', set: 'calibration' },
  { noradId: 48427, name: 'CZ-2C R/B', objectType: 'R/B', decayDate: '2026-09-20', set: 'held-out' },
];

/** Space-Track history requested for the cases: before the earliest case's last year. */
export const REENTRY_HISTORY_SINCE = '2023-01-01';
