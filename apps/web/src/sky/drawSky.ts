/**
 * Draws one frame of the sky view (spec SKY-01 to SKY-03) on a 2D canvas: the sky's light from
 * the Sun's true elevation, catalogue stars and constellation figures, the Moon with its real
 * phase and tilt, the planets, and every satellite above the horizon. Positions arrive computed;
 * this file only chooses how they look.
 */
import { compassPoint, type Rad, type Rotation } from '@kaksha/astro';
import type { Rgb } from '../globe/GlobeScene.ts';
import { enuDirection, type Look, type SkyProjection, skyProjection } from './projection.ts';
import { type StarField, starRgb } from './stars.ts';

export type SkyColors = Record<
  | 'day'
  | 'dayLow'
  | 'dusk'
  | 'duskLow'
  | 'night'
  | 'nightLow'
  | 'ground'
  | 'ink'
  | 'muted'
  | 'accent'
  | 'satellite'
  | 'sun'
  | 'moon',
  Rgb
>;

export type SkyBody = {
  readonly name: string;
  readonly azimuthRad: number;
  readonly elevationRad: number;
};

export type SkyTrail = {
  readonly name: string;
  readonly selected: boolean;
  /** East, north, up unit vectors along the next minutes; the first is the position now. */
  readonly enu: readonly (readonly [number, number, number])[];
};

export type SkyFrame = {
  readonly look: Look;
  readonly widthPx: number;
  readonly heightPx: number;
  readonly stars: StarField | null;
  readonly icrfToEnu: Rotation;
  readonly sun: SkyBody;
  readonly moon: SkyBody & { readonly illuminated: number };
  readonly planets: readonly SkyBody[];
  readonly satellites: { readonly count: number; readonly enu: Float32Array; readonly sunlit: Uint8Array };
  readonly trails: readonly SkyTrail[];
  readonly showFigures: boolean;
  readonly showSatellites: boolean;
  readonly font: string;
};

const DEG = Math.PI / 180;
/** Angular radius of the Sun and Moon as drawn, at least this many pixels: both are 0.27 deg in truth. */
const DISC_MIN_PX = 11;
const DISC_RADIUS_RAD = 0.27 * DEG;

const css = (c: Rgb, alpha = 1) =>
  `rgb(${Math.round(c[0] * 255)} ${Math.round(c[1] * 255)} ${Math.round(c[2] * 255)} / ${alpha})`;
const mix = (a: Rgb, b: Rgb, t: number): Rgb => [
  a[0] + (b[0] - a[0]) * t,
  a[1] + (b[1] - a[1]) * t,
  a[2] + (b[2] - a[2]) * t,
];
const ramp = (x: number, from: number, to: number) => Math.max(0, Math.min(1, (x - from) / (to - from)));

/**
 * How much the stars show, 0 to 1, from the Sun's elevation: none while it is up, all once it is
 * 12 deg down (the end of nautical twilight, when the horizon itself is lost at sea).
 */
export function starVisibility(sunElevationRad: number): number {
  return 1 - ramp(sunElevationRad / DEG, -12, -2);
}

function skyLight(c: SkyColors, sunElevationRad: number): { high: Rgb; low: Rgb } {
  const el = sunElevationRad / DEG;
  if (el > -4) {
    const t = ramp(el, -4, 8);
    return { high: mix(c.dusk, c.day, t), low: mix(c.duskLow, c.dayLow, t) };
  }
  const t = ramp(el, -16, -4);
  return { high: mix(c.night, c.dusk, t), low: mix(c.nightLow, c.duskLow, t) };
}

export function drawSky(ctx: CanvasRenderingContext2D, frame: SkyFrame, c: SkyColors): void {
  const { widthPx: w, heightPx: h, look } = frame;
  const p = skyProjection(look, w, h);
  const starlight = starVisibility(frame.sun.elevationRad);
  const light = skyLight(c, frame.sun.elevationRad);

  ctx.fillStyle = css(c.ground);
  ctx.fillRect(0, 0, w, h);
  ctx.save();
  ctx.beginPath();
  ctx.arc(p.horizon.cx, p.horizon.cy, p.horizon.radius, 0, 2 * Math.PI);
  ctx.clip();
  const horizonY = p.horizon.cy + p.horizon.radius;
  const g = ctx.createLinearGradient(0, horizonY - p.pxPerRad * 1.1, 0, horizonY);
  g.addColorStop(0, css(light.high));
  g.addColorStop(1, css(light.low));
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, w, h);

  if (frame.stars !== null && starlight > 0) drawStars(ctx, frame, frame.stars, p, c, starlight);
  if (frame.showSatellites) drawSatellites(ctx, frame, p, c);
  ctx.textBaseline = 'middle';
  for (const planet of frame.planets) {
    const at = project(p, planet);
    if (at === null) continue;
    const alpha = Math.max(0.25, starlight);
    ctx.fillStyle = css(c.ink, alpha);
    ctx.beginPath();
    ctx.arc(at[0], at[1], 3.5, 0, 2 * Math.PI);
    ctx.fill();
    label(ctx, planet.name, at[0] + 9, at[1], css(c.ink, alpha), `600 13px ${frame.font}`);
  }
  drawSun(ctx, frame, p, c);
  drawMoon(ctx, frame, p, c, light.high);
  ctx.restore();
  drawHorizon(ctx, frame, p, c);
}

