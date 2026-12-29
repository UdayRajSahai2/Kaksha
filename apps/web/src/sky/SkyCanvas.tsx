/**
 * The sky view's canvas: owns the look direction, dragging, zooming and the frame loop, and
 * redraws only when something moved. Places bodies and satellites for the shared view time.
 */
import {
  bodyLookAngles,
  icrfToEnuRotation,
  look as lookAt,
  moonPhase,
  type Sgp4Satellite,
  type Station,
  shadowMarginKm,
  sunPositionTemeKm,
  temeToEcef,
  utcMs,
  vec3,
} from '@kaksha/astro';
import { useEffect, useRef } from 'react';
import { tokenCss, tokenRgb } from '../lib/cssColor.ts';
import { prefersReducedMotion } from '../lib/motion.ts';
import { overhead } from '../lib/overhead.ts';
import { pickNearest } from '../lib/picking.ts';
import { simTimeMs, useKaksha } from '../state/store.ts';
import type { Catalogue } from '../workers/useCatalogue.ts';
import { drawSky, type SkyColors, type SkyFrame } from './drawSky.ts';
import { enuDirection, type Look, skyProjection } from './projection.ts';
import { loadStarField, type StarField } from './stars.ts';

const DEG = Math.PI / 180;
export const PLANETS = ['Mercury', 'Venus', 'Mars', 'Jupiter', 'Saturn'] as const;

/** Where to turn the view; a new object turns it again. */
export type SkyAim = { readonly azimuthRad: number; readonly elevationRad: number };
export type NamedSatellite = {
  readonly noradId: number;
  readonly name: string;
  readonly satellite: Sgp4Satellite;
};

type Props = {
  readonly site: Station;
  readonly catalogue: Catalogue | null;
  /** Satellites drawn with a name and the path of their next minutes. */
  readonly named: readonly NamedSatellite[];
  readonly aim: SkyAim;
  readonly showFigures: boolean;
  readonly showSatellites: boolean;
  readonly onPick: (index: number | null) => void;
};

const FOV = { min: 20 * DEG, start: 85 * DEG, max: 150 * DEG } as const;
/** The projection's horizon is a straight line at 0, so the view stays a little above it. */
const ELEVATION = { min: 3 * DEG, max: 89 * DEG } as const;
const TURN_MS = 900;
const PICK_RADIUS_PX = 10;
const CLICK_SLOP_PX = 4;
const KEY_STEP_RAD = 5 * DEG;
const TRAIL_MINUTES = 6;
const TRAIL_STEP_S = 15;

const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));

