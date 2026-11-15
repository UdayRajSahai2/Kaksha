/**
 * Static atmospheric density profile for the decay estimator (spec HIST-04).
 *
 * Source: U.S. Standard Atmosphere, 1976 (NOAA, NASA, USAF; NASA-TM-X-74335,
 * NTRS 19770009539), Table I "Geometric Altitude, Metric Units", printed pages 68 to 73,
 * column rho (kg/m^3). Transcribed 15 November 2026 from the scanned report at the altitudes
 * below; each value is as printed (four significant figures).
 *
 * The 1976 model is one fixed atmosphere: exospheric temperature 1000 K, "moderate solar
 * activity". The real thermosphere varies with solar flux and geomagnetic activity by a factor
 * of several at 400 km. The decay estimator uses this table only for the SHAPE of density
 * against altitude; the level is fitted from each object's own observed decay
 * (packages/astro/src/decay.ts). Between nodes the density is interpolated exponentially
 * (linear in log density), which is how the thermosphere behaves between nearby heights.
 */
import { type Km, km } from './units.ts';

/** [geometric altitude km, mass density kg/m^3], ascending altitude. */
const USSA76_DENSITY_KG_M3: readonly (readonly [number, number])[] = [
  [110, 9.708e-8],
  [120, 2.222e-8],
  [130, 8.152e-9],
  [140, 3.831e-9],
  [150, 2.076e-9],
  [160, 1.233e-9],
  [170, 7.815e-10],
  [180, 5.194e-10],
  [190, 3.581e-10],
  [200, 2.541e-10],
  [210, 1.846e-10],
  [220, 1.367e-10],
  [230, 1.029e-10],
  [240, 7.858e-11],
  [250, 6.073e-11],
  [260, 4.742e-11],
  [270, 3.738e-11],
  [280, 2.971e-11],
  [290, 2.378e-11],
  [300, 1.916e-11],
  [320, 1.264e-11],
  [340, 8.503e-12],
  [360, 5.805e-12],
  [380, 4.013e-12],
  [400, 2.803e-12],
  [420, 1.975e-12],
  [440, 1.402e-12],
  [460, 1.002e-12],
  [480, 7.208e-13],
  [500, 5.215e-13],
  [550, 2.384e-13],
  [600, 1.137e-13],
  [650, 5.712e-14],
  [700, 3.07e-14],
  [750, 1.788e-14],
  [800, 1.136e-14],
  [850, 7.824e-15],
  [900, 5.759e-15],
  [950, 4.453e-15],
  [1000, 3.561e-15],
];

export const USSA76_MIN_ALT_KM: Km = km(110);
export const USSA76_MAX_ALT_KM: Km = km(1000);

/**
 * Mass density in kg/m^3 at a geometric altitude, from the 1976 standard atmosphere table.
 * Throws outside 110 to 1000 km: the table is not extrapolated.
 */
export function ussa76DensityKgM3(altKm: Km): number {
  if (!(altKm >= USSA76_MIN_ALT_KM && altKm <= USSA76_MAX_ALT_KM)) {
    throw new RangeError(`Altitude ${altKm} km is outside the 110-1000 km density table`);
  }
  let hi = 1;
  while (hi < USSA76_DENSITY_KG_M3.length - 1 && (USSA76_DENSITY_KG_M3[hi]?.[0] ?? 0) < altKm) hi++;
  const [h0, rho0] = USSA76_DENSITY_KG_M3[hi - 1] as readonly [number, number];
  const [h1, rho1] = USSA76_DENSITY_KG_M3[hi] as readonly [number, number];
  const f = (altKm - h0) / (h1 - h0);
  return Math.exp(Math.log(rho0) + f * (Math.log(rho1) - Math.log(rho0)));
}
