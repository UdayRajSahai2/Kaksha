/**
 * The sky from a station against Skyfield with JPL DE421 (spec SKY-01 to SKY-03). Reference
 * from notebooks/skyfield_crosscheck.py `sky`: apparent topocentric places without refraction,
 * at Bengaluru, Kiruna and Santiago, 12 instants from 2024 to 2028.
 *
 * Tolerances, fixed before the first run, are sums of what Kaksha is known to ignore:
 * - Bodies, 0.03 deg (108 arcsec): astronomy-engine's 60, aberration 20.5, UT1 - UTC 13.5.
 * - Star directions, 0.012 deg (43 arcsec): aberration 20.5, UT1 - UTC 13.5, frame 0.15.
 * - Moon's lit fraction, 0.002.
 * - Darkness, 30 s: the Sun series' 0.01 deg plus aberration and UT1 is about 0.02 deg, which
 *   at Kiruna, where the Sun crosses the threshold at a shallow angle, takes up to 25 s.
 */
import { describe, expect, it } from 'vitest';
import reference from './__fixtures__/skyfield/skyfield-sky.json' with { type: 'json' };
import type { SolarBody } from './celestial.ts';
import { bodyLookAngles, compassPoint, icrfToEnuRotation, moonPhase, nextNight } from './sky.ts';
import { utcMs } from './time.ts';
import { station } from './topocentric.ts';
import { deg, degToRad, km } from './units.ts';

type Place = { readonly latDeg: number; readonly lonDeg: number; readonly heightKm: number };
const siteOf = (p: Place) =>
  station({ latRad: degToRad(deg(p.latDeg)), lonRad: degToRad(deg(p.lonDeg)), altKm: km(p.heightKm) });
const enu = (azDeg: number, elDeg: number): [number, number, number] => {
  const az = degToRad(deg(azDeg));
  const el = degToRad(deg(elDeg));
  return [Math.cos(el) * Math.sin(az), Math.cos(el) * Math.cos(az), Math.sin(el)];
};
const separationDeg = (a: readonly number[], b: readonly number[]) =>
  (2 * Math.asin(Math.hypot(...a.map((v, i) => v - (b[i] ?? Number.NaN))) / 2) * 180) / Math.PI;

describe('sky places against Skyfield', () => {
  it('Sun, Moon and planets from the station, within 0.03 deg', () => {
    let worst = 0;
    let checked = 0;
    for (const p of reference.places) {
      if (!('body' in p) || p.body === undefined) continue;
      const l = bodyLookAngles(p.body as Exclude<SolarBody, 'Earth'>, siteOf(p), utcMs(p.tUtcMs));
      const ours = enu((l.azimuthRad * 180) / Math.PI, (l.elevationRad * 180) / Math.PI);
      worst = Math.max(worst, separationDeg(ours, enu(p.azimuthDeg, p.elevationDeg)));
      checked++;
    }
    expect(checked).toBe(180);
    expect(worst).toBeLessThan(0.03);
  });

  it('star directions, within 0.012 deg', () => {
    let worst = 0;
    let checked = 0;
    for (const p of reference.places) {
      if (!('raDeg' in p) || p.raDeg === undefined || p.decDeg === undefined) continue;
      const m = icrfToEnuRotation(siteOf(p), utcMs(p.tUtcMs));
      const ra = degToRad(deg(p.raDeg));
      const dec = degToRad(deg(p.decDeg));
      const s = [Math.cos(dec) * Math.cos(ra), Math.cos(dec) * Math.sin(ra), Math.sin(dec)] as const;
      const ours = m.map((r) => r[0] * s[0] + r[1] * s[1] + r[2] * s[2]);
      worst = Math.max(worst, separationDeg(ours, enu(p.azimuthDeg, p.elevationDeg)));
      checked++;
    }
    expect(checked).toBe(144);
    expect(worst).toBeLessThan(0.012);
  });

  it("the Moon's lit fraction, within 0.002", () => {
    for (const p of reference.moonPhases) {
      expect(Math.abs(moonPhase(utcMs(p.tUtcMs)).illuminated - p.illuminated)).toBeLessThan(0.002);
    }
  });

  it('nights start and end within 30 s, and are null when there is none', () => {
    let compared = 0;
    for (const w of reference.twilights) {
      const from = w.tUtcMs;
      const start = w.darkAtStart ? from : w.crossings.find((c) => c.kind === 'dark')?.tUtcMs;
      const end = w.crossings.find((c) => c.kind === 'light' && c.tUtcMs > (start ?? 0))?.tUtcMs;
      const night = nextNight(siteOf(w), utcMs(from));
      if (start === undefined || end === undefined) {
        expect(night, `${w.station} ${new Date(from).toISOString()}`).toBeNull();
        continue;
      }
      expect(Math.abs((night?.start ?? 0) - start)).toBeLessThan(30_000);
      expect(Math.abs((night?.end ?? 0) - end)).toBeLessThan(30_000);
      compared++;
    }
    expect(compared).toBeGreaterThan(20);
  });
});

describe('moonPhase', () => {
  // USNO phases of the Moon: first quarter 26 Jan 2026 04:47 UTC, full 1 Feb 2026 22:09 UTC.
  it('waxes to full Moon and wanes after it', () => {
    expect(moonPhase(utcMs(Date.UTC(2026, 0, 26, 4, 47)))).toMatchObject({ waxing: true });
    expect(moonPhase(utcMs(Date.UTC(2026, 0, 26, 4, 47))).illuminated).toBeCloseTo(0.5, 1);
    expect(moonPhase(utcMs(Date.UTC(2026, 1, 1, 22, 9))).illuminated).toBeGreaterThan(0.995);
    expect(moonPhase(utcMs(Date.UTC(2026, 1, 5))).waxing).toBe(false);
  });
});

describe('compassPoint', () => {
  it('names the nearest of 16 points, wrapping at north', () => {
    const at = (d: number) => compassPoint(degToRad(deg(d)));
    expect([at(0), at(359), at(90), at(202), at(236.3), at(-90)]).toEqual(['N', 'N', 'E', 'SSW', 'WSW', 'W']);
  });
});