const project = (p: SkyProjection, b: SkyBody) => p.project(...enuDirection(b.azimuthRad, b.elevationRad));

function label(
  ctx: CanvasRenderingContext2D,
  text: string,
  x: number,
  y: number,
  color: string,
  font: string,
) {
  ctx.font = font;
  ctx.fillStyle = color;
  ctx.fillText(text, x, y);
}

function drawStars(
  ctx: CanvasRenderingContext2D,
  frame: SkyFrame,
  stars: StarField,
  p: SkyProjection,
  c: SkyColors,
  visibility: number,
): void {
  const [e, n, u] = frame.icrfToEnu;
  const at = (i: number) => {
    const x = stars.dirIcrf[i * 3] ?? 0;
    const y = stars.dirIcrf[i * 3 + 1] ?? 0;
    const z = stars.dirIcrf[i * 3 + 2] ?? 0;
    const up = u[0] * x + u[1] * y + u[2] * z;
    if (up < 0) return null;
    return p.project(e[0] * x + e[1] * y + e[2] * z, n[0] * x + n[1] * y + n[2] * z, up);
  };

  if (frame.showFigures) {
    ctx.strokeStyle = css(c.muted, 0.42 * visibility);
    ctx.lineWidth = 1;
    for (const figure of frame.stars?.figures ?? []) {
      let sumX = 0;
      let sumY = 0;
      let points = 0;
      ctx.beginPath();
      for (const line of figure.lines) {
        let previous: readonly [number, number] | null = null;
        for (const i of line) {
          const q = at(i);
          if (q !== null) {
            if (previous !== null) {
              ctx.moveTo(previous[0], previous[1]);
              ctx.lineTo(q[0], q[1]);
            }
            sumX += q[0];
            sumY += q[1];
            points++;
          }
          previous = q;
        }
      }
      ctx.stroke();
      if (points >= 3) {
        ctx.textAlign = 'center';
        label(
          ctx,
          figure.name,
          sumX / points,
          sumY / points,
          css(c.muted, 0.75 * visibility),
          `500 12px ${frame.font}`,
        );
        ctx.textAlign = 'left';
      }
    }
  }

  for (let i = 0; i < stars.count; i++) {
    const q = at(i);
    if (q === null || q[0] < -9 || q[1] < -9 || q[0] > frame.widthPx + 9 || q[1] > frame.heightPx + 9)
      continue;
    const mag = stars.mag[i] ?? 6;
    // Brighter stars come out first at dusk.
    const alpha = Math.min(1, Math.max(0, visibility * 1.6 - Math.max(0, mag) * 0.12)) * (mag < 2 ? 1 : 0.85);
    if (alpha <= 0) continue;
    ctx.fillStyle = css(starRgb(stars.bv[i] ?? 0), alpha);
    ctx.beginPath();
    ctx.arc(q[0], q[1], Math.max(0.55, 2.7 - 0.42 * mag), 0, 2 * Math.PI);
    ctx.fill();
    const name = stars.names.get(i);
    if (name !== undefined)
      label(ctx, name, q[0] + 7, q[1], css(c.muted, visibility), `400 12px ${frame.font}`);
  }
}

function drawSatellites(
  ctx: CanvasRenderingContext2D,
  frame: SkyFrame,
  p: SkyProjection,
  c: SkyColors,
): void {
  const { count, enu, sunlit } = frame.satellites;
  for (let k = 0; k < count; k++) {
    const q = p.project(enu[k * 3] ?? 0, enu[k * 3 + 1] ?? 0, enu[k * 3 + 2] ?? 0);
    if (q === null) continue;
    // Sunlit ones are solid, those in the Earth's shadow fainter and smaller: not colour alone.
    const lit = sunlit[k] === 1;
    const s = lit ? 2.2 : 1.4;
    ctx.fillStyle = css(c.satellite, lit ? 0.9 : 0.4);
    ctx.fillRect(q[0] - s / 2, q[1] - s / 2, s, s);
  }
  for (const trail of frame.trails) {
    const points = trail.enu.map((v) => (v[2] > 0 ? p.project(...v) : null));
    const color = css(trail.selected ? c.accent : c.satellite);
    ctx.strokeStyle = color;
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    let drawing = false;
    for (const q of points) {
      if (q === null) drawing = false;
      else if (drawing) ctx.lineTo(q[0], q[1]);
      else {
        ctx.moveTo(q[0], q[1]);
        drawing = true;
      }
    }
    ctx.stroke();
    const now = points[0];
    if (now) {
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(now[0], now[1], 6, 0, 2 * Math.PI);
      ctx.stroke();
      label(ctx, trail.name, now[0] + 12, now[1], color, `600 13px ${frame.font}`);
    }
  }
}

