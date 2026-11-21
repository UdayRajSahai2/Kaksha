/**
 * Cubic Hermite interpolation of a state between two samples (spec BEY-02): the cubic that
 * matches both positions and both velocities. Exact for motion that is cubic in time; for
 * orbits, the error falls with the fourth power of the sample spacing.
 */
export type StateSample = {
  readonly tMs: number;
  readonly posKm: readonly [number, number, number];
  readonly velKmS: readonly [number, number, number];
};

/** Position and velocity at tMs, which must lie within [a.tMs, b.tMs]. */
export function hermite(a: StateSample, b: StateSample, tMs: number): StateSample {
  const hS = (b.tMs - a.tMs) / 1000;
  if (!(hS > 0) || tMs < a.tMs || tMs > b.tMs) throw new RangeError('time outside the sample interval');
  const s = (tMs - a.tMs) / 1000 / hS;
  const h00 = 2 * s ** 3 - 3 * s ** 2 + 1;
  const h10 = s ** 3 - 2 * s ** 2 + s;
  const h01 = -2 * s ** 3 + 3 * s ** 2;
  const h11 = s ** 3 - s ** 2;
  // Derivatives with respect to s; divide by h for per-second rates.
  const d00 = 6 * s ** 2 - 6 * s;
  const d10 = 3 * s ** 2 - 4 * s + 1;
  const d01 = -6 * s ** 2 + 6 * s;
  const d11 = 3 * s ** 2 - 2 * s;
  const pos = [0, 1, 2].map(
    (i) =>
      h00 * (a.posKm[i] ?? 0) +
      h10 * hS * (a.velKmS[i] ?? 0) +
      h01 * (b.posKm[i] ?? 0) +
      h11 * hS * (b.velKmS[i] ?? 0),
  ) as [number, number, number];
  const vel = [0, 1, 2].map(
    (i) =>
      (d00 * (a.posKm[i] ?? 0) + d01 * (b.posKm[i] ?? 0)) / hS +
      d10 * (a.velKmS[i] ?? 0) +
      d11 * (b.velKmS[i] ?? 0),
  ) as [number, number, number];
  return { tMs, posKm: pos, velKmS: vel };
}

/** Interpolates within a time-ordered list of samples; null outside their span. */
export function interpolateSamples(samples: readonly StateSample[], tMs: number): StateSample | null {
  const first = samples[0];
  const last = samples.at(-1);
  if (first === undefined || last === undefined || tMs < first.tMs || tMs > last.tMs) return null;
  let lo = 0;
  let hi = samples.length - 1;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if ((samples[mid]?.tMs ?? 0) <= tMs) lo = mid;
    else hi = mid;
  }
  const a = samples[lo] as StateSample;
  const b = samples[hi] as StateSample;
  return a.tMs === b.tMs ? a : hermite(a, b, tMs);
}

export type InterpolationError = { readonly posKm: number; readonly speedKmS: number };

/**
 * How far interpolation may be off near tMs, estimated from the samples themselves: each of
 * the two samples around tMs is left out in turn and interpolated from its neighbours, twice
 * the spacing apart, and compared with itself. The larger miss stands for the error at the
 * real spacing. Not a proven bound: against JPL Horizons' hourly states for 9 spacecraft at
 * their worst days (docs/validation/horizons-spacecraft.md) it was never smaller than the real
 * one-day error (1.5 to 8.4 times it where the error was large). Zero for motion that is cubic in time; large for an
 * orbiter whose orbit is shorter than the spacing, or across a close flyby or a burn.
 * Null outside the samples' span.
 */
export function interpolationError(samples: readonly StateSample[], tMs: number): InterpolationError | null {
  const first = samples[0];
  const last = samples.at(-1);
  if (first === undefined || last === undefined || tMs < first.tMs || tMs > last.tMs) return null;
  let lo = 0;
  let hi = samples.length - 1;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if ((samples[mid]?.tMs ?? 0) <= tMs) lo = mid;
    else hi = mid;
  }
  let posKm = 0;
  let speedKmS = 0;
  for (const i of [lo, hi]) {
    const before = samples[i - 1];
    const left = samples[i];
    const after = samples[i + 1];
    if (before === undefined || left === undefined || after === undefined) continue;
    const guess = hermite(before, after, left.tMs);
    posKm = Math.max(
      posKm,
      Math.hypot(
        guess.posKm[0] - left.posKm[0],
        guess.posKm[1] - left.posKm[1],
        guess.posKm[2] - left.posKm[2],
      ),
    );
    speedKmS = Math.max(speedKmS, Math.abs(Math.hypot(...guess.velKmS) - Math.hypot(...left.velKmS)));
  }
  return { posKm, speedKmS };
}
