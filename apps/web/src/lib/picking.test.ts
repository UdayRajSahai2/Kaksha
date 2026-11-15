import { describe, expect, it } from 'vitest';
import { hiddenBySphere, pickNearest } from './picking.ts';

describe('pickNearest', () => {
  const points = { xy: new Float32Array([10, 10, 50, 50, Number.NaN, Number.NaN, 12, 11]) };

  it('picks the closest point within the radius', () => expect(pickNearest(points, 13, 11, 8)).toBe(3));
  it('picks nothing outside the radius', () => expect(pickNearest(points, 200, 200, 8)).toBeNull());
  it('never picks an undrawn (NaN) point', () => {
    expect(pickNearest({ xy: new Float32Array([Number.NaN, Number.NaN]) }, 0, 0, 1e9)).toBeNull();
  });
});

describe('hiddenBySphere (Earth radius 1, camera on +x at 5)', () => {
  const camera = [5, 0, 0] as const;
  it('a point on the far side is hidden', () => expect(hiddenBySphere(camera, [-1.2, 0, 0], 1)).toBe(true));
  it('a point on the near side is visible', () => expect(hiddenBySphere(camera, [1.2, 0, 0], 1)).toBe(false));
  it('a point beside the Earth is visible', () => expect(hiddenBySphere(camera, [0, 1.5, 0], 1)).toBe(false));
  it('a point just past the limb is hidden', () =>
    expect(hiddenBySphere(camera, [-0.5, 0.95, 0], 1)).toBe(true));
});
