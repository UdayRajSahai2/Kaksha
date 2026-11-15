/**
 * CZML export (spec API-04): one satellite's predicted path as a CZML document Cesium can load.
 *
 * Source: Cesium's CZML guide (github.com/AnalyticalGraphicsInc/czml-writer/wiki): a document
 * packet first ("id": "document", "version": "1.0"), then entity packets; a sampled position
 * is `cartesian: [t0, x0, y0, z0, t1, ...]` in metres with t in seconds from `epoch`; the
 * FIXED reference frame is Earth-fixed.
 *
 * Positions are SGP4 (TEME) rotated to Earth-fixed by GMST, as everywhere in Kaksha. Cesium's
 * FIXED is ITRF; Kaksha's Earth-fixed frame ignores polar motion (PEF), up to about 15 m
 * apart at the surface (docs/known-limits.md).
 */
import { propagateTeme, type Sgp4Satellite, temeToEcef, utcMs } from '@kaksha/astro';

export type CzmlPacket = Record<string, unknown>;

export type CzmlOptions = {
  readonly noradId: number;
  readonly name: string;
  readonly fromMs: number;
  readonly hours: number;
  readonly stepS: number;
  /** For the description: where the element set came from and when. */
  readonly source: string;
  readonly epoch: string;
};

const iso = (ms: number) => new Date(ms).toISOString();

export function czmlDocument(satellite: Sgp4Satellite, o: CzmlOptions): CzmlPacket[] {
  const toMs = o.fromMs + o.hours * 3_600_000;
  const cartesian: number[] = [];
  let firstMs = Number.NaN;
  let lastMs = Number.NaN;
  for (let t = o.fromMs; t <= toMs; t += o.stepS * 1000) {
    const r = propagateTeme(satellite, utcMs(t));
    if (!r.ok) continue;
    const { posEcefKm } = temeToEcef(r.state.posTemeKm, r.state.velTemeKmS, utcMs(t));
    if (Number.isNaN(firstMs)) firstMs = t;
    lastMs = t;
    cartesian.push((t - o.fromMs) / 1000, posEcefKm.x * 1000, posEcefKm.y * 1000, posEcefKm.z * 1000);
  }
  const interval = `${iso(o.fromMs)}/${iso(toMs)}`;
  const document: CzmlPacket = {
    id: 'document',
    name: `Kaksha: ${o.name}`,
    version: '1.0',
    clock: {
      interval,
      currentTime: iso(o.fromMs),
      multiplier: 60,
      range: 'LOOP_STOP',
      step: 'SYSTEM_CLOCK_MULTIPLIER',
    },
  };
  if (Number.isNaN(firstMs)) return [document];
  return [
    document,
    {
      id: `satellite/${o.noradId}`,
      name: o.name,
      availability: `${iso(firstMs)}/${iso(lastMs)}`,
      description:
        `<p>Catalogue ${o.noradId}. Predicted with SGP4 from the ${o.source} element set of epoch ${o.epoch} (UTC), ` +
        'rotated to Earth-fixed by GMST without polar motion. Screening grade, not for operational use. Exported by Kaksha.</p>',
      position: {
        epoch: iso(o.fromMs),
        referenceFrame: 'FIXED',
        interpolationAlgorithm: 'LAGRANGE',
        interpolationDegree: 5,
        cartesian,
      },
      point: { pixelSize: 6, color: { rgba: [230, 170, 40, 255] } },
      path: {
        width: 1,
        leadTime: 0,
        trailTime: 5400,
        resolution: o.stepS,
        material: { solidColor: { color: { rgba: [230, 170, 40, 160] } } },
      },
      label: { text: o.name, font: '12px sans-serif', pixelOffset: { cartesian2: [10, 0] } },
    },
  ];
}
