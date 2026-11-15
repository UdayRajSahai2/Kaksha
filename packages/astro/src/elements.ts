/**
 * Mean elements derived from a loaded SGP4 element set (spec HIST-01), and an orbit class.
 *
 * Kozai and Brouwer: GP element sets publish a Kozai mean motion. SGP4 converts it to a
 * Brouwer mean motion at initialisation (satrec.no, rad/min) and propagates with that, using
 * WGS-72 constants. The semi-major axis here comes from that Brouwer mean motion and the same
 * constants, so it is the one SGP4 itself uses: a = (xke / n)^(2/3) Earth radii.
 * Computing it from the Kozai value instead changes LEO results by roughly a kilometre.
 *
 * Altitudes are above a sphere of the WGS-72 equatorial radius (a(1 - e) - Re), the usual
 * convention for perigee and apogee heights of mean elements. They are mean, not osculating,
 * values: the true height at perigee differs by up to tens of kilometres for an oblate Earth.
 */
import type { Sgp4Satellite } from './sgp4.ts';
import { type Deg, type Km, km, type Minutes, minutes, rad, radToDeg } from './units.ts';

/**
 * WGS-72 constants as SGP4 uses them. Source: Vallado, Crawford, Hujsak and Kelso,
 * "Revisiting Spacetrack Report #3", AIAA 2006-6753, getgravconst('wgs72').
 */
export const WGS72_MU_KM3_S2 = 398_600.8;
export const WGS72_RADIUS_KM = km(6378.135);
/** sqrt(mu / Re^3) in Earth radii^1.5 per minute (AIAA 2006-6753, getgravconst). */
const XKE_PER_MIN = 60 / Math.sqrt((WGS72_RADIUS_KM * WGS72_RADIUS_KM * WGS72_RADIUS_KM) / WGS72_MU_KM3_S2);

export type DerivedElements = {
  readonly semiMajorAxisKm: Km;
  readonly perigeeAltKm: Km;
  readonly apogeeAltKm: Km;
  readonly periodMin: Minutes;
  readonly eccentricity: number;
  readonly inclinationDeg: Deg;
  readonly raanDeg: Deg;
  readonly argPerigeeDeg: Deg;
};

export function derivedElements(satellite: Sgp4Satellite): DerivedElements {
  const { no, ecco, inclo, nodeo, argpo } = satellite.satrec;
  const aKm = WGS72_RADIUS_KM * (XKE_PER_MIN / no) ** (2 / 3);
  return {
    semiMajorAxisKm: km(aKm),
    perigeeAltKm: km(aKm * (1 - ecco) - WGS72_RADIUS_KM),
    apogeeAltKm: km(aKm * (1 + ecco) - WGS72_RADIUS_KM),
    periodMin: minutes((2 * Math.PI) / no),
    eccentricity: ecco,
    inclinationDeg: radToDeg(rad(inclo)),
    raanDeg: radToDeg(rad(nodeo)),
    argPerigeeDeg: radToDeg(rad(argpo)),
  };
}

export type OrbitClass = 'LEO' | 'MEO' | 'GEO' | 'HEO';

/** Geostationary altitude and the half-width of the protected region around it (IADC). */
const GEO_ALT_KM = 35_786;
const GEO_BAND_KM = 200;
const GEO_MAX_INCLINATION_DEG = 15;
/** Upper edge of the LEO protected region (IADC). */
const LEO_MAX_ALT_KM = 2000;
/** No standard threshold exists; Molniya (0.7) and GTO (0.73) orbits sit well above it. */
const HEO_MIN_ECCENTRICITY = 0.25;

/**
 * Orbit class for colouring and filtering. LEO and GEO follow the protected regions of the
 * IADC Space Debris Mitigation Guidelines (IADC-02-01, Rev. 3, 2021, sec. 3.3.2): LEO is
 * entirely below 2,000 km; GEO is within 35,786 ± 200 km at up to 15 deg inclination.
 * HEO is eccentricity 0.25 or more (Kaksha's own threshold). MEO is everything else,
 * including near-circular orbits between the two regions.
 */
export function orbitClass(e: DerivedElements): OrbitClass {
  if (e.apogeeAltKm < LEO_MAX_ALT_KM) return 'LEO';
  if (
    Math.abs(e.perigeeAltKm - GEO_ALT_KM) <= GEO_BAND_KM &&
    Math.abs(e.apogeeAltKm - GEO_ALT_KM) <= GEO_BAND_KM &&
    e.inclinationDeg <= GEO_MAX_INCLINATION_DEG
  ) {
    return 'GEO';
  }
  if (e.eccentricity >= HEO_MIN_ECCENTRICITY) return 'HEO';
  return 'MEO';
}

export const ORBIT_CLASSES: readonly OrbitClass[] = ['LEO', 'MEO', 'GEO', 'HEO'];
