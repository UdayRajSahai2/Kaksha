import { ecefToGeodetic, propagateTeme, satelliteFromTle, temeToEcef, utcMs, vec3 } from '@kaksha/astro';
import { describe, expect, it } from 'vitest';
import { czmlDocument } from './czml.ts';

// ISS (ZARYA), the common SGP4 example element set (epoch 2008-09-20 12:25:40 UTC).
const ISS = satelliteFromTle(
  '1 25544U 98067A   08264.51782528 -.00002182  00000-0 -11606-4 0  2927',
  '2 25544  51.6416 247.4627 0006703 130.5360 325.0288 15.72125391563537',
);
const FROM = ISS.epochUtcMs;

describe('czmlDocument', () => {
  const doc = czmlDocument(ISS, {
    noradId: 25544,
    name: 'ISS (ZARYA)',
    fromMs: FROM,
    hours: 2,
    stepS: 60,
    source: 'celestrak',
    epoch: '2008-09-20T12:25:40.104192Z',
  });
  const entity = doc[1] as { position: { cartesian: number[]; referenceFrame: string; epoch: string } };

  it('starts with the document packet, version 1.0, and a clock over the window', () => {
    expect(doc[0]).toMatchObject({ id: 'document', version: '1.0' });
    expect((doc[0] as { clock: { interval: string } }).clock.interval).toBe(
      `${new Date(FROM).toISOString()}/${new Date(FROM + 2 * 3_600_000).toISOString()}`,
    );
  });

  it('samples every 60 s in metres, Earth-fixed, matching SGP4 rotated by GMST', () => {
    const c = entity.position.cartesian;
    expect(entity.position.referenceFrame).toBe('FIXED');
    expect(c.length).toBe(4 * 121);
    const t = FROM + 30 * 60_000;
    const r = propagateTeme(ISS, utcMs(t));
    if (!r.ok) throw new Error('propagation failed');
    const ecef = temeToEcef(r.state.posTemeKm, r.state.velTemeKmS, utcMs(t)).posEcefKm;
    const i = 30 * 4;
    expect(c[i]).toBe(1800);
    expect(c[i + 1]).toBeCloseTo(ecef.x * 1000, 3);
    expect(c[i + 2]).toBeCloseTo(ecef.y * 1000, 3);
    expect(c[i + 3]).toBeCloseTo(ecef.z * 1000, 3);
    // Independent sanity check: about 350 km above the ellipsoid in 2008.
    const h = ecefToGeodetic(
      vec3((c[i + 1] ?? 0) / 1000, (c[i + 2] ?? 0) / 1000, (c[i + 3] ?? 0) / 1000),
    ).altKm;
    expect(h).toBeGreaterThan(300);
    expect(h).toBeLessThan(420);
  });

  it('carries the element set source and epoch in the description', () => {
    expect(JSON.stringify(doc[1])).toContain('celestrak element set of epoch 2008-09-20T12:25:40.104192Z');
  });
});