function drawSun(ctx: CanvasRenderingContext2D, frame: SkyFrame, p: SkyProjection, c: SkyColors): void {
  const at = project(p, frame.sun);
  if (at === null) return;
  const r = Math.max(DISC_MIN_PX, DISC_RADIUS_RAD * p.pxPerRad);
  const glare = ctx.createRadialGradient(at[0], at[1], r, at[0], at[1], r * 9);
  glare.addColorStop(0, css(c.sun, 0.55));
  glare.addColorStop(1, css(c.sun, 0));
  ctx.fillStyle = glare;
  ctx.fillRect(at[0] - r * 9, at[1] - r * 9, r * 18, r * 18);
  ctx.fillStyle = css(c.sun);
  ctx.beginPath();
  ctx.arc(at[0], at[1], r, 0, 2 * Math.PI);
  ctx.fill();
  label(ctx, 'Sun', at[0] + r + 7, at[1], css(c.ink), `600 13px ${frame.font}`);
}

/** The Moon's disc with its lit fraction, the bright side turned toward the Sun as it is in the sky. */
function drawMoon(
  ctx: CanvasRenderingContext2D,
  frame: SkyFrame,
  p: SkyProjection,
  c: SkyColors,
  sky: Rgb,
): void {
  const m = enuDirection(frame.moon.azimuthRad, frame.moon.elevationRad);
  const at = p.project(...m);
  if (at === null) return;
  const s = enuDirection(frame.sun.azimuthRad, frame.sun.elevationRad);
  // A small step from the Moon along the great circle toward the Sun gives the lit side on screen.
  const step = m.map((v, i) => v + 0.02 * ((s[i] ?? 0) - v)) as [number, number, number];
  const norm = Math.hypot(...step);
  const toward = p.project(step[0] / norm, step[1] / norm, step[2] / norm) ?? at;
  const r = Math.max(DISC_MIN_PX, DISC_RADIUS_RAD * p.pxPerRad);
  ctx.save();
  ctx.translate(at[0], at[1]);
  ctx.rotate(Math.atan2(toward[1] - at[1], toward[0] - at[0]));
  ctx.fillStyle = css(mix(sky, c.moon, 0.16));
  ctx.beginPath();
  ctx.arc(0, 0, r, 0, 2 * Math.PI);
  ctx.fill();
  // Lit half-disc toward +x, closed by the terminator: an ellipse of half-width r(1 - 2k).
  const k = frame.moon.illuminated;
  ctx.fillStyle = css(c.moon);
  ctx.beginPath();
  ctx.arc(0, 0, r, -Math.PI / 2, Math.PI / 2);
  ctx.ellipse(0, 0, Math.abs(1 - 2 * k) * r, r, 0, Math.PI / 2, -Math.PI / 2, k < 0.5);
  ctx.fill();
  ctx.restore();
  label(ctx, 'Moon', at[0] + r + 7, at[1], css(c.ink), `600 13px ${frame.font}`);
}

function drawHorizon(ctx: CanvasRenderingContext2D, frame: SkyFrame, p: SkyProjection, c: SkyColors): void {
  ctx.strokeStyle = css(c.muted, 0.5);
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.arc(p.horizon.cx, p.horizon.cy, p.horizon.radius, 0, 2 * Math.PI);
  ctx.stroke();
  ctx.textAlign = 'center';
  for (let az = 0; az < 360; az += 22.5) {
    const at = p.project(...enuDirection(az * DEG, 0));
    if (at === null) continue;
    const main = az % 90 === 0;
    if (!main && az % 45 !== 0) {
      ctx.fillStyle = css(c.muted, 0.6);
      ctx.fillRect(at[0] - 0.5, at[1], 1, 6);
      continue;
    }
    label(
      ctx,
      compassPoint((az * DEG) as Rad),
      at[0],
      at[1] + 18,
      css(main ? c.ink : c.muted),
      `${main ? 600 : 500} ${main ? 15 : 12}px ${frame.font}`,
    );
  }
  ctx.textAlign = 'left';
}