export function SkyCanvas({ site, catalogue, named, aim, showFigures, showSatellites, onPick }: Props) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const view = useRef<Look>({ ...aim, fovRad: FOV.start });
  const turn = useRef<{ from: Look; to: SkyAim; startMs: number } | null>(null);
  const dirty = useRef(true);
  const props = useRef({ site, catalogue, named, showFigures, showSatellites, onPick });
  props.current = { site, catalogue, named, showFigures, showSatellites, onPick };

  // biome-ignore lint/correctness/useExhaustiveDependencies: any changed input means a redraw; the loop reads them through the ref.
  useEffect(() => {
    dirty.current = true;
  }, [site, catalogue, named, showFigures, showSatellites]);

  useEffect(() => {
    const to = { azimuthRad: aim.azimuthRad, elevationRad: clamp(aim.elevationRad, 12 * DEG, 80 * DEG) };
    if (prefersReducedMotion()) view.current = { ...view.current, ...to };
    else turn.current = { from: view.current, to, startMs: performance.now() };
    dirty.current = true;
  }, [aim]);

  useEffect(() => {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext('2d');
    if (!canvas || !ctx) return;
    const token = (name: string) => tokenRgb(name, canvas);
    const colors: SkyColors = {
      day: token('--color-sky-day'),
      dayLow: token('--color-sky-day-low'),
      dusk: token('--color-sky-dusk'),
      duskLow: token('--color-sky-dusk-low'),
      night: token('--color-sky-night'),
      nightLow: token('--color-sky-night-low'),
      ground: token('--color-sky-ground'),
      ink: token('--color-ink'),
      muted: token('--color-muted'),
      accent: token('--color-accent'),
      satellite: token('--color-cool'),
      sun: token('--color-sky-sun'),
      moon: token('--color-globe-moon'),
    };
    const font = tokenCss('--font-body');
    let stars: StarField | null = null;
    let width = 0;
    let height = 0;
    let enu = new Float32Array(0);
    let index = new Uint32Array(0);
    let sunlit = new Uint8Array(0);
    let count = 0;
    let stopped = false;

    loadStarField().then(
      (s) => {
        stars = s;
        dirty.current = true;
      },
      // Without the star chunk the Sun, Moon, planets and satellites still draw.
      () => undefined,
    );

    const observer = new ResizeObserver(([entry]) => {
      width = Math.floor(entry?.contentRect.width ?? 0);
      height = Math.floor(entry?.contentRect.height ?? 0);
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width = width * dpr;
      canvas.height = height * dpr;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      dirty.current = true;
    });
    observer.observe(canvas);

    const placeSatellites = (tMs: number) => {
      const { catalogue: c, site: s } = props.current;
      const positions = c?.engine.latest?.posEcefKm;
      count = 0;
      if (positions === undefined) return;
      if (index.length * 3 !== positions.length) {
        enu = new Float32Array(positions.length);
        index = new Uint32Array(positions.length / 3);
        sunlit = new Uint8Array(positions.length / 3);
      }
      count = overhead(positions, s, enu, index);
      const t = utcMs(tMs);
      const sun = temeToEcef(sunPositionTemeKm(t), vec3(0, 0, 0), t).posEcefKm;
      for (let k = 0; k < count; k++) {
        const i = (index[k] ?? 0) * 3;
        const at = vec3<'ecef', 'km'>(positions[i] ?? 0, positions[i + 1] ?? 0, positions[i + 2] ?? 0);
        sunlit[k] = shadowMarginKm(at, sun) > 0 ? 1 : 0;
      }
    };

    const frameAt = (tMs: number): SkyFrame => {
      const { site: s, named: sats, showFigures: figures, showSatellites: satellites } = props.current;
      const t = utcMs(tMs);
      const selected = useKaksha.getState().selectedNoradId;
      const trails = sats.flatMap((n) => {
        const points: [number, number, number][] = [];
        for (let dt = 0; dt <= TRAIL_MINUTES * 60; dt += TRAIL_STEP_S) {
          const l = lookAt(n.satellite, s, utcMs(tMs + dt * 1000));
          if (l === null) return [];
          points.push(enuDirection(l.azimuthRad, l.elevationRad));
        }
        return [{ name: n.name, selected: n.noradId === selected, enu: points }];
      });
      return {
        look: view.current,
        widthPx: width,
        heightPx: height,
        stars,
        icrfToEnu: icrfToEnuRotation(s, t),
        sun: { name: 'Sun', ...bodyLookAngles('Sun', s, t) },
        moon: { name: 'Moon', ...bodyLookAngles('Moon', s, t), illuminated: moonPhase(t).illuminated },
        planets: PLANETS.map((name) => ({ name, ...bodyLookAngles(name, s, t) })).filter(
          (b) => b.elevationRad > 0,
        ),
        satellites: { count, enu, sunlit },
        trails,
        showFigures: figures,
        showSatellites: satellites,
        font,
      };
    };

    let drawnAt = Number.NaN;
    let raf = requestAnimationFrame(function loop() {
      if (stopped) return;
      const t = turn.current;
      if (t !== null) {
        const u = clamp((performance.now() - t.startMs) / TURN_MS, 0, 1);
        const e = u * u * (3 - 2 * u);
        const full = 2 * Math.PI;
        const dAz = ((((t.to.azimuthRad - t.from.azimuthRad + Math.PI) % full) + full) % full) - Math.PI;
        view.current = {
          ...view.current,
          azimuthRad: t.from.azimuthRad + dAz * e,
          elevationRad: t.from.elevationRad + (t.to.elevationRad - t.from.elevationRad) * e,
        };
        if (u === 1) turn.current = null;
        dirty.current = true;
      }
      const tMs = simTimeMs(useKaksha.getState(), Date.now());
      if ((dirty.current || tMs !== drawnAt) && width > 0) {
        placeSatellites(tMs);
        drawSky(ctx, frameAt(tMs), colors);
        drawnAt = tMs;
        dirty.current = false;
      }
      raf = requestAnimationFrame(loop);
    });

    // One finger or the mouse turns the view; two fingers zoom.
    const pointers = new Map<number, { x: number; y: number }>();
    let travelled = 0;
    const spread = () => {
      const [a, b] = [...pointers.values()];
      return a && b ? Math.hypot(a.x - b.x, a.y - b.y) : 0;
    };
    const zoom = (factor: number) => {
      view.current = { ...view.current, fovRad: clamp(view.current.fovRad * factor, FOV.min, FOV.max) };
      dirty.current = true;
    };
    const rotate = (dAzRad: number, dElRad: number) => {
      const v = view.current;
      turn.current = null;
      view.current = {
        ...v,
        azimuthRad: v.azimuthRad + dAzRad,
        elevationRad: clamp(v.elevationRad + dElRad, ELEVATION.min, ELEVATION.max),
      };
      dirty.current = true;
    };
    const onDown = (e: PointerEvent) => {
      pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      canvas.setPointerCapture(e.pointerId);
      if (pointers.size === 1) travelled = 0;
    };
    const onMove = (e: PointerEvent) => {
      const last = pointers.get(e.pointerId);
      if (last === undefined) return;
      const before = spread();
      pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      travelled += Math.hypot(e.clientX - last.x, e.clientY - last.y);
      if (pointers.size > 1) {
        const after = spread();
        if (before > 0 && after > 0) zoom(before / after);
        return;
      }
      const v = view.current;
      const perPx = v.fovRad / Math.max(1, height);
      // Near the zenith a sideways drag covers more azimuth.
      const wide = Math.max(0.25, Math.cos(v.elevationRad));
      rotate((-(e.clientX - last.x) * perPx) / wide, (e.clientY - last.y) * perPx);
    };
    const onUp = (e: PointerEvent) => {
      const single = pointers.size === 1;
      pointers.delete(e.pointerId);
      if (!single || travelled > CLICK_SLOP_PX || e.type === 'pointercancel') return;
      if (!props.current.showSatellites) return;
      const box = canvas.getBoundingClientRect();
      const p = skyProjection(view.current, width, height);
      const xy = new Float32Array(count * 2).fill(Number.NaN);
      for (let k = 0; k < count; k++) {
        const q = p.project(enu[k * 3] ?? 0, enu[k * 3 + 1] ?? 0, enu[k * 3 + 2] ?? 0);
        if (q !== null) xy.set(q, k * 2);
      }
      const k = pickNearest({ xy }, e.clientX - box.left, e.clientY - box.top, PICK_RADIUS_PX);
      props.current.onPick(k === null ? null : (index[k] ?? null));
    };
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      zoom(Math.exp(e.deltaY * 0.0012));
    };
    const onKey = (e: KeyboardEvent) => {
      const turns: Record<string, readonly [number, number]> = {
        ArrowLeft: [-KEY_STEP_RAD, 0],
        ArrowRight: [KEY_STEP_RAD, 0],
        ArrowUp: [0, KEY_STEP_RAD],
        ArrowDown: [0, -KEY_STEP_RAD],
      };
      const by = turns[e.key];
      if (by) rotate(...by);
      else if (e.key === '+' || e.key === '=') zoom(0.85);
      else if (e.key === '-') zoom(1 / 0.85);
      else return;
      // While the sky has focus its arrows look around; elsewhere they step time.
      e.preventDefault();
      e.stopPropagation();
    };
    canvas.addEventListener('pointerdown', onDown);
    canvas.addEventListener('pointermove', onMove);
    canvas.addEventListener('pointerup', onUp);
    canvas.addEventListener('pointercancel', onUp);
    canvas.addEventListener('wheel', onWheel, { passive: false });
    canvas.addEventListener('keydown', onKey);
    return () => {
      stopped = true;
      cancelAnimationFrame(raf);
      observer.disconnect();
      canvas.removeEventListener('pointerdown', onDown);
      canvas.removeEventListener('pointermove', onMove);
      canvas.removeEventListener('pointerup', onUp);
      canvas.removeEventListener('pointercancel', onUp);
      canvas.removeEventListener('wheel', onWheel);
      canvas.removeEventListener('keydown', onKey);
    };
  }, []);

  // A new snapshot moves the satellites even when the view time did not.
  useEffect(
    () =>
      catalogue?.engine.subscribe(() => {
        dirty.current = true;
      }),
    [catalogue],
  );

  return (
    <canvas
      ref={canvasRef}
      className="sky-canvas"
      tabIndex={0}
      aria-label="Your sky, looking up from the ground. Drag or use the arrow keys to look around, scroll or press plus and minus to zoom, click a satellite to name it. The lists beside it say the same in words."
    />
  );
}
