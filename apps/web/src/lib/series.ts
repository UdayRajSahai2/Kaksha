/**
 * Turns an irregular history into chart columns that break at gaps (docs/CRAFT_REVIEW.md:
 * "charts handle gaps in data without drawing a false line across them"). A gap is a spacing
 * more than GAP_FACTOR times the typical (median) spacing; a null is inserted inside it.
 */
const GAP_FACTOR = 4;

export type Columns = { readonly timesS: number[]; readonly values: (number | null)[][] };

export function withGaps(timesMs: readonly number[], series: readonly (readonly number[])[]): Columns {
  const spacings = timesMs.slice(1).map((t, i) => t - (timesMs[i] ?? t));
  const sorted = [...spacings].sort((a, b) => a - b);
  const typical = sorted[Math.floor(sorted.length / 2)] ?? 0;
  const timesS: number[] = [];
  const values: (number | null)[][] = series.map(() => []);
  timesMs.forEach((t, i) => {
    const previous = timesMs[i - 1];
    if (previous !== undefined && typical > 0 && t - previous > GAP_FACTOR * typical) {
      timesS.push((previous + t) / 2 / 1000);
      for (const column of values) column.push(null);
    }
    timesS.push(t / 1000);
    series.forEach((s, k) => {
      values[k]?.push(s[i] ?? null);
    });
  });
  return { timesS, values };
}
