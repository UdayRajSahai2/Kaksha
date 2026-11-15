import { ecefToGeodetic, propagateTeme, radToDeg, satelliteFromOmm, temeToEcef, utcMs } from '@kaksha/astro';
import type { ElementSet } from '@kaksha/shared';
import { ommFromElementSet } from '@kaksha/shared';
import { describe, expect, it } from 'vitest';
import { loadCatalog, propagateInto, UNLOADABLE } from './propagation.ts';

const base: ElementSet = {
  noradId: 90001,
  source: 'celestrak',
  epoch: '2026-11-12T04:11:25.732896Z',
  objectName: 'TEST LEO',
  objectId: '1998-067A',
  meanMotionRevDay: 15.5,
  eccentricity: 0.0007,
  inclinationDeg: 51.6,
  raanDeg: 287.8,
  argPerigeeDeg: 16.4,
  meanAnomalyDeg: 343.7,
  bstarPerEarthRadii: 0.00015,
  meanMotionDotRevDay2: 0.00008,
  meanMotionDdotRevDay3: 0,
  elementSetNo: 999,
  revAtEpoch: 1,
};

const elements: ElementSet[] = [
  base,
  { ...base, noradId: 90002, meanMotionRevDay: 1.00273791, eccentricity: 0.0002, inclinationDeg: 0.05 },
  // Mean motion far too low for SGP4: the loader rejects it.
  { ...base, noradId: 90003, meanMotionRevDay: 0.0001, eccentricity: 0.99 },
];
const T = Date.parse('2026-11-12T10:00:00Z');

describe('batch propagation', () => {
  it('classifies each object and marks unloadable element sets', () => {
    const { classes } = loadCatalog(elements);
    expect([...classes]).toEqual([0, 2, UNLOADABLE]);
  });

  it('matches packages/astro called directly, to Float32 resolution', () => {
    const catalog = loadCatalog(elements);
    const pos = new Float32Array(9);
    const latLon = new Float32Array(6);
    propagateInto(catalog, T, pos, latLon);

    const t = utcMs(T);
    const direct = propagateTeme(satelliteFromOmm(ommFromElementSet(base)), t);
    if (!direct.ok) throw new Error('reference propagation failed');
    const ecef = temeToEcef(direct.state.posTemeKm, direct.state.velTemeKmS, t).posEcefKm;
    const geo = ecefToGeodetic(ecef);
    // Float32 keeps 24 bits: about 0.5 m at 7,000 km.
    expect(Math.abs((pos[0] ?? Number.NaN) - ecef.x)).toBeLessThan(0.001);
    expect(Math.abs((pos[1] ?? Number.NaN) - ecef.y)).toBeLessThan(0.001);
    expect(Math.abs((pos[2] ?? Number.NaN) - ecef.z)).toBeLessThan(0.001);
    expect(latLon[0]).toBeCloseTo(radToDeg(geo.latRad), 4);
    expect(latLon[1]).toBeCloseTo(radToDeg(geo.lonRad), 4);
  });

  it('writes NaN for objects it cannot propagate, and leaves the others alone', () => {
    const catalog = loadCatalog(elements);
    const pos = new Float32Array(9).fill(7);
    const latLon = new Float32Array(6).fill(7);
    propagateInto(catalog, T, pos, latLon);
    expect([...pos.slice(6)].every(Number.isNaN)).toBe(true);
    expect([...latLon.slice(4)].every(Number.isNaN)).toBe(true);
    expect(Math.hypot(pos[3] ?? Number.NaN, pos[4] ?? Number.NaN, pos[5] ?? Number.NaN)).toBeCloseTo(
      42_164,
      -2,
    );
  });
});
