import { propagateTeme, satelliteFromOmm, temeToEcef, utcMs } from '@kaksha/astro';
import { describe, expect, it } from 'vitest';
import { interpolatePositions, interpolationAlpha } from './interpolate.ts';

const leo = satelliteFromOmm({
  OBJECT_NAME: 'TEST LEO',
  OBJECT_ID: '1998-067A',
  EPOCH: '2026-11-12T04:11:25.732896',
  MEAN_MOTION: 15.5,
  ECCENTRICITY: 0.0007,
  INCLINATION: 51.6,
  RA_OF_ASC_NODE: 287.8,
  ARG_OF_PERICENTER: 16.4,
  MEAN_ANOMALY: 343.7,
  NORAD_CAT_ID: 90001,
  ELEMENT_SET_NO: 999,
  REV_AT_EPOCH: 1,
  BSTAR: 0.00015,
  MEAN_MOTION_DOT: 0.00008,
  MEAN_MOTION_DDOT: 0,
});

function ecefAt(ms: number): Float32Array {
  const t = utcMs(ms);
  const r = propagateTeme(leo, t);
  if (!r.ok) throw new Error('propagation failed');
  const p = temeToEcef(r.state.posTemeKm, r.state.velTemeKmS, t).posEcefKm;
  return new Float32Array([p.x, p.y, p.z]);
}

/** Largest distance from the true position over the gap, sampled every tenth of the gap. */
function worstErrorKm(gapS: number): number {
  const t0 = Date.parse('2026-11-12T06:00:00Z');
  const a = ecefAt(t0);
  const b = ecefAt(t0 + gapS * 1000);
  const out = new Float32Array(3);
  let worst = 0;
  for (let k = 1; k < 10; k++) {
    interpolatePositions(a, b, k / 10, out);
    const truth = ecefAt(t0 + (gapS * 1000 * k) / 10);
    worst = Math.max(
      worst,
      Math.hypot(
        (out[0] ?? Number.NaN) - (truth[0] ?? Number.NaN),
        (out[1] ?? Number.NaN) - (truth[1] ?? Number.NaN),
        (out[2] ?? Number.NaN) - (truth[2] ?? Number.NaN),
      ),
    );
  }
  return worst;
}

describe('interpolatePositions (LEO, against SGP4 at the same instant)', () => {
  // Propagation every 100 ms of wall time: the gap in simulated time is 0.1 s times the rate.
  it.each([
    [1, 0.1, 0.001],
    [60, 6, 0.01],
    [600, 60, 1],
    [3600, 360, 25],
  ])('at %ix playback (gap %f s) stays within %f km', (_, gapS, toleranceKm) => {
    expect(worstErrorKm(gapS)).toBeLessThan(toleranceKm);
  });

  it('keeps NaN for an object missing at either end', () => {
    const out = new Float32Array(3);
    interpolatePositions(new Float32Array([Number.NaN, 0, 0]), new Float32Array([7000, 0, 0]), 0.5, out);
    expect(Number.isNaN(out[0])).toBe(true);
  });
});

describe('interpolationAlpha', () => {
  it('is the fraction of the way from A to B', () => expect(interpolationAlpha(0, 100, 25)).toBe(0.25));
  it('clamps outside the pair', () => {
    expect(interpolationAlpha(0, 100, -50)).toBe(0);
    expect(interpolationAlpha(0, 100, 500)).toBe(1);
  });
  it('handles identical snapshots', () => expect(interpolationAlpha(10, 10, 10)).toBe(1));
});
