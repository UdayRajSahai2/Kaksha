/**
 * Staleness (spec HIST-05): how far an SGP4 prediction from an element set drifts from the
 * next fits as the set ages.
 *
 * The table is measured, not assumed: `pnpm validate:staleness` propagated the tracked
 * objects' element sets forward and compared each with the later element set closest to the
 * same age (docs/validation/staleness.md). Position differences are against the newer fit,
 * which has its own error of order a kilometre in LEO, so they understate the error at small
 * ages. Pairs across a detected manoeuvre are left out: a manoeuvre after epoch is a separate
 * risk, stated on screen.
 */
import { type DerivedElements, derivedElements } from './elements.ts';
import type { Sgp4Satellite } from './sgp4.ts';
import type { UtcMs } from './time.ts';

export const STALENESS_MODEL_VERSION = 'staleness-v1';

/** Age bins measured, in days. Younger than the first bin uses the first bin's values. */
export const STALENESS_AGE_BINS_DAYS: readonly number[] = [0.5, 1, 2, 3, 5, 7, 10, 14, 21, 30];

/**
 * Regimes with different error growth. Drag dominates the growth below about 500 km; above,
 * it is slower. MEO is the GPS constellation. Other orbits (GEO, HEO, LEO without history
 * here) are not measured: no tracked object samples them.
 */
export type StalenessRegime = 'leo-below-500km' | 'leo-above-500km' | 'meo' | 'unmeasured';

const LEO_MAX_ALT_KM = 2000;
const DRAG_REGIME_PERIGEE_KM = 500;
/** GPS orbits at about 20,200 km; this band covers the semi-synchronous MEO measured. */
const MEO_MIN_PERIGEE_KM = 18_000;
const MEO_MAX_APOGEE_KM = 23_000;

export function stalenessRegime(e: DerivedElements): StalenessRegime {
  if (e.apogeeAltKm < LEO_MAX_ALT_KM) {
    return e.perigeeAltKm < DRAG_REGIME_PERIGEE_KM ? 'leo-below-500km' : 'leo-above-500km';
  }
  if (e.perigeeAltKm >= MEO_MIN_PERIGEE_KM && e.apogeeAltKm <= MEO_MAX_APOGEE_KM) return 'meo';
  return 'unmeasured';
}

export type StalenessPoint = {
  readonly ageDays: number;
  /** Median position difference, km. */
  readonly p50Km: number;
  /** 95th percentile position difference, km. */
  readonly p95Km: number;
  readonly pairs: number;
};

/**
 * Measured 15 November 2026 by `pnpm validate:staleness` on 204 tracked objects, one anchor
 * element set every 2 days over the year to 15 November 2026 (CelesTrak and Space-Track
 * history). docs/validation/staleness.md has the method and the full output.
 */
export const STALENESS_TABLE: Readonly<
  Record<Exclude<StalenessRegime, 'unmeasured'>, readonly StalenessPoint[]>
