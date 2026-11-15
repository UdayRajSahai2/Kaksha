/**
 * Screen-space picking (spec WEB-05): the nearest drawn point to the cursor within a radius.
 * One pass over a typed array of projected positions, never a raycast against meshes.
 */
export type ScreenPoints = {
  /** x, y in CSS pixels per object; NaN when the object is not drawn (hidden, behind Earth). */
  readonly xy: Float32Array;
};

export function pickNearest(
  points: ScreenPoints,
  x: number,
  y: number,
  maxDistancePx: number,
): number | null {
  let best: number | null = null;
  let bestD2 = maxDistancePx * maxDistancePx;
  for (let i = 0; i < points.xy.length / 2; i++) {
    const dx = (points.xy[i * 2] ?? Number.NaN) - x;
    const dy = (points.xy[i * 2 + 1] ?? Number.NaN) - y;
    const d2 = dx * dx + dy * dy;
    // NaN compares false, so undrawn objects are never picked.
    if (d2 <= bestD2) {
      bestD2 = d2;
      best = i;
    }
  }
  return best;
}

/**
 * Whether the segment from the camera to a point passes through a sphere at the origin
 * (the Earth hides the point). Positions in the same units as the radius.
 */
export function hiddenBySphere(
  camera: readonly [number, number, number],
  point: readonly [number, number, number],
  radius: number,
): boolean {
  const [cx, cy, cz] = camera;
  const dx = point[0] - cx;
  const dy = point[1] - cy;
  const dz = point[2] - cz;
  const a = dx * dx + dy * dy + dz * dz;
  const b = 2 * (cx * dx + cy * dy + cz * dz);
  const c = cx * cx + cy * cy + cz * cz - radius * radius;
  const disc = b * b - 4 * a * c;
  if (disc <= 0) return false;
  const s = Math.sqrt(disc);
  const t1 = (-b - s) / (2 * a);
  const t2 = (-b + s) / (2 * a);
  // Hidden when the sphere is entered strictly between the camera and the point.
  return (t1 > 0 && t1 < 1) || (t2 > 0 && t2 < 1 && t1 < 0);
}
