import { propagateTeme, satelliteFromOmm, temeToEcef, utcMs } from '@kaksha/astro';
import { describe, expect, it } from 'vitest';
import { orbitLineEcefKm } from './orbitLine.ts';

const sat = satelliteFromOmm({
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
const T = Date.parse('2026-11-12T06:00:00Z');

describe('orbitLineEcefKm', () => {
  const line = orbitLineEcefKm(sat, T, 120);

  it('starts at the satellite (the same Earth-fixed position the globe draws)', () => {
    const t = utcMs(T);
    const r = propagateTeme(sat, t);
    if (!r.ok || line === null) throw new Error('propagation failed');
    const p = temeToEcef(r.state.posTemeKm, r.state.velTemeKmS, t).posEcefKm;
    expect(
      Math.hypot((line[0] ?? Number.NaN) - p.x, (line[1] ?? Number.NaN) - p.y, (line[2] ?? Number.NaN) - p.z),
    ).toBeLessThan(0.001);
  });

  it('closes after one period, to within the drift SGP4 adds in one orbit (a few km)', () => {
    if (line === null) throw new Error('propagation failed');
    const end = line.length - 3;
    expect(
      Math.hypot(
        (line[end] ?? Number.NaN) - (line[0] ?? Number.NaN),
        (line[end + 1] ?? Number.NaN) - (line[1] ?? Number.NaN),
        (line[end + 2] ?? Number.NaN) - (line[2] ?? Number.NaN),
      ),
    ).toBeLessThan(30);
  });
});
