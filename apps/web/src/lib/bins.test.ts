import { describe, expect, it } from 'vitest';
import { binPoints, binStrength } from './bins.ts';

describe('binPoints', () => {
  it('counts points per square cell, row by row', () => {
    const xy = new Float32Array([1, 1, 2, 3, 15, 1, 1, 15]);
    const grid = binPoints(xy, 20, 20, 10);
    expect([grid.cols, grid.rows]).toEqual([2, 2]);
    expect([...grid.counts]).toEqual([2, 1, 1, 0]);
    expect(grid.max).toBe(2);
  });

  it('skips NaN and points outside the canvas', () => {
    const xy = new Float32Array([Number.NaN, 1, -1, 5, 5, 20, 5, 5]);
    const grid = binPoints(xy, 20, 20, 10);
    expect([...grid.counts]).toEqual([1, 0, 0, 0]);
  });

  it('keeps a partial last row and column', () => {
    const grid = binPoints(new Float32Array([24, 14]), 25, 15, 10);
    expect([grid.cols, grid.rows]).toEqual([3, 2]);
    expect(grid.counts[5]).toBe(1);
  });
});

describe('binStrength', () => {
  it('is 0 for an empty cell and 1 for the fullest, linear in between', () => {
    expect(binStrength(0, 100)).toBe(0);
    expect(binStrength(100, 100)).toBe(1);
    expect(binStrength(25, 100)).toBeCloseTo(0.25, 12);
    expect(binStrength(3, 0)).toBe(0);
  });
});
