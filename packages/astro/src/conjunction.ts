/**
 * Conjunction screening (spec CONJ-01 to CONJ-03): one primary against many objects over a
 * time window, from element sets alone. Screening grade: SGP4 positions are off by a
 * kilometre or more, so a miss distance here is not a collision risk (CONJ-04: no Pc).
 *
 * 1. Altitude shell (CONJ-01): a candidate whose perigee-apogee band, padded by the
 *    threshold, does not overlap the primary's band can never come within the threshold.
 * 2. Time grid: primary and candidates are propagated every `stepS`. At each sample the
 *    relative motion is extrapolated as a straight line over +-stepS. The relative motion
 *    bends only by the difference in gravity at the two positions; to first order in the
 *    separation dr, the difference of mu r / r^3 is at most 2 mu |dr| / r^3, with r no
 *    smaller than the Earth's radius. The margin is twice the resulting bend over one step,
 *    to cover J2 and drag differences and SGP4's short-period terms. A candidate whose
 *    straight-line closest approach, less that margin, is within the threshold is refined.
 * 3. TCA (CONJ-02): golden-section search on |r_secondary - r_primary| over the two steps
 *    around the sample, to 1 ms; miss distance and relative speed at that time.
 * 4. RTN (CONJ-03): the secondary's position relative to the primary, in the primary's
 *    radial, transverse, normal frame built from the primary's TEME position and velocity.
 *    TEME is treated as inertial over the encounter; its slow precession does not matter here.
 *
 * Spec CONJ-01 names a grid hash or k-d tree. With one primary, hashing the candidates on
 * each time step does the same work as this per-step distance check (one pass over the
 * candidates), so no spatial index is built. All-against-all screening would need one.
 */
import { derivedElements, WGS72_MU_KM3_S2, WGS72_RADIUS_KM } from './elements.ts';
import { goldenMax } from './roots.ts';
import { type PropagationResult, propagateTeme, type Sgp4Satellite, type TemeState } from './sgp4.ts';
import { utcMs } from './time.ts';

export const SCREENING_MODEL_VERSION = 'screen-v1';

export type RtnKm = {
  /** Along the primary's position vector (radial). */
  readonly rKm: number;
  /** Completes the right-handed set; along the velocity for a circular orbit (transverse). */
  readonly tKm: number;
  /** Along the primary's orbit normal r x v. */
  readonly nKm: number;
};

/** The secondary's position relative to the primary, in the primary's RTN frame. */
export function relativeRtn(primary: TemeState, secondary: TemeState): RtnKm {
  const r = primary.posTemeKm;
  const v = primary.velTemeKmS;
  const rHat = unit([r.x, r.y, r.z]);
  const nHat = unit(cross([r.x, r.y, r.z], [v.x, v.y, v.z]));
  const tHat = cross(nHat, rHat);
  const d: Triple = [secondary.posTemeKm.x - r.x, secondary.posTemeKm.y - r.y, secondary.posTemeKm.z - r.z];
  return { rKm: dot(d, rHat), tKm: dot(d, tHat), nKm: dot(d, nHat) };
}

export type Conjunction = {
  /** Index of the secondary in the candidates passed to `screen`. */
  readonly candidateIndex: number;
  readonly tcaMs: number;
  readonly missKm: number;
  readonly relSpeedKmS: number;
  readonly rtnKm: RtnKm;
};

export type ScreenOptions = {
  readonly fromMs: number;
  readonly toMs: number;
  /** Report approaches closer than this. */
  readonly thresholdKm: number;
  /** Coarse time step. */
  readonly stepS: number;
};

export const DEFAULT_SCREEN_STEP_S = 60;
const TCA_TOLERANCE_MS = 1;

/** Whether two orbits' perigee-apogee bands come within padKm of each other. */
export function shellsOverlap(a: Sgp4Satellite, b: Sgp4Satellite, padKm: number): boolean {
  const ea = derivedElements(a);
  const eb = derivedElements(b);
  return ea.perigeeAltKm - padKm <= eb.apogeeAltKm && eb.perigeeAltKm - padKm <= ea.apogeeAltKm;
}

