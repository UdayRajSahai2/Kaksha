import { describe, expect, it } from 'vitest';
import { withGaps } from './series.ts';

const H = 3_600_000;

describe('withGaps', () => {
  it('passes regular data through, in seconds', () => {
    expect(withGaps([0, H, 2 * H], [[1, 2, 3]])).toEqual({ timesS: [0, 3600, 7200], values: [[1, 2, 3]] });
  });

  it('inserts one null inside a gap longer than 4 typical spacings, in every series', () => {
    const out = withGaps(
      [0, H, 2 * H, 3 * H, 20 * H],
      [
        [1, 2, 3, 4, 5],
        [9, 8, 7, 6, 5],
      ],
    );
    expect(out.timesS).toEqual([0, 3600, 7200, 10_800, 41_400, 72_000]);
    expect(out.values).toEqual([
      [1, 2, 3, 4, null, 5],
      [9, 8, 7, 6, null, 5],
    ]);
  });

  it('handles empty and single-point histories', () => {
    expect(withGaps([], [[]])).toEqual({ timesS: [], values: [[]] });
    expect(withGaps([H], [[7]])).toEqual({ timesS: [3600], values: [[7]] });
  });
});
