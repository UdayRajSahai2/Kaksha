/**
 * Square screen bins for the Industry map's zoomed-out view (spec MAP-02). The map uses the
 * Equal Earth projection, which is equal-area, so square cells on screen cover equal areas of
 * the Earth's surface at a given zoom and their counts compare fairly.
 */

export type BinGrid = {
  readonly cols: number;
  readonly rows: number;
  readonly cellPx: number;
  /** Objects per cell, row by row from the top left. */
  readonly counts: Uint32Array;
  readonly max: number;
};

/**
 * Counts points per cell. `xy` holds x, y screen pixels per object; NaN, or a point outside
 * the width and height, is not counted.
 */
export function binPoints(xy: Float32Array, widthPx: number, heightPx: number, cellPx: number): BinGrid {
  const cols = Math.max(1, Math.ceil(widthPx / cellPx));
  const rows = Math.max(1, Math.ceil(heightPx / cellPx));
  const counts = new Uint32Array(cols * rows);
  let max = 0;
  for (let i = 0; i + 1 < xy.length; i += 2) {
    const x = xy[i] ?? Number.NaN;
    const y = xy[i + 1] ?? Number.NaN;
    if (!(x >= 0 && x < widthPx && y >= 0 && y < heightPx)) continue;
    const cell = Math.floor(y / cellPx) * cols + Math.floor(x / cellPx);
    const n = (counts[cell] ?? 0) + 1;
    counts[cell] = n;
    if (n > max) max = n;
  }
  return { cols, rows, cellPx, counts, max };
}

/** Fill strength 0 to 1 for a count: linear, so a cell twice as dark holds about twice as many. */
export function binStrength(count: number, max: number): number {
  return max <= 0 || count <= 0 ? 0 : count / max;
}
