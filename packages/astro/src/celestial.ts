/**
 * Sun, Moon and planets, and the one ICRF <-> TEME conversion (spec BEY-01, BEY-03, BEY-05).
 *
 * Positions: astronomy-engine 2.1.19 (VSOP87 and a lunar series, documented to about one
 * arcminute), geocentric and light-time corrected, without aberration (astrometric), in its
 * EQJ frame: the J2000 mean equator and equinox, used here for the ICRF (frame bias of 23 mas
 * ignored).
 *
 * ICRF -> TEME: astronomy-engine's precession-nutation matrix (IAU 2006 precession, IAU 2000B
 * nutation) takes J2000 to the true equator and equinox of date (TOD). TEME shares the true
 * equator but measures right ascension from the mean equinox. Kaksha rotates TEME to Earth-
 * fixed by GMST (frames.ts), and true-of-date goes to Earth-fixed by apparent sidereal time
 * GAST = GMST + EE (EE, the equation of the equinoxes, = dpsi cos(eps)). So
 *   r_TEME = R3(EE) r_TOD,
 * with R3 the same axis rotation frames.ts uses. Checked against Skyfield's TEME frame on the
 * same vectors (celestial.crosscheck.test.ts).
 *
 * Time: UTC stands in for UT1, as elsewhere; astronomy-engine derives TT with its own Delta T
 * model. Both are in docs/known-limits.md.
 */
import {
  Body,
  e_tilt,
  GeoVector,
  HelioState,
  KM_PER_AU,
  MakeTime,
  RotateVector,
  Rotation_EQJ_EQD,
  Vector,
} from 'astronomy-engine';
import type { UtcMs } from './time.ts';
import { type Km, km, type Seconds, seconds } from './units.ts';
import { type Vec3, vec3 } from './vectors.ts';

/** Speed of light, km/s (exact, SI definition of the metre). */
export const C_KM_S = 299_792.458;
const SECONDS_PER_DAY = 86_400;
const ARCSEC_TO_RAD = Math.PI / (180 * 3600);

export const SOLAR_BODIES = [
  'Sun',
  'Moon',
  'Mercury',
  'Venus',
  'Earth',
  'Mars',
  'Jupiter',
  'Saturn',
  'Uranus',
  'Neptune',
] as const;
export type SolarBody = (typeof SOLAR_BODIES)[number];

const BODY: Record<SolarBody, Body> = {
  Sun: Body.Sun,
  Moon: Body.Moon,
  Mercury: Body.Mercury,
  Venus: Body.Venus,
  Earth: Body.Earth,
  Mars: Body.Mars,
  Jupiter: Body.Jupiter,
  Saturn: Body.Saturn,
  Uranus: Body.Uranus,
  Neptune: Body.Neptune,
};

/** Equation of the equinoxes at t, radians (astronomy-engine gives seconds of time). */
export function equationOfEquinoxesRad(t: UtcMs): number {
  return e_tilt(MakeTime(new Date(t))).ee * 15 * ARCSEC_TO_RAD;
}

export function icrfToTeme(posIcrfKm: Vec3<'icrf', 'km'>, t: UtcMs): Vec3<'teme', 'km'> {
  const time = MakeTime(new Date(t));
  const tod = RotateVector(Rotation_EQJ_EQD(time), new Vector(posIcrfKm.x, posIcrfKm.y, posIcrfKm.z, time));
  const ee = equationOfEquinoxesRad(t);
  const c = Math.cos(ee);
  const s = Math.sin(ee);
  return vec3(c * tod.x + s * tod.y, -s * tod.x + c * tod.y, tod.z);
}

export function temeToIcrf(posTemeKm: Vec3<'teme', 'km'>, t: UtcMs): Vec3<'icrf', 'km'> {
  const time = MakeTime(new Date(t));
  const ee = equationOfEquinoxesRad(t);
  const c = Math.cos(ee);
  const s = Math.sin(ee);
  const tod = new Vector(
    c * posTemeKm.x - s * posTemeKm.y,
    s * posTemeKm.x + c * posTemeKm.y,
    posTemeKm.z,
    time,
  );
  // The inverse of a rotation is its transpose.
  const m = Rotation_EQJ_EQD(time).rot;
  const at = (i: number, j: number) => m[i]?.[j] ?? Number.NaN;
  // RotateVector computes v'_i = sum_j rot[j][i] v_j, so the inverse is sum_j rot[i][j] v'_j.
  return vec3(
    at(0, 0) * tod.x + at(0, 1) * tod.y + at(0, 2) * tod.z,
    at(1, 0) * tod.x + at(1, 1) * tod.y + at(1, 2) * tod.z,
    at(2, 0) * tod.x + at(2, 1) * tod.y + at(2, 2) * tod.z,
  );
}

/** Geocentric astrometric position (light-time corrected, no aberration), ICRF, km. */
export function geocentricIcrfKm(body: Exclude<SolarBody, 'Earth'>, t: UtcMs): Vec3<'icrf', 'km'> {
  const v = GeoVector(BODY[body], new Date(t), false);
  return vec3(v.x * KM_PER_AU, v.y * KM_PER_AU, v.z * KM_PER_AU);
}

export type HeliocentricState = {
  readonly posIcrfKm: Vec3<'icrf', 'km'>;
  readonly velIcrfKmS: Vec3<'icrf', 'km/s'>;
};

/** Heliocentric geometric state (no light time), ICRF axes, km and km/s. */
export function heliocentricState(body: SolarBody, t: UtcMs): HeliocentricState {
  const s = HelioState(BODY[body], new Date(t));
  const v = KM_PER_AU / SECONDS_PER_DAY;
  return {
    posIcrfKm: vec3(s.x * KM_PER_AU, s.y * KM_PER_AU, s.z * KM_PER_AU),
    velIcrfKmS: vec3(s.vx * v, s.vy * v, s.vz * v),
  };
}

/** One-way light time over a distance. */
export function lightTime(distanceKm: Km): Seconds {
  return seconds(distanceKm / C_KM_S);
}

export function distanceKm(a: Vec3<'icrf', 'km'>, b: Vec3<'icrf', 'km'>): Km {
  return km(Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z));
}

/**
 * Obliquity of the ecliptic at J2000, 84381.406 arcsec: IAU 2006 precession (Capitaine et al.
 * 2003, adopted by IAU 2006 Resolution B1).
 */
export const OBLIQUITY_J2000_RAD = 84_381.406 * ARCSEC_TO_RAD;

/** ICRF (J2000 equator) to the J2000 ecliptic: a rotation about x by the J2000 obliquity. */
export function icrfToEcliptic<U extends 'km' | 'km/s'>(v: Vec3<'icrf', U>): Vec3<'ecliptic', U> {
  const c = Math.cos(OBLIQUITY_J2000_RAD);
  const s = Math.sin(OBLIQUITY_J2000_RAD);
  return vec3(v.x, c * v.y + s * v.z, -s * v.y + c * v.z);
}
