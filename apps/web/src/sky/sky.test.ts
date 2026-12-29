import { deg, degToRad, km, lookAngles, station, vec3 } from '@kaksha/astro';
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { overhead } from '../lib/overhead.ts';
import raw from './bright-stars.json';
import { enuDirection, skyProjection } from './projection.ts';
import { starField } from './stars.ts';

const RAD = Math.PI / 180;
const look = { azimuthRad: 135 * RAD, elevationRad: 30 * RAD, fovRad: 80 * RAD };

describe('skyProjection', () => {
  const p = skyProjection(look, 1000, 600);
  const at = (azDeg: number, elDeg: number) => p.project(...enuDirection(azDeg * RAD, elDeg * RAD));

  it('puts the look direction at the centre, and half the field of view at the top edge', () => {
    expect(at(135, 30)?.[0]).toBeCloseTo(500, 6);
    expect(at(135, 30)?.[1]).toBeCloseTo(300, 6);
    expect(at(135, 70)?.[1]).toBeCloseTo(0, 6);
  });

  it('is the view from the ground: facing south-east, south is to the right and east to the left', () => {
    expect(at(180, 30)?.[0]).toBeGreaterThan(500);
    expect(at(90, 30)?.[0]).toBeLessThan(500);
    expect(at(135, 50)?.[1]).toBeLessThan(300);
  });

  it('draws the horizon as the circle it reports, and the sky inside it', () => {
    const { cx, cy, radius } = p.horizon;
    fc.assert(
      fc.property(fc.double({ min: 0, max: 360, noNaN: true }), (az) => {
        const onHorizon = at(az, 0);
        if (onHorizon) expect(Math.hypot(onHorizon[0] - cx, onHorizon[1] - cy)).toBeCloseTo(radius, 4);
        const above = at(az, 10);
        if (above) expect(Math.hypot(above[0] - cx, above[1] - cy)).toBeLessThan(radius);
      }),
    );
  });

  it('hides what is behind the viewer', () => {
    expect(at(315, -30)).toBeNull();
  });
});

describe('overhead', () => {
  it('agrees with lookAngles, and skips objects below the horizon or without a position', () => {
    const site = station({ latRad: degToRad(deg(12.97)), lonRad: degToRad(deg(77.59)), altKm: km(0.92) });
    const up = vec3<'ecef', 'km'>(1500, 6900, 1800);
    const positions = new Float32Array([up.x, up.y, up.z, -up.x, -up.y, -up.z, Number.NaN, Number.NaN, 0]);
    const enu = new Float32Array(9);
    const index = new Uint32Array(3);
    expect(overhead(positions, site, enu, index)).toBe(1);
    expect(index[0]).toBe(0);
    const l = lookAngles(site, { posEcefKm: up, velEcefKmS: vec3(0, 0, 0) });
    const expected = enuDirection(l.azimuthRad, l.elevationRad);
    expected.forEach((v, k) => {
      expect(enu[k]).toBeCloseTo(v, 5);
    });
  });
});

describe('bright stars', () => {
  const stars = starField(raw);
  const byName = new Map([...stars.names].map(([i, name]) => [name, i]));
  const separationDeg = (a: string, b: string) => {
    const [i = -1, j = -1] = [byName.get(a), byName.get(b)];
    let dot = 0;
    for (let k = 0; k < 3; k++) dot += (stars.dirIcrf[i * 3 + k] ?? 0) * (stars.dirIcrf[j * 3 + k] ?? 0);
    return Math.acos(dot) / RAD;
  };

  it('holds 2,887 unit vectors, brightest first, starting with Sirius', () => {
    expect(stars.count).toBe(2887);
    expect(stars.names.get(0)).toBe('Sirius');
    for (let i = 0; i < stars.count; i++) {
      expect(Math.hypot(...stars.dirIcrf.subarray(i * 3, i * 3 + 3))).toBeCloseTo(1, 5);
      if (i > 0) expect(stars.mag[i]).toBeGreaterThanOrEqual(stars.mag[i - 1] ?? 0);
    }
  });

  // ICRS positions from SIMBAD: Betelgeuse 88.7929 +7.4071, Rigel 78.6345 -8.2016, Polaris 37.9546 +89.2641.
  it('places known stars: Betelgeuse to Rigel 18.6 deg, Polaris 0.7 deg from the pole', () => {
    expect(separationDeg('Betelgeuse', 'Rigel')).toBeCloseTo(18.6, 1);
    const polaris = byName.get('Polaris') ?? -1;
    expect(90 - Math.asin(stars.dirIcrf[polaris * 3 + 2] ?? 0) / RAD).toBeCloseTo(0.74, 1);
  });

  it('draws figures only between stars it holds', () => {
    for (const f of stars.figures)
      for (const i of f.lines.flat()) expect(i, f.name).toBeLessThan(stars.count);
  });
});
