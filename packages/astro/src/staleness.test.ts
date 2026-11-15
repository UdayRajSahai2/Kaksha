import { describe, expect, it } from 'vitest';
import type { DerivedElements } from './elements.ts';
import { satelliteFromTle } from './sgp4.ts';
import { positionUncertainty, STALENESS_TABLE, satelliteStaleness, stalenessRegime } from './staleness.ts';
import { utcMs } from './time.ts';
import { deg, km, minutes } from './units.ts';

const orbit = (perigeeAltKm: number, apogeeAltKm: number): DerivedElements => ({
  semiMajorAxisKm: km(6378.135 + (perigeeAltKm + apogeeAltKm) / 2),
  perigeeAltKm: km(perigeeAltKm),
  apogeeAltKm: km(apogeeAltKm),
  periodMin: minutes(90),
  eccentricity: 0.001,
  inclinationDeg: deg(51.6),
  raanDeg: deg(0),
  argPerigeeDeg: deg(0),
});

describe('stalenessRegime', () => {
  it('splits LEO at 500 km perigee and recognises GPS-like MEO', () => {
    expect(stalenessRegime(orbit(415, 420))).toBe('leo-below-500km');
    expect(stalenessRegime(orbit(780, 800))).toBe('leo-above-500km');
    expect(stalenessRegime(orbit(20_100, 20_300))).toBe('meo');
    expect(stalenessRegime(orbit(35_780, 35_790))).toBe('unmeasured');
    expect(stalenessRegime(orbit(250, 35_000))).toBe('unmeasured');
  });
});

describe('positionUncertainty', () => {
  it('returns the measured values at the bins', () => {
    expect(positionUncertainty('leo-below-500km', 3)).toEqual({ p50Km: 4.89, p95Km: 58.5 });
    expect(positionUncertainty('leo-above-500km', 30)).toEqual({ p50Km: 44.53, p95Km: 433.95 });
  });

  it('interpolates log-log between bins and holds the first bin for younger sets', () => {
    // Geometric means at the geometric mean age of 2 and 3 days.
    const u = positionUncertainty('leo-below-500km', Math.sqrt(6));
    expect(u?.p50Km).toBeCloseTo(Math.sqrt(2.07 * 4.89), 9);
    expect(positionUncertainty('meo', 0.1)).toEqual({ p50Km: 0.11, p95Km: 0.74 });
  });

  it('never decreases with age', () => {
    for (const regime of Object.keys(STALENESS_TABLE) as (keyof typeof STALENESS_TABLE)[]) {
      let previous = { p50Km: 0, p95Km: 0 };
      for (let age = 0; age <= 30; age += 0.25) {
        const u = positionUncertainty(regime, age);
        if (u === null) throw new Error(`no value at ${age}`);
        expect(u.p50Km).toBeGreaterThanOrEqual(previous.p50Km);
        expect(u.p95Km).toBeGreaterThanOrEqual(previous.p95Km);
        previous = u;
      }
    }
  });

  it('treats negative ages like positive ones, and gives no number beyond 30 days or unmeasured', () => {
    expect(positionUncertainty('meo', -2)).toEqual(positionUncertainty('meo', 2));
    expect(positionUncertainty('meo', 30.5)).toBeNull();
    expect(positionUncertainty('unmeasured', 1)).toBeNull();
  });
});

describe('satelliteStaleness', () => {
  it('measures age from the element epoch and looks up the regime', () => {
    // ISS (ZARYA) TLE, epoch 2008-09-20 12:25:40.104 UTC (the common SGP4 example set).
    const iss = satelliteFromTle(
      '1 25544U 98067A   08264.51782528 -.00002182  00000-0 -11606-4 0  2927',
      '2 25544  51.6416 247.4627 0006703 130.5360 325.0288 15.72125391563537',
    );
    const s = satelliteStaleness(iss, utcMs(iss.epochUtcMs + 3 * 86_400_000));
    expect(s.regime).toBe('leo-below-500km');
    expect(s.ageDays).toBeCloseTo(3, 9);
    expect(s.uncertainty).toEqual({ p50Km: 4.89, p95Km: 58.5 });
  });
});
