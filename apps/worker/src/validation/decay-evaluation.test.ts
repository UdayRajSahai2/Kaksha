import type { NominalDecay } from '@kaksha/astro';
import { describe, expect, it } from 'vitest';
import { calibrateBands, ratio, referenceMs, type Trial } from './decay-evaluation.ts';

const DAY_MS = 86_400_000;
const REF = referenceMs('2025-06-01');

/** A fitted trial whose actual / nominal ratio is `r`, with `remainingDays` actual remaining. */
function trial(remainingDays: number, r: number, set: Trial['set'] = 'calibration'): Trial {
  const elementEpochMs = REF - remainingDays * DAY_MS;
  const nominal: NominalDecay = {
    status: 'fitted',
    asOfMs: elementEpochMs + 3_600_000,
    elementEpochMs,
    meanAltKm: 300,
    decayRateKmPerDay: 1,
    fitWindowDays: 7,
    fitSamples: 14,
    nominalRemainingDays: remainingDays / r,
  };
  return { noradId: 1, set, leadDays: remainingDays, asOfMs: nominal.asOfMs, referenceMs: REF, nominal };
}

describe('decay evaluation', () => {
  it('takes the reference at noon UTC of the SATCAT day', () => {
    expect(new Date(referenceMs('2025-06-01')).toISOString()).toBe('2025-06-01T12:00:00.000Z');
  });

  it('measures remaining time from the element epoch, not the as-of time', () => {
    expect(ratio(trial(10, 1.25) as Parameters<typeof ratio>[0])).toBeCloseTo(1.25, 12);
  });

  it('sets band factors to the 10th and 90th percentiles of calibration trials only', () => {
    // Eleven ratios 0.5, 0.6, ..., 1.5 in the 3-10 day band: p10 = 0.6, p90 = 1.4.
    const trials = Array.from({ length: 11 }, (_, i) => trial(5, 0.5 + i / 10));
    trials.push(trial(5, 9, 'held-out'));
    const band = calibrateBands([...Array.from({ length: 10 }, () => trial(2, 1)), ...trials]).find(
      (b) => b.maxNominalDays === 10,
    );
    expect(band?.trials).toBe(11);
    expect(band?.lowFactor).toBeCloseTo(0.6, 12);
    expect(band?.highFactor).toBeCloseTo(1.4, 12);
  });

  it('refuses to calibrate when the shortest band has too few trials to borrow from', () => {
    expect(() => calibrateBands([trial(2, 1)])).toThrow(/shortest band/);
  });

  it('lets a band with too few trials reuse the next shorter band', () => {
    const shortest = Array.from({ length: 10 }, () => trial(2, 1));
    const trials = [
      ...shortest,
      ...Array.from({ length: 11 }, (_, i) => trial(5, 0.5 + i / 10)),
      trial(20, 1),
    ];
    const bands = calibrateBands(trials);
    const thin = bands.find((b) => b.maxNominalDays === 30);
    expect(thin).toMatchObject({
      trials: 1,
      lowFactor: bands[1]?.lowFactor,
      highFactor: bands[1]?.highFactor,
    });
  });
});
