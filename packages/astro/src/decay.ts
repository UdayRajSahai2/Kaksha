/**
 * Orbital decay estimator v1 (spec HIST-04): when a near-circular low orbit will reenter, as a
 * range of dates, never a single date.
 *
 * Model. For a near-circular orbit, drag lowers the semi-major axis at
 *   da/dt = -B * rho(h) * sqrt(mu * a)
 * (King-Hele, "Satellite Orbits in an Atmosphere", 1987, ch. 2; Vallado, "Fundamentals of
 * Astrodynamics and Applications", 4th ed., sec. 9.6), with B = Cd * A / m. Neither B nor the
 * real density is known, so both are absorbed into one fitted factor:
 * 1. Fit. The observed rate da/dt is a Theil-Sen slope (median of pairwise slopes, robust to
 *    single bad element sets) of the mean semi-major axis over the shortest recent window in
 *    which the fall is at least FIT_SIGNIFICANCE times the scatter of the fit.
 * 2. Shape. Density against altitude follows the 1976 standard atmosphere (atmosphere.ts).
 * 3. Integrate. With the fitted rate at the window's mid height h_m, the time to fall from the
 *    current height h_0 to REENTRY_ALT_KM is
 *      T = integral from REENTRY_ALT_KM to h_0 of
 *          [rho(h_m) / rho(h)] * sqrt(a_m / a) dh / |da/dt|_m
 *    (mu and B cancel), by composite Simpson's rule in steps of at most 0.5 km.
 * 4. Range. The future density depends on solar and geomagnetic activity, which is not
 *    forecast here. The nominal time is scaled by an empirical band of factors measured on
 *    known reentries (DECAY_BANDS; docs/validation/decay-reentries.md).
 *
 * Ignored, and stated in docs/known-limits.md: solar-cycle and storm forecasts, the
 * difference between mean and perigee height (orbits with e > MAX_ECCENTRICITY are refused),
 * lift, attitude changes, Earth's oblateness in the density height, and the last minutes
 * from REENTRY_ALT_KM to the ground. Manoeuvres invalidate the fit: callers pass history
 * after the object's last detected manoeuvre.
 */
import { USSA76_MAX_ALT_KM, ussa76DensityKgM3 } from './atmosphere.ts';
import { WGS72_RADIUS_KM } from './elements.ts';
import { MAD_TO_SIGMA, median } from './stats.ts';
import { type Km, km } from './units.ts';

export const DECAY_MODEL_VERSION = 'decay-v1';

/**
 * Height (mean, above the WGS-72 equatorial radius) treated as reentry. Below it an object
 * falls to the ground within hours (1976 density at 120 km is 2.2e-8 kg/m^3, ten times that at
 * 150 km). The SATCAT decay dates used for validation are whole days, so this is well inside
 * the reference's own resolution.
 */
export const REENTRY_ALT_KM: Km = km(120);
/** Above this eccentricity the perigee is more than about 35 km below the mean height. */
export const MAX_ECCENTRICITY = 0.005;
/** Fit windows tried, shortest first, in days. */
export const FIT_WINDOWS_DAYS: readonly number[] = [3, 7, 14, 30, 60, 120, 240];
/** The fall across the window must be this many robust standard deviations of the scatter. */
export const FIT_SIGNIFICANCE = 10;
/** Fewer samples than this in a window and it is not tried. */
export const MIN_FIT_SAMPLES = 6;

const MS_PER_DAY = 86_400_000;
const SIMPSON_MAX_STEP_KM = 0.5;

export type DecaySample = {
  readonly epochMs: number;
  /** Mean semi-major axis (SGP4 Brouwer, WGS-72), as in derived_elements. */
  readonly semiMajorAxisKm: number;
  readonly eccentricity: number;
};

export type DecayFit = {
  readonly asOfMs: number;
  /** Epoch of the latest element set used: the remaining time counts from here, not asOfMs. */
  readonly elementEpochMs: number;
  /** Height of the latest sample above the WGS-72 equatorial radius. */
  readonly meanAltKm: number;
  /** Fitted fall rate, km per day, positive when falling. */
  readonly decayRateKmPerDay: number;
  readonly fitWindowDays: number;
  readonly fitSamples: number;
  /** Nominal remaining time to REENTRY_ALT_KM at constant fitted drag, days. */
  readonly nominalRemainingDays: number;
};

