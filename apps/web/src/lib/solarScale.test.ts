import { describe, expect, it } from 'vitest';
import { scaledRadius, toScene } from './solarScale.ts';

const AU_KM = 149_597_870.7;

describe('solar-system display scale', () => {
  it('keeps true scale proportional, 1 unit per au', () => {
    expect(scaledRadius(5.2, 'true')).toBe(5.2);
  });

  it('pins Neptune at 30 units on the log scale and keeps the order of distances', () => {
    expect(scaledRadius(30, 'log')).toBeCloseTo(30, 12);
    let previous = 0;
    for (const r of [0.39, 0.72, 1, 1.52, 5.2, 9.5, 19.2, 30, 160]) {
      const s = scaledRadius(r, 'log');
      expect(s).toBeGreaterThan(previous);
      previous = s;
    }
    // Mercury is far more visible than at true scale.
    expect(scaledRadius(0.39, 'log')).toBeGreaterThan(5 * 0.39);
  });

  it('keeps every direction', () => {
    const v: [number, number, number] = [3 * AU_KM, -4 * AU_KM, 12 * AU_KM];
    const s = toScene(v, 'log');
    const r = Math.hypot(...s);
    expect(s[0] / r).toBeCloseTo(3 / 13, 12);
    expect(s[2] / r).toBeCloseTo(12 / 13, 12);
    expect(toScene([0, 0, 0], 'log')).toEqual([0, 0, 0]);
  });
});