> = {
  'leo-below-500km': [
    { ageDays: 0.5, p50Km: 0.26, p95Km: 1.81, pairs: 2141 },
    { ageDays: 1, p50Km: 0.62, p95Km: 8.31, pairs: 5442 },
    { ageDays: 2, p50Km: 2.07, p95Km: 27.13, pairs: 6443 },
    { ageDays: 3, p50Km: 4.89, p95Km: 58.5, pairs: 6819 },
    { ageDays: 5, p50Km: 15.31, p95Km: 163.11, pairs: 6848 },
    { ageDays: 7, p50Km: 31.95, p95Km: 330.05, pairs: 6747 },
    { ageDays: 10, p50Km: 68.94, p95Km: 677.01, pairs: 6558 },
    { ageDays: 14, p50Km: 150.28, p95Km: 1389.73, pairs: 6309 },
    { ageDays: 21, p50Km: 372.58, p95Km: 3120.87, pairs: 5887 },
    { ageDays: 30, p50Km: 731.92, p95Km: 5997.98, pairs: 5460 },
  ],
  'leo-above-500km': [
    { ageDays: 0.5, p50Km: 0.08, p95Km: 0.5, pairs: 6454 },
    { ageDays: 1, p50Km: 0.15, p95Km: 0.93, pairs: 14230 },
    { ageDays: 2, p50Km: 0.3, p95Km: 2.27, pairs: 16727 },
    { ageDays: 3, p50Km: 0.46, p95Km: 4.32, pairs: 17668 },
    { ageDays: 5, p50Km: 0.77, p95Km: 10.93, pairs: 17848 },
    { ageDays: 7, p50Km: 1.46, p95Km: 22.04, pairs: 17816 },
    { ageDays: 10, p50Km: 3.66, p95Km: 47.08, pairs: 17661 },
    { ageDays: 14, p50Km: 8.55, p95Km: 97.91, pairs: 17434 },
    { ageDays: 21, p50Km: 21.57, p95Km: 224.04, pairs: 17083 },
    { ageDays: 30, p50Km: 44.53, p95Km: 433.95, pairs: 16638 },
  ],
  meo: [
    { ageDays: 0.5, p50Km: 0.11, p95Km: 0.74, pairs: 983 },
    { ageDays: 1, p50Km: 0.17, p95Km: 0.71, pairs: 2282 },
    { ageDays: 2, p50Km: 0.33, p95Km: 1.03, pairs: 2560 },
    { ageDays: 3, p50Km: 0.52, p95Km: 1.52, pairs: 2628 },
    { ageDays: 5, p50Km: 1.05, p95Km: 2.94, pairs: 3334 },
    { ageDays: 7, p50Km: 1.91, p95Km: 4.78, pairs: 3523 },
    { ageDays: 10, p50Km: 3.8, p95Km: 8.57, pairs: 3536 },
    { ageDays: 14, p50Km: 7.45, p95Km: 15.01, pairs: 3524 },
    { ageDays: 21, p50Km: 17.18, p95Km: 30.74, pairs: 3411 },
    { ageDays: 30, p50Km: 36.02, p95Km: 57.95, pairs: 3250 },
  ],
};

export type PositionUncertainty = { readonly p50Km: number; readonly p95Km: number };

/** Largest age with a measurement; older element sets get no number. */
export const STALENESS_MAX_AGE_DAYS = 30;

/**
 * Typical (median) and 95th percentile position error at an element age, by regime. Ages are
 * taken as |viewing time - epoch|: propagating backwards drifts too. Between bins the values
 * are interpolated linearly in log(age) and log(km), since the growth is close to a power
 * law; each column is made non-decreasing with age first (the MEO 95th percentile measured
 * 0.74 km at 12 h and 0.71 km at 1 day, which is sampling noise). Returns null for
 * unmeasured regimes and ages beyond STALENESS_MAX_AGE_DAYS.
 */
export function positionUncertainty(regime: StalenessRegime, ageDays: number): PositionUncertainty | null {
  if (regime === 'unmeasured') return null;
  const age = Math.abs(ageDays);
  if (!(age <= STALENESS_MAX_AGE_DAYS)) return null;
  const table = monotone(STALENESS_TABLE[regime]);
  const first = table[0];
  if (first === undefined) return null;
  if (age <= first.ageDays) return { p50Km: first.p50Km, p95Km: first.p95Km };
  for (let i = 1; i < table.length; i++) {
    const lo = table[i - 1] as StalenessPoint;
    const hi = table[i] as StalenessPoint;
    if (age > hi.ageDays) continue;
    if (age === hi.ageDays) return { p50Km: hi.p50Km, p95Km: hi.p95Km };
    const f = Math.log(age / lo.ageDays) / Math.log(hi.ageDays / lo.ageDays);
    const logLerp = (a: number, b: number) => Math.exp(Math.log(a) + f * (Math.log(b) - Math.log(a)));
    return { p50Km: logLerp(lo.p50Km, hi.p50Km), p95Km: logLerp(lo.p95Km, hi.p95Km) };
  }
  return null;
}

function monotone(points: readonly StalenessPoint[]): StalenessPoint[] {
  let p50 = 0;
  let p95 = 0;
  return points.map((p) => {
    p50 = Math.max(p50, p.p50Km);
    p95 = Math.max(p95, p.p95Km);
    return { ...p, p50Km: p50, p95Km: p95 };
  });
}

export type Staleness = {
  readonly regime: StalenessRegime;
  /** Viewing time minus epoch; negative when viewing before the epoch. */
  readonly ageDays: number;
  readonly uncertainty: PositionUncertainty | null;
};

/** Element age at a viewing time and the measured position uncertainty for it. */
export function satelliteStaleness(satellite: Sgp4Satellite, t: UtcMs): Staleness {
  const regime = stalenessRegime(derivedElements(satellite));
  const ageDays = (t - satellite.epochUtcMs) / 86_400_000;
  return { regime, ageDays, uncertainty: positionUncertainty(regime, ageDays) };
}
