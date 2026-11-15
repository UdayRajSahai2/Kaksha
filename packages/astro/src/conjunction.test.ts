import { describe, expect, it } from 'vitest';
import { relativeRtn, screen } from './conjunction.ts';
import { type Omm, propagateTeme, type Sgp4Satellite, satelliteFromOmm, type TemeState } from './sgp4.ts';
import { utcMs } from './time.ts';
import { vec3 } from './vectors.ts';

const EPOCH = '2026-01-01T00:00:00.000';
const EPOCH_MS = Date.parse(`${EPOCH}Z`);

/** A near-circular orbit at about 500 km (15.22 rev/day). */
function orbit(inclinationDeg: number, meanAnomalyDeg: number, noradId: number): Sgp4Satellite {
  const omm: Omm = {
    OBJECT_NAME: `TEST ${noradId}`,
    OBJECT_ID: '2026-001A',
    EPOCH,
    MEAN_MOTION: 15.22,
    ECCENTRICITY: 0.0001,
    INCLINATION: inclinationDeg,
    RA_OF_ASC_NODE: 0,
    ARG_OF_PERICENTER: 0,
    MEAN_ANOMALY: meanAnomalyDeg,
    NORAD_CAT_ID: noradId,
    ELEMENT_SET_NO: 1,
    REV_AT_EPOCH: 1,
    BSTAR: 0,
    MEAN_MOTION_DOT: 0,
    MEAN_MOTION_DDOT: 0,
  };
  return satelliteFromOmm(omm);
}

/** Independent reference: the minimum separation by dense sampling every `stepMs`. */
function denseMinimum(a: Sgp4Satellite, b: Sgp4Satellite, fromMs: number, toMs: number, stepMs: number) {
  let best = { tMs: Number.NaN, km: Number.POSITIVE_INFINITY };
  for (let t = fromMs; t <= toMs; t += stepMs) {
    const p = propagateTeme(a, utcMs(t));
    const s = propagateTeme(b, utcMs(t));
    if (!p.ok || !s.ok) continue;
    const km = Math.hypot(
      s.state.posTemeKm.x - p.state.posTemeKm.x,
      s.state.posTemeKm.y - p.state.posTemeKm.y,
      s.state.posTemeKm.z - p.state.posTemeKm.z,
    );
    if (km < best.km) best = { tMs: t, km };
  }
  return best;
}

describe('relativeRtn', () => {
  it('projects onto radial, transverse and normal axes of the primary', () => {
    const primary: TemeState = { posTemeKm: vec3(7000, 0, 0), velTemeKmS: vec3(0, 7.5, 0) };
    const secondary: TemeState = { posTemeKm: vec3(7001, 2, 3), velTemeKmS: vec3(0, 0, 0) };
    expect(relativeRtn(primary, secondary)).toEqual({ rKm: 1, tKm: 2, nKm: 3 });
  });

  it('keeps the transverse axis along the velocity for a circular orbit in any plane', () => {
    const s = Math.SQRT1_2;
    const primary: TemeState = { posTemeKm: vec3(0, 7000 * s, 7000 * s), velTemeKmS: vec3(-7.5, 0, 0) };
    const ahead: TemeState = { posTemeKm: vec3(-1, 7000 * s, 7000 * s), velTemeKmS: vec3(0, 0, 0) };
    const rtn = relativeRtn(primary, ahead);
    expect(rtn.tKm).toBeCloseTo(1, 12);
    expect(rtn.rKm).toBeCloseTo(0, 12);
    expect(rtn.nKm).toBeCloseTo(0, 12);
  });
});

describe('screen', () => {
  // An equatorial and a polar orbit near the ascending node at epoch. SGP4's short-period
  // terms put the polar object about 6 km higher and 13 km behind at the node for the same
  // mean anomaly, so the polar one is phased 0.125 deg ahead to cross inside the window. The
  // expected answers come from brute force, not from the idealised geometry.
  const primary = orbit(0, 0, 90001);
  const secondary = orbit(90, 0.125, 90002);
  const fromMs = EPOCH_MS - 10 * 60_000;
  const toMs = EPOCH_MS + 10 * 60_000;

  it('finds a crossing and refines TCA and miss to match 10 ms brute force', () => {
    const [c, ...rest] = screen(primary, [secondary], { fromMs, toMs, thresholdKm: 10, stepS: 60 });
    expect(rest).toEqual([]);
    if (c === undefined) throw new Error('no conjunction found');
    const reference = denseMinimum(primary, secondary, c.tcaMs - 60_000, c.tcaMs + 60_000, 10);
    // Tolerances fixed before running: golden-section to 1 ms against a 10 ms grid.
    expect(Math.abs(c.tcaMs - reference.tMs)).toBeLessThanOrEqual(10);
    expect(Math.abs(c.missKm - reference.km)).toBeLessThan(0.001);
    // Two orbits at right angles: relative speed about sqrt(2) x 7.6 km/s.
    expect(c.relSpeedKmS).toBeGreaterThan(10.5);
    expect(c.relSpeedKmS).toBeLessThan(11);
    expect(Math.hypot(c.rtnKm.rKm, c.rtnKm.tKm, c.rtnKm.nKm)).toBeCloseTo(c.missKm, 9);
  });

  it('reports nothing when the closest approach is beyond the threshold', () => {
    const reference = denseMinimum(primary, secondary, fromMs, toMs, 100);
    expect(reference.tMs).toBeGreaterThan(fromMs);
    expect(reference.tMs).toBeLessThan(toMs);
    const thresholdKm = reference.km - 0.1;
    expect(screen(primary, [secondary], { fromMs, toMs, thresholdKm, stepS: 60 })).toEqual([]);
    expect(
      screen(primary, [secondary], { fromMs, toMs, thresholdKm: reference.km + 0.1, stepS: 60 }),
    ).toHaveLength(1);
  });

  it('skips candidates in another altitude shell without propagating them to a match', () => {
    const geo: Omm = {
      OBJECT_NAME: 'TEST GEO',
      OBJECT_ID: '2026-002A',
      EPOCH,
      MEAN_MOTION: 1.0027,
      ECCENTRICITY: 0.0001,
      INCLINATION: 0,
      RA_OF_ASC_NODE: 0,
      ARG_OF_PERICENTER: 0,
      MEAN_ANOMALY: 0,
      NORAD_CAT_ID: 90003,
      ELEMENT_SET_NO: 1,
      REV_AT_EPOCH: 1,
      BSTAR: 0,
      MEAN_MOTION_DOT: 0,
      MEAN_MOTION_DDOT: 0,
    };
    const result = screen(primary, [satelliteFromOmm(geo)], { fromMs, toMs, thresholdKm: 100, stepS: 60 });
    expect(result).toEqual([]);
  });

  it('finds the approach whatever the coarse step, up to 5 minutes', () => {
    const results = [10, 60, 120, 300].map((stepS) =>
      screen(primary, [secondary], { fromMs, toMs, thresholdKm: 10, stepS }),
    );
    const tcas = results.map((r) => r[0]?.tcaMs ?? Number.NaN);
    for (const t of tcas) expect(Math.abs(t - (tcas[0] ?? 0))).toBeLessThanOrEqual(2);
  });
});
