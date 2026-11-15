import { describe, expect, it } from 'vitest';
import { ussa76DensityKgM3 } from './atmosphere.ts';
import {
  type DecayBand,
  type DecaySample,
  estimateDecay,
  nominalDecay,
  REENTRY_ALT_KM,
  remainingDays,
} from './decay.ts';
import { WGS72_RADIUS_KM } from './elements.ts';
import { km } from './units.ts';

const MS_PER_DAY = 86_400_000;
const T0 = Date.UTC(2025, 0, 1);

describe('ussa76DensityKgM3', () => {
  it('returns the printed table values at the nodes (NASA-TM-X-74335, Table I)', () => {
    expect(ussa76DensityKgM3(km(200))).toBeCloseTo(2.541e-10, 22);
    expect(ussa76DensityKgM3(km(400))).toBeCloseTo(2.803e-12, 24);
    expect(ussa76DensityKgM3(km(1000))).toBeCloseTo(3.561e-15, 27);
  });

  it('interpolates exponentially between nodes', () => {
    // Geometric mean of the 400 and 420 km values at 410 km. The table itself prints
    // 2.350e-12 at 410 km: exponential interpolation is within 0.2 % of it.
    const mid = ussa76DensityKgM3(km(410));
    expect(mid).toBeCloseTo(Math.sqrt(2.803e-12 * 1.975e-12), 24);
    expect(Math.abs(mid / 2.35e-12 - 1)).toBeLessThan(0.002);
  });

  it('falls monotonically with altitude and refuses to extrapolate', () => {
    let previous = Number.POSITIVE_INFINITY;
    for (let h = 110; h <= 1000; h += 7) {
      const rho = ussa76DensityKgM3(km(h));
      expect(rho).toBeLessThan(previous);
      previous = rho;
    }
    expect(() => ussa76DensityKgM3(km(100))).toThrow(RangeError);
    expect(() => ussa76DensityKgM3(km(1001))).toThrow(RangeError);
  });
});

describe('remainingDays', () => {
  it('matches the closed form for one exponential segment (120 to 130 km)', () => {
    // Between nodes rho = rho_120 exp(-(h - 120) / H), H = 10 / ln(rho_120 / rho_130).
    // With the rate measured at 130 km: T = H (1 - exp(-10 / H)) / rate, times the
    // sqrt(a_ref / a) factor, which is within 0.08 % of 1 over 10 km.
    const scaleHeightKm = 10 / Math.log(2.222e-8 / 8.152e-9);
    const expected = (scaleHeightKm * (1 - Math.exp(-10 / scaleHeightKm))) / 2;
    expect(remainingDays(130, 130, 2) / expected - 1).toBeLessThan(0.001);
    expect(remainingDays(130, 130, 2) / expected - 1).toBeGreaterThan(0);
  });

  it('is inversely proportional to the fitted rate', () => {
    expect(remainingDays(400, 400, 0.05)).toBeCloseTo(2 * remainingDays(400, 400, 0.1), 9);
  });
});

/**
 * A synthetic object decaying exactly under the model: da/dt = -k rho(h) sqrt(a), integrated
 * with RK4 in 0.01-day steps, sampled every 12 h with deterministic noise of +-noiseKm.
 */
function syntheticDecay(startAltKm: number, k: number, noiseKm: number) {
  const rate = (aKm: number) => -k * ussa76DensityKgM3(km(aKm - WGS72_RADIUS_KM)) * Math.sqrt(aKm);
  const samples: DecaySample[] = [];
  let a = WGS72_RADIUS_KM + startAltKm;
  let t = 0;
  const dt = 0.01;
  let next = 0;
  let i = 0;
  while (a - WGS72_RADIUS_KM > REENTRY_ALT_KM + 1) {
    if (t >= next) {
      // A fixed pseudo-random sequence: the same test every run.
      const noise = noiseKm * Math.sin(i * 12.9898) * Math.cos(i * 78.233);
      samples.push({ epochMs: T0 + t * MS_PER_DAY, semiMajorAxisKm: a + noise, eccentricity: 0.001 });
      next += 0.5;
      i++;
    }
    const k1 = rate(a);
    const k2 = rate(a + (dt / 2) * k1);
    const k3 = rate(a + (dt / 2) * k2);
    const k4 = rate(a + dt * k3);
    a += (dt / 6) * (k1 + 2 * k2 + 2 * k3 + k4);
    t += dt;
  }
  return { samples, reentryDay: t };
}

