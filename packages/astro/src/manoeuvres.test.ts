/**
 * Detector behaviour on synthetic histories with known answers. Real-data recall and false
 * positives (spec HIST-03) are measured separately: docs/validation/manoeuvre-detector.md.
 * Noise comes from a seeded generator, so every run sees the same series.
 */
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { detectManoeuvres, type ElementSample } from './manoeuvres.ts';

const DAY_MS = 86_400_000;
const T0 = Date.parse('2026-01-01T00:00:00Z');

/** Mulberry32: a small seeded PRNG, so the noise is the same on every run. */
function rng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Gaussian noise by Box-Muller. */
function gauss(random: () => number): number {
  return Math.sqrt(-2 * Math.log(1 - random())) * Math.cos(2 * Math.PI * random());
}

type Series = {
  days: number;
  decayKmPerDay: number;
  noiseAKm: number;
  noiseIDeg: number;
  seed: number;
  perDay?: number;
};

/** An ISS-like history: about two element sets a day, slow decay, fit noise. */
function history(s: Series, steps: { day: number; aKm?: number; iDeg?: number }[] = []): ElementSample[] {
  const random = rng(s.seed);
  const out: ElementSample[] = [];
  const perDay = s.perDay ?? 2;
  for (let n = 0; n < s.days * perDay; n++) {
    const day = n / perDay + random() * 0.2;
    const aStep = steps.filter((x) => day >= x.day).reduce((sum, x) => sum + (x.aKm ?? 0), 0);
    const iStep = steps.filter((x) => day >= x.day).reduce((sum, x) => sum + (x.iDeg ?? 0), 0);
    out.push({
      epochMs: T0 + day * DAY_MS,
      semiMajorAxisKm: 6795 - s.decayKmPerDay * day + aStep + s.noiseAKm * gauss(random),
      inclinationDeg: 51.64 + iStep + s.noiseIDeg * gauss(random),
    });
  }
  return out;
}

const QUIET: Series = { days: 120, decayKmPerDay: 0.08, noiseAKm: 0.01, noiseIDeg: 0.0002, seed: 7 };

describe('detectManoeuvres', () => {
  it('finds a 1.5 km reboost and brackets it with the element sets either side', () => {
    const samples = history(QUIET, [{ day: 60, aKm: 1.5 }]);
    const events = detectManoeuvres(samples);
    expect(events).toHaveLength(1);
    const [e] = events;
    expect(e).toMatchObject({ kind: 'raise', confidence: 'high' });
    expect(e?.beforeEpochMs).toBeLessThan(T0 + 60 * DAY_MS);
    expect(e?.afterEpochMs).toBeGreaterThanOrEqual(T0 + 60 * DAY_MS);
    expect(e?.step).toBeCloseTo(1.5, 1);
  });

  it('finds a lowering manoeuvre', () => {
    const events = detectManoeuvres(history(QUIET, [{ day: 50, aKm: -0.8 }]));
    expect(events.map((e) => e.kind)).toEqual(['lower']);
  });

  it('finds a 0.05 deg plane change', () => {
    const events = detectManoeuvres(history(QUIET, [{ day: 70, iDeg: 0.05 }]));
    expect(events.map((e) => e.kind)).toEqual(['plane-change']);
  });

  it('finds two reboosts a month apart', () => {
    const events = detectManoeuvres(
      history(QUIET, [
        { day: 40, aKm: 1 },
        { day: 75, aKm: 1.2 },
      ]),
    );
    expect(events.map((e) => e.kind)).toEqual(['raise', 'raise']);
  });

  it('treats steady decay as drift, not manoeuvres (no false positives)', () => {
    expect(detectManoeuvres(history(QUIET))).toEqual([]);
  });

  it('ignores a single bad fit that jumps and comes back', () => {
    const samples = history(QUIET);
    const bad = samples[150];
    if (!bad) throw new Error('fixture too short');
    samples[150] = { ...bad, semiMajorAxisKm: bad.semiMajorAxisKm + 3 };
    expect(detectManoeuvres(samples)).toEqual([]);
  });

  it('marks a step at the end of the history low confidence (persistence unchecked)', () => {
    const samples = history(QUIET, [{ day: 119.3, aKm: 1.5 }]);
    expect(detectManoeuvres(samples).at(-1)).toMatchObject({ kind: 'raise', confidence: 'low' });
  });

  it('needs some history before judging', () => {
    expect(detectManoeuvres(history({ ...QUIET, days: 3 }, [{ day: 2, aKm: 5 }]))).toEqual([]);
  });

  it('produces no detections on pure noise for many seeds and noise levels (property)', () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 1, max: 1_000_000 }),
        fc.double({ min: 0.005, max: 0.2, noNaN: true }),
        (seed, noise) => {
          const events = detectManoeuvres(history({ ...QUIET, days: 60, noiseAKm: noise, seed }));
          // A 6-sigma robust threshold plus persistence: none expected in 120 Gaussian samples.
          return events.length === 0;
        },
      ),
      { numRuns: 60, seed: 42 },
    );
  });
});
