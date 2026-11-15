/**
 * Natural Earth land outlines (1:110m, via world-atlas, public domain) as line segments on
 * the WGS-84 ellipsoid, km, Earth-fixed: pairs of x y z vertices for THREE.LineSegments.
 */
import { deg, degToRad, geodeticToEcef, km } from '@kaksha/astro';
import { feature } from 'topojson-client';
import type { GeometryCollection, Topology } from 'topojson-specification';
import landTopology from 'world-atlas/land-110m.json';

/** Drawn 2 km above the ellipsoid so the outline does not flicker against the surface. */
const LIFT_KM = km(2);

export function coastlineEcefKm(): Float32Array {
  const topology = landTopology as unknown as Topology<{ land: GeometryCollection }>;
  const land = feature(topology, topology.objects.land);
  const rings: number[][][] = [];
  for (const f of land.features) {
    const g = f.geometry;
    if (g.type === 'Polygon') rings.push(...g.coordinates);
    else if (g.type === 'MultiPolygon') for (const polygon of g.coordinates) rings.push(...polygon);
  }
  const segments: number[] = [];
  for (const ring of rings) {
    for (let i = 0; i + 1 < ring.length; i++) {
      for (const [lonDeg = 0, latDeg = 0] of [ring[i] ?? [], ring[i + 1] ?? []]) {
        const p = geodeticToEcef({
          latRad: degToRad(deg(latDeg)),
          lonRad: degToRad(deg(lonDeg)),
          altKm: LIFT_KM,
        });
        segments.push(p.x, p.y, p.z);
      }
    }
  }
  return new Float32Array(segments);
}
