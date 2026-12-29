import { deg, degToRad, km, type Pass, rad, seconds, station, utcMs } from '@kaksha/astro';
import { describe, expect, it } from 'vitest';
import { passLight, passSentence } from './passStory.ts';

const equator = station({ latRad: degToRad(deg(0)), lonRad: degToRad(deg(0)), altKm: km(0) });

function pass(iso: string, visible = false): Pass {
  const t = Date.parse(iso);
  const at = (offsetMs: number, az: number, el: number) => ({
    t: utcMs(t + offsetMs),
    azimuthRad: rad((az * Math.PI) / 180),
    elevationRad: rad((el * Math.PI) / 180),
  });
  return {
    rise: at(-180_000, 225, 10),
    culmination: at(0, 315, 45),
    set: at(180_000, 45, 10),
    clippedByWindow: false,
    durationS: seconds(360),
    visible,
  };
}

describe('passLight', () => {
  // At 0° E on the equinox the Sun is overhead near 12:00 UTC and under foot near 00:00.
  it('blames daylight at noon and the shadow at midnight', () => {
    expect(passLight(pass('2026-03-20T12:00:00Z'), equator)).toBe('daylight');
    expect(passLight(pass('2026-03-20T00:00:00Z'), equator)).toBe('shadow');
  });
  it('keeps the visibility the pass was computed with', () => {
    expect(passLight(pass('2026-03-20T18:30:00Z', true), equator)).toBe('visible');
  });
});

describe('passSentence', () => {
  it('says where from, where to, how long and how high', () => {
    expect(passSentence(pass('2026-03-20T00:00:00Z'), 'shadow')).toMatch(
      /^It crosses from SW to NE in 6 minutes, about halfway up at its highest \(45°\)\. It is in the Earth’s shadow/,
    );
  });
});
