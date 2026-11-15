/**
 * Batch propagation for the globe and map (spec WEB-02), run inside Web Workers.
 * The same packages/astro functions as everywhere else: SGP4 to TEME, GMST rotation to
 * Earth-fixed, WGS-84 geodetic. Output goes into typed arrays, one slot per object:
 * - posEcefKm: x, y, z per object (Float32: about 0.5 m resolution at LEO, 4 m at GEO)
 * - latLonDeg: geodetic latitude, longitude per object
 * Objects SGP4 cannot load or propagate at this time get NaN, and are not drawn.
 */
import {
  derivedElements,
  ecefToGeodetic,
  ORBIT_CLASSES,
  type OrbitClass,
  orbitClass,
  propagateTeme,
  radToDeg,
  type Sgp4Satellite,
  satelliteFromOmm,
  temeToEcef,
  utcMs,
} from '@kaksha/astro';
import type { ElementSet } from '@kaksha/shared';
import { ommFromElementSet } from '@kaksha/shared';

/** Index into ORBIT_CLASSES, or UNLOADABLE for an element set SGP4 rejected. */
export const UNLOADABLE = 255;

export type Catalog = {
  readonly satellites: readonly (Sgp4Satellite | null)[];
  readonly classes: Uint8Array;
};

export function loadCatalog(elements: readonly ElementSet[]): Catalog {
  const classes = new Uint8Array(elements.length);
  const satellites = elements.map((e, i) => {
    try {
      const satellite = satelliteFromOmm(ommFromElementSet(e));
      classes[i] = ORBIT_CLASSES.indexOf(orbitClass(derivedElements(satellite)));
      return satellite;
    } catch (error) {
      if (!(error instanceof RangeError)) throw error;
      classes[i] = UNLOADABLE;
      return null;
    }
  });
  return { satellites, classes };
}

export function classOf(index: number): OrbitClass | null {
  return ORBIT_CLASSES[index] ?? null;
}

export function propagateInto(
  catalog: Catalog,
  tUtcMs: number,
  posEcefKm: Float32Array,
  latLonDeg: Float32Array,
): void {
  const t = utcMs(tUtcMs);
  catalog.satellites.forEach((satellite, i) => {
    const result = satellite === null ? null : propagateTeme(satellite, t);
    if (result === null || !result.ok) {
      posEcefKm.fill(Number.NaN, i * 3, i * 3 + 3);
      latLonDeg.fill(Number.NaN, i * 2, i * 2 + 2);
      return;
    }
    const { posEcefKm: p } = temeToEcef(result.state.posTemeKm, result.state.velTemeKmS, t);
    posEcefKm[i * 3] = p.x;
    posEcefKm[i * 3 + 1] = p.y;
    posEcefKm[i * 3 + 2] = p.z;
    const g = ecefToGeodetic(p);
    latLonDeg[i * 2] = radToDeg(g.latRad);
    latLonDeg[i * 2 + 1] = radToDeg(g.lonRad);
  });
}