export type NominalDecay =
  | ({ readonly status: 'fitted' } & DecayFit)
  | {
      readonly status: 'no-measurable-decay';
      readonly asOfMs: number;
      readonly elementEpochMs: number;
      readonly meanAltKm: number;
      /** Nominal remaining time is at least this, from the largest fall the data could hide. */
      readonly nominalAtLeastDays: number;
    }
  | {
      readonly status: 'out-of-scope';
      readonly asOfMs: number;
      readonly reason: 'too-few-samples' | 'eccentric' | 'above-model' | 'below-model';
    };

/**
 * Nominal fit, before the range is applied. Uses only samples with epochs at or before
 * asOfMs; the latest of them sets the current height and the start of the remaining time.
 */
export function nominalDecay(samples: readonly DecaySample[], asOfMs: number): NominalDecay {
  const usable = samples.filter((s) => s.epochMs <= asOfMs).sort((a, b) => a.epochMs - b.epochMs);
  const latest = usable.at(-1);
  if (latest === undefined || usable.length < MIN_FIT_SAMPLES) {
    return { status: 'out-of-scope', asOfMs, reason: 'too-few-samples' };
  }
  if (latest.eccentricity > MAX_ECCENTRICITY) return { status: 'out-of-scope', asOfMs, reason: 'eccentric' };
  const altKm = latest.semiMajorAxisKm - WGS72_RADIUS_KM;
  if (altKm > USSA76_MAX_ALT_KM) return { status: 'out-of-scope', asOfMs, reason: 'above-model' };
  if (altKm <= REENTRY_ALT_KM) return { status: 'out-of-scope', asOfMs, reason: 'below-model' };

  let largestHiddenRate = Number.NaN;
  let largestHiddenMidAltKm = altKm;
  for (const windowDays of FIT_WINDOWS_DAYS) {
    const inWindow = usable.filter((s) => s.epochMs >= latest.epochMs - windowDays * MS_PER_DAY);
    if (inWindow.length < MIN_FIT_SAMPLES) continue;
    const fit = theilSen(inWindow);
    const spanDays = (latest.epochMs - (inWindow[0]?.epochMs ?? latest.epochMs)) / MS_PER_DAY;
    const fallKm = -fit.slopeKmPerDay * spanDays;
    const midAltKm = fit.atMidKm - WGS72_RADIUS_KM;
    if (fit.slopeKmPerDay < 0 && fallKm >= FIT_SIGNIFICANCE * fit.sigmaKm) {
      return {
        status: 'fitted',
        asOfMs,
        elementEpochMs: latest.epochMs,
        meanAltKm: altKm,
        decayRateKmPerDay: -fit.slopeKmPerDay,
        fitWindowDays: windowDays,
        fitSamples: inWindow.length,
        nominalRemainingDays: remainingDays(altKm, midAltKm, -fit.slopeKmPerDay),
      };
    }
    // The largest fall this window could hide, for a lower bound if no window resolves it.
    if (spanDays > 0) {
      largestHiddenRate = (FIT_SIGNIFICANCE * Math.max(fit.sigmaKm, 1e-6)) / spanDays;
      largestHiddenMidAltKm = Math.min(Math.max(midAltKm, REENTRY_ALT_KM + 1), USSA76_MAX_ALT_KM);
    }
  }
  return {
    status: 'no-measurable-decay',
    asOfMs,
    elementEpochMs: latest.epochMs,
    meanAltKm: altKm,
    nominalAtLeastDays: Number.isFinite(largestHiddenRate)
      ? remainingDays(altKm, largestHiddenMidAltKm, largestHiddenRate)
      : 0,
  };
}

/**
 * Days to fall from altKm to REENTRY_ALT_KM, given a fall rate observed at refAltKm, with
 * density shaped like the 1976 standard atmosphere.
 */
export function remainingDays(altKm: number, refAltKm: number, rateKmPerDay: number): number {
  const refRho = ussa76DensityKgM3(km(refAltKm));
  const refA = WGS72_RADIUS_KM + refAltKm;
  const integrand = (h: number) =>
    (refRho / ussa76DensityKgM3(km(h))) * Math.sqrt(refA / (WGS72_RADIUS_KM + h));
  const spanKm = altKm - REENTRY_ALT_KM;
  const n = 2 * Math.max(1, Math.ceil(spanKm / (2 * SIMPSON_MAX_STEP_KM)));
  const step = spanKm / n;
  let sum = integrand(REENTRY_ALT_KM) + integrand(altKm);
  for (let i = 1; i < n; i++) sum += (i % 2 === 1 ? 4 : 2) * integrand(REENTRY_ALT_KM + i * step);
  return (sum * step) / 3 / rateKmPerDay;
}

type LineFit = { readonly slopeKmPerDay: number; readonly atMidKm: number; readonly sigmaKm: number };

