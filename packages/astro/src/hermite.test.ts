import { describe, expect, it } from 'vitest';
import { heliocentricState } from './celestial.ts';
import { hermite, interpolateSamples, interpolationError, type StateSample } from './hermite.ts';
import { type JulianDateTdb, utcMs, utcMsFromTdbJulianDate } from './time.ts';

const DAY = 86_400_000;
const T0 = Date.UTC(2026, 0, 1);

function sample(tMs: number): StateSample {
  const s = heliocentricState('Mars', utcMs(tMs));
  return {
    tMs,
    posKm: [s.posIcrfKm.x, s.posIcrfKm.y, s.posIcrfKm.z],
    velKmS: [s.velIcrfKmS.x, s.velIcrfKmS.y, s.velIcrfKmS.z],
  };
}

describe('hermite', () => {
  it('is exact for cubic motion', () => {
    const p = (t: number) => 2 + 3 * t - 0.5 * t ** 2 + 0.01 * t ** 3;
    const v = (t: number) => 3 - t + 0.03 * t ** 2;
    const at = (t: number): StateSample => ({ tMs: t * 1000, posKm: [p(t), 0, 0], velKmS: [v(t), 0, 0] });
    const r = hermite(at(0), at(10), 3700);
    expect(r.posKm[0]).toBeCloseTo(p(3.7), 10);
    expect(r.velKmS[0]).toBeCloseTo(v(3.7), 10);
  });

  it('reproduces a planet between daily samples to under 1 km (Mars, 1-day spacing)', () => {
    const daily = [0, 1, 2, 3].map((d) => sample(T0 + d * DAY));
    for (const hours of [6, 18, 30, 54]) {
      const t = T0 + hours * 3_600_000;
      const got = interpolateSamples(daily, t);
      const want = sample(t);
      if (got === null) throw new Error('outside');
      expect(Math.hypot(...[0, 1, 2].map((i) => (got.posKm[i] ?? 0) - (want.posKm[i] ?? 0)))).toBeLessThan(1);
    }
    expect(interpolateSamples(daily, T0 - 1)).toBeNull();
  });
});

describe('utcMsFromTdbJulianDate', () => {
  it('takes 69.184 s off TDB, and refuses dates before 2017', () => {
    // JD 2461041.5 TDB = 2026-01-01T00:00:00 TDB = 2025-12-31T23:58:50.816 UTC.
    expect(new Date(utcMsFromTdbJulianDate(2_461_041.5 as JulianDateTdb)).toISOString()).toBe(
      '2025-12-31T23:58:50.816Z',
    );
    expect(() => utcMsFromTdbJulianDate(2_451_545 as JulianDateTdb)).toThrow(RangeError);
  });
});

describe('interpolationError', () => {
  const day = 86_400_000;
  const sample = (tMs: number, posKm: [number, number, number], velKmS: [number, number, number]) => ({
    tMs,
    posKm,
    velKmS,
  });

  it('is zero for straight-line motion, where interpolation is exact', () => {
    const line = [0, 1, 2, 3].map((d) => sample(d * day, [d * 86_400 * 17, 0, 0], [17, 0, 0]));
    expect(interpolationError(line, 1.5 * day)).toEqual({ posKm: 0, speedKmS: 0 });
  });

  it('is large for an orbiter that circles many times between samples (MRO-like)', () => {
    // 3,700 km circle, 2-hour period, sampled daily: the samples alias the orbit.
    const rKm = 3_700;
    const wRadS = (2 * Math.PI) / 7_000;
    const circle = [0, 1, 2, 3].map((d) => {
      const tS = d * 86_400;
      return sample(
        d * day,
        [rKm * Math.cos(wRadS * tS), rKm * Math.sin(wRadS * tS), 0],
        [-rKm * wRadS * Math.sin(wRadS * tS), rKm * wRadS * Math.cos(wRadS * tS), 0],
      );
    });
    const e = interpolationError(circle, 1.5 * day);
    expect(e?.posKm).toBeGreaterThan(rKm);
    expect(interpolationError(circle, 4 * day)).toBeNull();
  });
});