describe('nominalDecay on a synthetic decay with a known answer', () => {
  // k sets the decay speed: about 300 days from 350 km.
  const { samples, reentryDay } = syntheticDecay(350, 2.5e7, 0.03);

  it.each([200, 100, 30, 10, 3])(
    'predicts the remaining time within 5 %% at %i days before reentry',
    (daysBefore) => {
      const asOfMs = T0 + (reentryDay - daysBefore) * MS_PER_DAY;
      const fit = nominalDecay(samples, asOfMs);
      if (fit.status !== 'fitted') throw new Error(`expected a fit, got ${fit.status}`);
      const remaining = reentryDay - (fit.elementEpochMs - T0) / MS_PER_DAY;
      // Tolerance chosen before running: the fit window spans a height range over which the
      // rate changes, and the noise is 3 % of a day's fall at 300 km.
      expect(Math.abs(fit.nominalRemainingDays / remaining - 1)).toBeLessThan(0.05);
    },
  );

  it('ignores samples after the as-of time', () => {
    const asOfMs = T0 + (reentryDay - 30) * MS_PER_DAY;
    const trimmed = samples.filter((s) => s.epochMs <= asOfMs);
    expect(nominalDecay(samples, asOfMs)).toEqual(nominalDecay(trimmed, asOfMs));
  });
});

describe('nominalDecay refusals', () => {
  const flat = (altKm: number, e: number): DecaySample[] =>
    Array.from({ length: 200 }, (_, i) => ({
      epochMs: T0 + i * MS_PER_DAY,
      semiMajorAxisKm: WGS72_RADIUS_KM + altKm + 0.05 * Math.sin(i * 1.7),
      eccentricity: e,
    }));
  const end = T0 + 199 * MS_PER_DAY;

  it('reports no measurable decay with a lower bound for a flat history', () => {
    const fit = nominalDecay(flat(800, 0.001), end);
    expect(fit.status).toBe('no-measurable-decay');
    if (fit.status === 'no-measurable-decay') expect(fit.nominalAtLeastDays).toBeGreaterThan(365);
  });

  it('refuses eccentric orbits, heights outside the table and short histories', () => {
    expect(nominalDecay(flat(400, 0.01), end)).toMatchObject({ reason: 'eccentric' });
    expect(nominalDecay(flat(1200, 0.001), end)).toMatchObject({ reason: 'above-model' });
    expect(nominalDecay(flat(400, 0.001).slice(0, 3), end)).toMatchObject({ reason: 'too-few-samples' });
  });
});

describe('estimateDecay', () => {
  const bands: DecayBand[] = [
    { maxNominalDays: 10, lowFactor: 0.8, highFactor: 1.2 },
    { maxNominalDays: Number.POSITIVE_INFINITY, lowFactor: 0.5, highFactor: 2 },
  ];
  const { samples, reentryDay } = syntheticDecay(350, 2.5e7, 0.03);

  it('turns the nominal time into a range using the band for its length', () => {
    const asOfMs = T0 + (reentryDay - 60) * MS_PER_DAY;
    const estimate = estimateDecay(samples, asOfMs, bands);
    if (estimate.status !== 'estimated') throw new Error(estimate.status);
    const nominalMs = estimate.nominalRemainingDays * MS_PER_DAY;
    // Counted from the latest element set used, which is at most 12 h before asOf here.
    expect(asOfMs - estimate.elementEpochMs).toBeLessThanOrEqual(MS_PER_DAY / 2);
    expect(estimate.earliestMs).toBeCloseTo(estimate.elementEpochMs + 0.5 * nominalMs, -1);
    expect(estimate.latestMs).toBeCloseTo(estimate.elementEpochMs + 2 * nominalMs, -1);
    expect(estimate.earliestMs).toBeLessThan(estimate.latestMs);
  });
});