/** Theil-Sen line through (days, a): slope, value at the middle time, robust scatter. */
function theilSen(samples: readonly DecaySample[]): LineFit {
  const t0 = samples[0]?.epochMs ?? 0;
  const days = samples.map((s) => (s.epochMs - t0) / MS_PER_DAY);
  const a = samples.map((s) => s.semiMajorAxisKm);
  const slopes: number[] = [];
  for (let i = 0; i < days.length; i++) {
    for (let j = i + 1; j < days.length; j++) {
      const dt = (days[j] ?? 0) - (days[i] ?? 0);
      // Pairs closer than about 15 minutes are the same fit published twice.
      if (dt > 0.01) slopes.push(((a[j] ?? 0) - (a[i] ?? 0)) / dt);
    }
  }
  const slope = median(slopes);
  const intercept = median(a.map((v, i) => v - slope * (days[i] ?? 0)));
  const residuals = a.map((v, i) => v - (intercept + slope * (days[i] ?? 0)));
  const sigmaKm = MAD_TO_SIGMA * median(residuals.map(Math.abs));
  const midDays = ((days[0] ?? 0) + (days.at(-1) ?? 0)) / 2;
  return { slopeKmPerDay: slope, atMidKm: intercept + slope * midDays, sigmaKm };
}

/** Factors on the nominal remaining time, by nominal remaining time (upper bound, days). */
export type DecayBand = {
  readonly maxNominalDays: number;
  readonly lowFactor: number;
  readonly highFactor: number;
};

export type DecayEstimate =
  | ({
      readonly status: 'estimated';
      readonly earliestMs: number;
      readonly latestMs: number;
    } & DecayFit)
  | {
      readonly status: 'not-before';
      readonly asOfMs: number;
      readonly elementEpochMs: number;
      readonly meanAltKm: number;
      /** Reentry is not expected before this; no upper bound is given. */
      readonly earliestMs: number;
    }
  | Extract<NominalDecay, { status: 'out-of-scope' }>;

/**
 * Calibrated 15 November 2026 on the 12 calibration reentries (`pnpm validate:decay`): the
 * 10th and 90th percentiles of actual / nominal remaining time, a nominal 80 % range. On the
 * 12 held-out reentries the range contained the decay day in 157 of 173 trials (91 %);
 * docs/validation/decay-reentries.md. The factors sit above 1 because the 1976 profile makes
 * the model fall slightly early. Over 365 days had only 2 calibration trials, so it reuses
 * the 90-365 day factors. Change them only with a new DECAY_MODEL_VERSION.
 */
export const DECAY_BANDS: readonly DecayBand[] = [
  { maxNominalDays: 3, lowFactor: 1.058, highFactor: 1.672 },
  { maxNominalDays: 10, lowFactor: 0.785, highFactor: 1.532 },
  { maxNominalDays: 30, lowFactor: 0.964, highFactor: 1.471 },
  { maxNominalDays: 90, lowFactor: 0.847, highFactor: 1.512 },
  { maxNominalDays: 365, lowFactor: 0.789, highFactor: 1.689 },
  { maxNominalDays: Number.POSITIVE_INFINITY, lowFactor: 0.789, highFactor: 1.689 },
];

/** The band for a nominal remaining time; the last band covers everything longer. */
export function bandFor(nominalDays: number, bands: readonly DecayBand[]): DecayBand {
  const band = bands.find((b) => nominalDays <= b.maxNominalDays) ?? bands.at(-1);
  if (band === undefined) throw new Error('No decay bands');
  return band;
}

export function estimateDecay(
  samples: readonly DecaySample[],
  asOfMs: number,
  bands: readonly DecayBand[],
): DecayEstimate {
  const nominal = nominalDecay(samples, asOfMs);
  if (nominal.status === 'out-of-scope') return nominal;
  if (nominal.status === 'no-measurable-decay') {
    const { lowFactor } = bandFor(nominal.nominalAtLeastDays, bands);
    return {
      status: 'not-before',
      asOfMs,
      elementEpochMs: nominal.elementEpochMs,
      meanAltKm: nominal.meanAltKm,
      earliestMs: nominal.elementEpochMs + nominal.nominalAtLeastDays * lowFactor * MS_PER_DAY,
    };
  }
  const { status: _fitted, ...fit } = nominal;
  const { lowFactor, highFactor } = bandFor(fit.nominalRemainingDays, bands);
  return {
    status: 'estimated',
    ...fit,
    earliestMs: fit.elementEpochMs + fit.nominalRemainingDays * lowFactor * MS_PER_DAY,
    latestMs: fit.elementEpochMs + fit.nominalRemainingDays * highFactor * MS_PER_DAY,
  };
}
