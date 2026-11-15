/**
 * Positions between two propagated snapshots (spec WEB-04: propagate at 5-10 Hz, draw at
 * 60 fps). A straight line between snapshots cuts inside the orbit; at 3600x playback the
 * snapshots of a LEO object are 6 minutes (about 23 deg of arc) apart and the chord sags by
 * over 100 km. Interpolating direction and radius separately (normalised lerp) follows the
 * arc instead; interpolate.test.ts measures what error remains.
 */
export function interpolatePositions(
  a: Float32Array,
  b: Float32Array,
  alpha: number,
  out: Float32Array,
): void {
  for (let i = 0; i < out.length; i += 3) {
    const ax = a[i] ?? Number.NaN;
    const ay = a[i + 1] ?? Number.NaN;
    const az = a[i + 2] ?? Number.NaN;
    const bx = b[i] ?? Number.NaN;
    const by = b[i + 1] ?? Number.NaN;
    const bz = b[i + 2] ?? Number.NaN;
    const x = ax + (bx - ax) * alpha;
    const y = ay + (by - ay) * alpha;
    const z = az + (bz - az) * alpha;
    const ra = Math.sqrt(ax * ax + ay * ay + az * az);
    const rb = Math.sqrt(bx * bx + by * by + bz * bz);
    const scale = (ra + (rb - ra) * alpha) / Math.sqrt(x * x + y * y + z * z);
    // NaN (an object SGP4 could not propagate at either end) stays NaN and is not drawn.
    out[i] = x * scale;
    out[i + 1] = y * scale;
    out[i + 2] = z * scale;
  }
}

/**
 * The snapshot pair to draw time `tMs` from, and where between them it falls. Outside the
 * pair (a jump in time) the nearer snapshot is drawn until a fresh one arrives.
 */
export function interpolationAlpha(tAMs: number, tBMs: number, tMs: number): number {
  if (tBMs === tAMs) return 1;
  return Math.min(1, Math.max(0, (tMs - tAMs) / (tBMs - tAMs)));
}
