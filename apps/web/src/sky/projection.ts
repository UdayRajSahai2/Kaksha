/**
 * The camera of the sky view (spec SKY-01): a stereographic projection of the station's sky,
 * looking toward one azimuth and elevation. Stereographic keeps shapes, so constellations look
 * right anywhere in a wide view, and the horizon is a circle.
 */
export type Look = { readonly azimuthRad: number; readonly elevationRad: number; readonly fovRad: number };
export type Point = readonly [number, number];

/** Unit vector east, north, up of an azimuth (from north, through east) and elevation. */
export function enuDirection(azimuthRad: number, elevationRad: number): [number, number, number] {
  const c = Math.cos(elevationRad);
  return [c * Math.sin(azimuthRad), c * Math.cos(azimuthRad), Math.sin(elevationRad)];
}

export type SkyProjection = {
  /** Canvas pixels of an east, north, up unit vector; null when it is behind the viewer. */
  readonly project: (east: number, north: number, up: number) => Point | null;
  /** The horizon: everything inside this circle is sky. */
  readonly horizon: { readonly cx: number; readonly cy: number; readonly radius: number };
  readonly pxPerRad: number;
};

/** `fovRad` spans the canvas height. The look elevation must be above 0, or the horizon is a line. */
export function skyProjection(look: Look, widthPx: number, heightPx: number): SkyProjection {
  const { azimuthRad: a, elevationRad: h } = look;
  const f = enuDirection(a, h);
  const r = [Math.cos(a), -Math.sin(a), 0] as const;
  const u = [-Math.sin(h) * Math.sin(a), -Math.sin(h) * Math.cos(a), Math.cos(h)] as const;
  const scale = heightPx / 2 / (2 * Math.tan(look.fovRad / 4));
  const cx = widthPx / 2;
  const cy = heightPx / 2;
  // Where the horizon crosses the vertical through the view: ahead (below) and behind (above).
  const below = 2 * scale * Math.tan(h / 2);
  const above = 2 * scale * Math.tan((Math.PI - h) / 2);
  return {
    project: (e, n, up) => {
      const z = f[0] * e + f[1] * n + f[2] * up;
      if (z < -0.5) return null;
      const k = (2 * scale) / (1 + z);
      return [cx + k * (r[0] * e + r[1] * n), cy - k * (u[0] * e + u[1] * n + u[2] * up)];
    },
    horizon: { cx, cy: cy + (below - above) / 2, radius: (below + above) / 2 },
    pxPerRad: scale,
  };
}