export function screen(
  primary: Sgp4Satellite,
  candidates: readonly Sgp4Satellite[],
  options: ScreenOptions,
): Conjunction[] {
  const { fromMs, toMs, thresholdKm, stepS } = options;
  // Mean elements: the osculating height swings by about 10 km around them in LEO.
  const shellPadKm = thresholdKm + 25;
  const inShell = candidates.flatMap((c, i) => (shellsOverlap(primary, c, shellPadKm) ? [i] : []));
  const stepMs = stepS * 1000;
  const tidalPerS2 = (2 * WGS72_MU_KM3_S2) / WGS72_RADIUS_KM ** 3;
  const found = new Map<number, Conjunction[]>();

  for (let t = fromMs; t <= toMs; t += stepMs) {
    const p = propagateTeme(primary, utcMs(t));
    if (!p.ok) continue;
    for (const i of inShell) {
      const c = candidates[i] as Sgp4Satellite;
      const s = propagateTeme(c, utcMs(t));
      if (!s.ok) continue;
      const dr: Triple = [
        s.state.posTemeKm.x - p.state.posTemeKm.x,
        s.state.posTemeKm.y - p.state.posTemeKm.y,
        s.state.posTemeKm.z - p.state.posTemeKm.z,
      ];
      const dv: Triple = [
        s.state.velTemeKmS.x - p.state.velTemeKmS.x,
        s.state.velTemeKmS.y - p.state.velTemeKmS.y,
        s.state.velTemeKmS.z - p.state.velTemeKmS.z,
      ];
      const vv = dot(dv, dv);
      const tMin = vv === 0 ? 0 : Math.max(-stepS, Math.min(stepS, -dot(dr, dv) / vv));
      const linearMiss = norm([dr[0] + dv[0] * tMin, dr[1] + dv[1] * tMin, dr[2] + dv[2] * tMin]);
      const reach = norm(dr) + Math.sqrt(vv) * stepS;
      // Twice the bend 0.5 a t^2 over one step (see 2. above).
      const curvatureKm = tidalPerS2 * reach * stepS * stepS;
      if (linearMiss - curvatureKm > thresholdKm) continue;

      const lo = Math.max(fromMs, t - stepMs);
      const hi = Math.min(toMs, t + stepMs);
      const tca = goldenMax((u) => -separationKm(primary, c, u), lo, hi, TCA_TOLERANCE_MS);
      const at = statesAt(primary, c, tca);
      if (at === null) continue;
      const missKm = norm(diff(at.s.posTemeKm, at.p.posTemeKm));
      if (missKm > thresholdKm) continue;
      const list = found.get(i) ?? [];
      // Neighbouring samples refine to the same approach.
      if (list.some((x) => Math.abs(x.tcaMs - tca) < stepMs)) continue;
      list.push({
        candidateIndex: i,
        tcaMs: tca,
        missKm,
        relSpeedKmS: norm(diff(at.s.velTemeKmS, at.p.velTemeKmS)),
        rtnKm: relativeRtn(at.p, at.s),
      });
      found.set(i, list);
    }
  }
  return [...found.values()].flat().sort((a, b) => a.tcaMs - b.tcaMs);
}

function statesAt(a: Sgp4Satellite, b: Sgp4Satellite, tMs: number): { p: TemeState; s: TemeState } | null {
  const p: PropagationResult = propagateTeme(a, utcMs(tMs));
  const s: PropagationResult = propagateTeme(b, utcMs(tMs));
  return p.ok && s.ok ? { p: p.state, s: s.state } : null;
}

function separationKm(a: Sgp4Satellite, b: Sgp4Satellite, tMs: number): number {
  const at = statesAt(a, b, tMs);
  return at === null ? Number.POSITIVE_INFINITY : norm(diff(at.s.posTemeKm, at.p.posTemeKm));
}

type Triple = readonly [number, number, number];
const dot = (a: Triple, b: Triple) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const norm = (a: Triple) => Math.hypot(a[0], a[1], a[2]);
const cross = (a: Triple, b: Triple): Triple => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
];
const unit = (a: Triple): Triple => {
  const n = norm(a);
  return [a[0] / n, a[1] / n, a[2] / n];
};
const diff = (a: { x: number; y: number; z: number }, b: { x: number; y: number; z: number }): Triple => [
  a.x - b.x,
  a.y - b.y,
  a.z - b.z,
];
