/**
 * Which catalogue objects stand above a station's horizon (spec SKY-01), from the worker
 * snapshot the globe draws. Works straight on the snapshot's typed array: about 33,000 objects,
 * most rejected by one dot product.
 */
import type { Station } from '@kaksha/astro';

/**
 * Writes east, north, up unit vectors for every object above the horizon into `outEnu` and its
 * index into `outIndex`; returns how many. Elevation is geometric, the asin of up.
 */
export function overhead(
  posEcefKm: Float32Array,
  site: Station,
  outEnu: Float32Array,
  outIndex: Uint32Array,
): number {
  const { x: sx, y: sy, z: sz } = site.posEcefKm;
  const { east: e, north: n, up: u } = site;
  let count = 0;
  for (let i = 0; i * 3 < posEcefKm.length; i++) {
    const dx = (posEcefKm[i * 3] ?? Number.NaN) - sx;
    const dy = (posEcefKm[i * 3 + 1] ?? Number.NaN) - sy;
    const dz = (posEcefKm[i * 3 + 2] ?? Number.NaN) - sz;
    const up = u[0] * dx + u[1] * dy + u[2] * dz;
    // Also false for NaN: an object SGP4 could not place.
    if (!(up > 0)) continue;
    const range = Math.hypot(dx, dy, dz);
    outEnu[count * 3] = (e[0] * dx + e[1] * dy + e[2] * dz) / range;
    outEnu[count * 3 + 1] = (n[0] * dx + n[1] * dy + n[2] * dz) / range;
    outEnu[count * 3 + 2] = up / range;
    outIndex[count] = i;
    count++;
  }
  return count;
}
