/**
 * The sky from a ground station (spec SKY-01 to SKY-03): where the Sun, Moon, planets and
 * catalogue stars stand above a horizon, how much of the Moon is lit, and when it is dark.
 *
 * Chain: ICRF -> TEME (celestial.ts) -> Earth-fixed by GMST (frames.ts) -> east-north-up
 * (topocentric.ts), the same modules satellites use, so a satellite and the star behind it are
 * placed in one frame. Bodies are placed from the station, not the Earth's centre: for the Moon
 * that parallax is up to about 1 deg.
 *
 * Ignored (docs/known-limits.md): refraction (0.5 deg at the horizon), aberration (20.5
 * arcsec) and UT1 - UTC (up to 13.5 arcsec). Checked against Skyfield in sky.crosscheck.test.ts.
 */
import { geocentricIcrfKm, icrfToTeme, type SolarBody } from './celestial.ts';
import { temeToEcef } from './frames.ts';
import { CIVIL_TWILIGHT_RAD, sunElevationRad } from './passes.ts';
import { bisect } from './roots.ts';
import { type UtcMs, utcMs } from './time.ts';
import { type LookAngles, lookAngles, type Station } from './topocentric.ts';
import { type Rad, rad } from './units.ts';
import { type Vec3, vec3 } from './vectors.ts';

/** A 3 x 3 rotation, row by row. */
export type Rotation = readonly [
  readonly [number, number, number],
  readonly [number, number, number],
  readonly [number, number, number],
];

const AT_REST = vec3<'teme', 'km/s'>(0, 0, 0);

const icrfToEcef = (v: Vec3<'icrf', 'km'>, t: UtcMs) => temeToEcef(icrfToTeme(v, t), AT_REST, t).posEcefKm;

/** ICRF axes to Earth-fixed axes at `t`; the columns are the rotated ICRF unit vectors. */
export function icrfToEcefRotation(t: UtcMs): Rotation {
  const x = icrfToEcef(vec3(1, 0, 0), t);
  const y = icrfToEcef(vec3(0, 1, 0), t);
  const z = icrfToEcef(vec3(0, 0, 1), t);
  return [
    [x.x, y.x, z.x],
    [x.y, y.y, z.y],
    [x.z, y.z, z.z],
  ];
}

/**
 * ICRF directions to a station's east, north, up at `t`. For stars, whose distance makes the
 * station's own position irrelevant; use bodyLookAngles for anything in the solar system.
 */
export function icrfToEnuRotation(site: Station, t: UtcMs): Rotation {
  const m = icrfToEcefRotation(t);
  const row = (axis: readonly [number, number, number]) =>
    [0, 1, 2].map((j) =>
      m.reduce((sum, r, i) => sum + (axis[i] as number) * (r[j] as number), 0),
    ) as unknown as readonly [number, number, number];
  return [row(site.east), row(site.north), row(site.up)];
}

/** Azimuth, elevation and distance of a solar-system body from a station. */
export function bodyLookAngles(
  body: Exclude<SolarBody, 'Earth'>,
  site: Station,
  t: UtcMs,
): Omit<LookAngles, 'rangeRateKmS'> {
  const posEcefKm = icrfToEcef(geocentricIcrfKm(body, t), t);
  const { azimuthRad, elevationRad, rangeKm } = lookAngles(site, { posEcefKm, velEcefKmS: vec3(0, 0, 0) });
  return { azimuthRad, elevationRad, rangeKm };
}

export type MoonPhase = {
  /** Lit fraction of the disc, 0 new to 1 full, seen from the Earth's centre. */
  readonly illuminated: number;
  /** True while the lit part grows, from new to full Moon. */
  readonly waxing: boolean;
};

/**
 * Lit fraction (1 + cos i) / 2, i the Sun-Moon-Earth angle. Meeus, Astronomical Algorithms,
 * 2nd ed., ch. 48, eq. 48.1.
 */
export function moonPhase(t: UtcMs): MoonPhase {
  const moon = geocentricIcrfKm('Moon', t);
  const sun = geocentricIcrfKm('Sun', t);
  const toSun = vec3<'icrf', 'km'>(sun.x - moon.x, sun.y - moon.y, sun.z - moon.z);
  const cosPhaseAngle =
    -(moon.x * toSun.x + moon.y * toSun.y + moon.z * toSun.z) /
    (Math.hypot(moon.x, moon.y, moon.z) * Math.hypot(toSun.x, toSun.y, toSun.z));
  // East of the Sun means waxing: the z component of Sun x Moon. The Moon's orbit is within
  // 29 deg of the equator, so this has the sign of the ecliptic one except within hours of new or full.
  const waxing = sun.x * moon.y - sun.y * moon.x > 0;
  return { illuminated: (1 + cosPhaseAngle) / 2, waxing };
}

export type Night = { readonly start: UtcMs; readonly end: UtcMs };

const DAY_MS = 86_400_000;
/** Coarse step for the Sun: a night (or day) shorter than this can be missed near the poles. */
const NIGHT_STEP_MS = 10 * 60_000;
const NIGHT_TOLERANCE_MS = 1000;

/**
 * The night in progress at `t`, or the next one: the Sun 6 deg or more below the horizon, the
 * threshold pass visibility uses. `start` is `t` itself when it is already dark. Null when no
 * night starts within a day, or none ends within a day of starting (high-latitude summer, winter).
 */
export function nextNight(site: Station, t: UtcMs): Night | null {
  const above = (ms: number) => sunElevationRad(site, utcMs(ms)) - CIVIL_TWILIGHT_RAD;
  const crossing = (from: number, falling: boolean): number | null => {
    for (let a = from; a < from + DAY_MS; a += NIGHT_STEP_MS) {
      const b = a + NIGHT_STEP_MS;
      if (above(a) > 0 === falling && above(b) > 0 !== falling)
        return bisect(above, a, b, NIGHT_TOLERANCE_MS);
    }
    return null;
  };
  const start = above(t) <= 0 ? Number(t) : crossing(t, true);
  if (start === null) return null;
  // One step on, so rounding at the refined crossing cannot hide the state change.
  const end = crossing(above(start) <= 0 ? start : start + NIGHT_TOLERANCE_MS, false);
  return end === null ? null : { start: utcMs(start), end: utcMs(end) };
}

const COMPASS = [
  'N',
  'NNE',
  'NE',
  'ENE',
  'E',
  'ESE',
  'SE',
  'SSE',
  'S',
  'SSW',
  'SW',
  'WSW',
  'W',
  'WNW',
  'NW',
  'NNW',
];

/** The nearest of the 16 compass points to an azimuth. */
export function compassPoint(azimuthRad: Rad): string {
  const turn = 2 * Math.PI;
  const wrapped = rad(((azimuthRad % turn) + turn) % turn);
  return COMPASS[Math.round((wrapped / turn) * COMPASS.length) % COMPASS.length] ?? 'N';
}
