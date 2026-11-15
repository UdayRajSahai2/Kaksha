import { describe, expect, it } from 'vitest';
import { derivedElements, orbitClass, WGS72_MU_KM3_S2, WGS72_RADIUS_KM } from './elements.ts';
import { type Omm, satelliteFromOmm, satelliteFromTle } from './sgp4.ts';

/**
 * Reference: Kepler's third law on the published (Kozai) mean motion, a = (mu / n^2)^(1/3),
 * with the WGS-72 mu. SGP4 works from the Brouwer mean motion instead, which differs by
 * J2 terms of order 1e-4, about a kilometre in a; 2 km is the tolerance.
 */
const KOZAI_TOLERANCE_KM = 2;
const SECONDS_PER_DAY = 86_400;

function keplerAKm(meanMotionRevDay: number): number {
  const nRadS = (2 * Math.PI * meanMotionRevDay) / SECONDS_PER_DAY;
  return Math.cbrt(WGS72_MU_KM3_S2 / (nRadS * nRadS));
}

function omm(meanMotion: number, eccentricity: number, inclination: number): Omm {
  return {
    OBJECT_NAME: 'TEST',
    OBJECT_ID: '2000-001A',
    EPOCH: '2026-11-12T00:00:00',
    MEAN_MOTION: meanMotion,
    ECCENTRICITY: eccentricity,
    INCLINATION: inclination,
    RA_OF_ASC_NODE: 10,
    ARG_OF_PERICENTER: 20,
    MEAN_ANOMALY: 30,
    NORAD_CAT_ID: 90001,
    ELEMENT_SET_NO: 999,
    REV_AT_EPOCH: 1,
    BSTAR: 0,
    MEAN_MOTION_DOT: 0,
    MEAN_MOTION_DDOT: 0,
  };
}

describe('derivedElements', () => {
  it('puts a geostationary mean motion at the geostationary radius', () => {
    // One revolution per sidereal day (1.00273791 rev/day): a = 42,164.7 km with WGS-72 mu.
    const e = derivedElements(satelliteFromOmm(omm(1.00273791, 0, 0)));
    expect(Math.abs(e.semiMajorAxisKm - keplerAKm(1.00273791))).toBeLessThan(KOZAI_TOLERANCE_KM);
    expect(e.semiMajorAxisKm).toBeCloseTo(42_164, -1);
    expect(e.perigeeAltKm).toBeCloseTo(e.apogeeAltKm, 9);
  });

  it('matches Kepler for a LEO verification case and splits perigee and apogee by eccentricity', () => {
    // Vallado et al. 2006 verification case 06251: 15.56387291 rev/day, e = 0.0030035, i = 58.0579 deg.
    const sat = satelliteFromTle(
      '1 06251U 62025E   06176.82412014  .00008885  00000-0  12808-3 0  3985',
      '2 06251  58.0579  54.0425 0030035 139.1568 221.1854 15.56387291  6774',
    );
    const e = derivedElements(sat);
    expect(Math.abs(e.semiMajorAxisKm - keplerAKm(15.56387291))).toBeLessThan(KOZAI_TOLERANCE_KM);
    expect(e.apogeeAltKm - e.perigeeAltKm).toBeCloseTo(2 * e.semiMajorAxisKm * 0.0030035, 6);
    expect(e.perigeeAltKm).toBeCloseTo(e.semiMajorAxisKm * (1 - 0.0030035) - WGS72_RADIUS_KM, 6);
    expect(e.inclinationDeg).toBeCloseTo(58.0579, 9);
    expect(e.raanDeg).toBeCloseTo(54.0425, 9);
    expect(e.argPerigeeDeg).toBeCloseTo(139.1568, 9);
    // Period from SGP4's Brouwer mean motion: within 0.1 min of 1440 / Kozai mean motion.
    expect(Math.abs(e.periodMin - 1440 / 15.56387291)).toBeLessThan(0.1);
  });
});

describe('orbitClass', () => {
  const classOf = (n: number, ecc: number, inc: number) =>
    orbitClass(derivedElements(satelliteFromOmm(omm(n, ecc, inc))));

  it.each([
    ['ISS-like LEO, 15.5 rev/day', 15.5, 0.0007, 51.6, 'LEO'],
    ['high LEO, apogee about 1,700 km', 12.0, 0.0, 99, 'LEO'],
    ['GPS-like MEO, 2.006 rev/day', 2.0056, 0.01, 55, 'MEO'],
    ['geostationary', 1.00273791, 0.0002, 0.05, 'GEO'],
    ['geosynchronous but inclined 30 deg', 1.00273791, 0.0002, 30, 'MEO'],
    ['Molniya, e = 0.7', 2.006, 0.7, 63.4, 'HEO'],
    ['geostationary transfer, e = 0.73', 2.25, 0.73, 27, 'HEO'],
  ])('%s is %s', (_, n, ecc, inc, expected) => {
    expect(classOf(n, ecc, inc)).toBe(expected);
  });
});
