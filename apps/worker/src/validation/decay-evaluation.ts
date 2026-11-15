/**
 * Decay estimator against known reentries (spec HIST-04, week 11). Pure: the CLI in
 * validate-decay.ts loads the histories and prints the result.
 *
 * Method, fixed before the first run:
 * - Reference: the SATCAT decay day, taken as noon UTC with +-12 h resolution.
 * - For each case, estimates "as of" LEAD_DAYS before the reference, using only element sets
 *   with epochs by then. Remaining times count from the latest of those epochs, as the
 *   estimator's range does; tracking often stops days before reentry.
 * - Calibration cases set each band's factors to the 10th and 90th percentiles of
 *   (actual remaining time / nominal remaining time): a nominal 80 % range.
 * - Held-out cases are scored only: a range "contains" the reentry if it overlaps the decay
 *   day.
 */
import {
  bandFor,
  type DecayBand,
  type DecaySample,
  estimateDecay,
  type NominalDecay,
  nominalDecay,
  quantile,
} from '@kaksha/astro';
import type { ReentryCase } from './reentry-cases.ts';

export const LEAD_DAYS: readonly number[] = [1, 2, 3, 5, 7, 10, 14, 21, 30, 45, 60, 90, 120, 180, 270, 365];
/** Band edges in nominal remaining days; the last band is open-ended. */
export const BAND_EDGES_DAYS: readonly number[] = [3, 10, 30, 90, 365, Number.POSITIVE_INFINITY];
export const LOW_QUANTILE = 0.1;
export const HIGH_QUANTILE = 0.9;

const MS_PER_DAY = 86_400_000;
const HALF_DAY_MS = MS_PER_DAY / 2;

export type CaseHistory = { readonly reentry: ReentryCase; readonly samples: readonly DecaySample[] };

export type Trial = {
  readonly noradId: number;
  readonly set: ReentryCase['set'];
  readonly leadDays: number;
  readonly asOfMs: number;
  readonly referenceMs: number;
  readonly nominal: NominalDecay;
};

/** Noon UTC of the SATCAT decay day. */
export function referenceMs(decayDate: string): number {
  return Date.parse(`${decayDate}T12:00:00Z`);
}

export function runTrials(cases: readonly CaseHistory[]): Trial[] {
  const trials: Trial[] = [];
  for (const { reentry, samples } of cases) {
    const ref = referenceMs(reentry.decayDate);
    const first = samples[0]?.epochMs ?? Number.POSITIVE_INFINITY;
    for (const leadDays of LEAD_DAYS) {
      const asOfMs = ref - leadDays * MS_PER_DAY;
      if (asOfMs <= first) continue;
      trials.push({
        noradId: reentry.noradId,
        set: reentry.set,
        leadDays,
        asOfMs,
        referenceMs: ref,
        nominal: nominalDecay(samples, asOfMs),
      });
    }
  }
  return trials;
}

type Fitted = Trial & { readonly nominal: Extract<NominalDecay, { status: 'fitted' }> };

export function fitted(trials: readonly Trial[]): Fitted[] {
  return trials.filter((t): t is Fitted => t.nominal.status === 'fitted');
}

/** Actual remaining time over nominal remaining time, both from the latest element set used. */
export function ratio(t: Fitted): number {
  return (t.referenceMs - t.nominal.elementEpochMs) / MS_PER_DAY / t.nominal.nominalRemainingDays;
}

export type CalibratedBand = DecayBand & { readonly trials: number };

/** Band factors from calibration trials; a band with fewer than minTrials borrows the next shorter band's. */
export function calibrateBands(trials: readonly Trial[], minTrials = 10): CalibratedBand[] {
  const calibration = fitted(trials).filter((t) => t.set === 'calibration');
  const bands: CalibratedBand[] = [];
  let lower = 0;
  for (const maxNominalDays of BAND_EDGES_DAYS) {
    const ratios = calibration
      .filter(
        (t) => t.nominal.nominalRemainingDays > lower && t.nominal.nominalRemainingDays <= maxNominalDays,
      )
      .map(ratio);
    const previous = bands.at(-1);
    if (previous === undefined && ratios.length < minTrials) {
      throw new Error(`The shortest band has ${ratios.length} calibration trials; need ${minTrials}`);
    }
    if (ratios.length >= minTrials || previous === undefined) {
      bands.push({
        maxNominalDays,
        lowFactor: quantile(ratios, LOW_QUANTILE),
        highFactor: quantile(ratios, HIGH_QUANTILE),
        trials: ratios.length,
      });
    } else {
      bands.push({ ...previous, maxNominalDays, trials: ratios.length });
    }
    lower = maxNominalDays;
  }
  return bands;
}

export type Score = {
  readonly trials: number;
  readonly contained: number;
  readonly early: number;
  readonly late: number;
  /** Median |nominal - actual| / actual. */
  readonly medianNominalError: number;
  /** Median range width / actual remaining time. */
  readonly medianRelativeWidth: number;
};

/** How often the range from the given bands overlaps the decay day. */
export function score(
  trials: readonly Trial[],
  cases: readonly CaseHistory[],
  bands: readonly DecayBand[],
): Score {
  const samplesOf = new Map(cases.map((c) => [c.reentry.noradId, c.samples]));
  let contained = 0;
  let early = 0;
  let late = 0;
  const errors: number[] = [];
  const widths: number[] = [];
  const scored = fitted(trials);
  for (const t of scored) {
    const estimate = estimateDecay(samplesOf.get(t.noradId) ?? [], t.asOfMs, bands);
    if (estimate.status !== 'estimated') continue;
    const remainingMs = t.referenceMs - estimate.elementEpochMs;
    // Reentry happened somewhere in [ref - 12 h, ref + 12 h).
    if (estimate.latestMs < t.referenceMs - HALF_DAY_MS) early++;
    else if (estimate.earliestMs >= t.referenceMs + HALF_DAY_MS) late++;
    else contained++;
    errors.push(Math.abs(estimate.nominalRemainingDays * MS_PER_DAY - remainingMs) / remainingMs);
    widths.push((estimate.latestMs - estimate.earliestMs) / remainingMs);
  }
  return {
    trials: scored.length,
    contained,
    early,
    late,
    medianNominalError: quantile(errors, 0.5),
    medianRelativeWidth: quantile(widths, 0.5),
  };
}

/** Trials per band, by the band their nominal time falls in. */
export function byBand(trials: readonly Trial[], bands: readonly DecayBand[]): Map<DecayBand, Trial[]> {
  const out = new Map<DecayBand, Trial[]>(bands.map((b) => [b, []]));
  for (const t of fitted(trials)) out.get(bandFor(t.nominal.nominalRemainingDays, bands))?.push(t);
  return out;
}
