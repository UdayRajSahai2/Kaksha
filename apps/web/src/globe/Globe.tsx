/**
 * React wrapper around GlobeScene. Owns the canvas, the animation loop and click picking;
 * reads simulation time from the store each frame without re-rendering React.
 */
import { useEffect, useRef, useState } from 'react';
import { tokenRgb } from '../lib/cssColor.ts';
import { prefersReducedMotion } from '../lib/motion.ts';
import { loadStarField } from '../sky/stars.ts';
import { simTimeMs, useKaksha } from '../state/store.ts';
import type { SnapshotEngine } from '../workers/engine.ts';
import { coastlineEcefKm } from './coastline.ts';
import { GlobeScene, type Rgb } from './GlobeScene.ts';

export type FrameStats = { readonly frameCpuMs: number; readonly fps: number };

/** A camera move: look down on this Earth-fixed direction from a distance in thousand km. */
export type Focus = {
  readonly ecef: Rgb;
  readonly distanceUnits: number;
  /** Keep at least this much either side of the Earth in view, thousand km. */
  readonly halfWidthUnits?: number;
  readonly jump?: boolean;
};

type Props = {
  readonly engine: SnapshotEngine;
  readonly classes: Uint8Array;
  readonly classMask: Uint8Array;
  readonly selectedIndex: number | null;
  readonly orbitLine: Float32Array | null;
  /** 95th percentile position error of the selected object at the view time, km (HIST-05). */
  readonly uncertaintyKm: number | null;
  /** The visitor's station, Earth-fixed km. */
  readonly stationEcefKm: Rgb;
  /** A new object here moves the camera there. */
  readonly focus: Focus | null;
  readonly onPick: (index: number | null) => void;
  readonly onStats: (stats: FrameStats) => void;
};

/** A click that moved less than this is a pick; more is a drag of the camera. */
const CLICK_SLOP_PX = 4;
const STATS_INTERVAL_MS = 500;
/** Sunlight, stars and the Moon move when the view time does: 2 s is 30 arcseconds of turning. */
const SKY_REFRESH_SIM_MS = 2000;
const FLIGHT_MS = 1600;
/** Past this share of the width the Moon's name goes to its left, so a narrow screen keeps it whole. */
const LABEL_FLIP_X = 0.8;

export function Globe({
  engine,
  classes,
  classMask,
  selectedIndex,
  orbitLine,
  uncertaintyKm,
  stationEcefKm,
  focus,
  onPick,
  onStats,
}: Props) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const moonRef = useRef<HTMLSpanElement>(null);
  const sceneRef = useRef<GlobeScene | null>(null);
  const positionsStale = useRef(true);
  const [failed, setFailed] = useState(false);
  const callbacks = useRef({ onPick, onStats });
  callbacks.current = { onPick, onStats };

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    let scene: GlobeScene;
    try {
      scene = new GlobeScene(canvas, coastlineEcefKm());
    } catch {
      setFailed(true);
      return;
    }
    sceneRef.current = scene;
    scene.setCatalogue(classes);
    // Tokens read from the canvas: the stage is always night, whatever the page's mode.
    const token = (name: string) => tokenRgb(name, canvas);
    scene.setColors({
      space: token('--color-globe-space'),
      earth: token('--color-globe-earth'),
      coast: token('--color-globe-coast'),
      air: token('--color-globe-air'),
      moon: token('--color-globe-moon'),
      station: token('--color-ink'),
      grid: token('--color-globe-grid'),
      selected: token('--color-accent'),
      classes: ['--color-orbit-leo', '--color-orbit-meo', '--color-orbit-geo', '--color-orbit-heo'].map(
        token,
      ),
    });
    // Both arrive after the first frame; without them the plain Earth stays, and says nothing false.
    scene.loadImagery('/textures/earth-day.jpg', '/textures/earth-night.jpg').catch(() => undefined);
    loadStarField().then(
      (stars) => scene.setStars(stars),
      () => undefined,
    );

    const resize = new ResizeObserver(([entry]) => {
      const box = entry?.contentRect;
      if (box) scene.resize(Math.floor(box.width), Math.floor(box.height));
    });
    resize.observe(canvas);
    const unsubscribe = engine.subscribe(() => {
      positionsStale.current = true;
    });

    const scratch = new Float32Array(classes.length * 3);
    let frames = 0;
    let cpuMs = 0;
    let windowStart = performance.now();
    let raf = 0;
    let skyAt = Number.NaN;
    const frame = () => {
      const started = performance.now();
      const state = useKaksha.getState();
      const simMs = simTimeMs(state, Date.now());
      if (!(Math.abs(simMs - skyAt) < SKY_REFRESH_SIM_MS)) {
        scene.setTime(simMs);
        skyAt = simMs;
      }
      if (state.playing || positionsStale.current) {
        if (engine.positionsAt(simMs, scratch)) scene.setPositions(scratch);
        positionsStale.current = false;
      }
      if (scene.renderIfDirty()) {
        frames++;
        cpuMs += performance.now() - started;
        const moon = scene.moonOnCanvas();
        const label = moonRef.current;
        if (label) {
          label.hidden = moon === null;
          if (moon) {
            label.style.left = `${moon.x * 100}%`;
            label.style.top = `${moon.y * 100}%`;
            label.dataset.side = moon.x > LABEL_FLIP_X ? 'left' : 'right';
          }
        }
      }
      const now = performance.now();
      if (now - windowStart >= STATS_INTERVAL_MS && frames > 0) {
        callbacks.current.onStats({ frameCpuMs: cpuMs / frames, fps: (frames * 1000) / (now - windowStart) });
        frames = 0;
        cpuMs = 0;
        windowStart = now;
      }
      raf = requestAnimationFrame(frame);
    };
    raf = requestAnimationFrame(frame);

    let down: { x: number; y: number } | null = null;
    const onDown = (e: PointerEvent) => {
      down = { x: e.clientX, y: e.clientY };
    };
    const onUp = (e: PointerEvent) => {
      if (!down || Math.hypot(e.clientX - down.x, e.clientY - down.y) > CLICK_SLOP_PX) return;
      const box = canvas.getBoundingClientRect();
      callbacks.current.onPick(scene.pick(e.clientX - box.left, e.clientY - box.top, box.width, box.height));
    };
    canvas.addEventListener('pointerdown', onDown);
    canvas.addEventListener('pointerup', onUp);

    return () => {
      cancelAnimationFrame(raf);
      canvas.removeEventListener('pointerdown', onDown);
      canvas.removeEventListener('pointerup', onUp);
      unsubscribe();
      resize.disconnect();
      scene.dispose();
      sceneRef.current = null;
    };
  }, [engine, classes]);

  // biome-ignore lint/correctness/useExhaustiveDependencies: engine and classes rebuild the scene, which then needs the station again.
  useEffect(() => {
    sceneRef.current?.setStation(stationEcefKm);
  }, [stationEcefKm, engine, classes]);

  // biome-ignore lint/correctness/useExhaustiveDependencies: as above, for the camera.
  useEffect(() => {
    if (focus === null) return;
    const still = focus.jump === true || prefersReducedMotion();
    sceneRef.current?.flyTo(focus.ecef, focus.distanceUnits, still ? 0 : FLIGHT_MS, focus.halfWidthUnits);
  }, [focus, engine, classes]);

  useEffect(() => {
    sceneRef.current?.setClassVisibility(classMask);
    positionsStale.current = true;
  }, [classMask]);

  useEffect(() => {
    sceneRef.current?.setSelected(selectedIndex);
    positionsStale.current = true;
  }, [selectedIndex]);

  useEffect(() => {
    sceneRef.current?.setOrbitLine(orbitLine);
  }, [orbitLine]);

  useEffect(() => {
    sceneRef.current?.setUncertaintyKm(uncertaintyKm);
  }, [uncertaintyKm]);

  if (failed) {
    return (
      <div className="state">
        <p className="state__title">The 3D globe needs WebGL</p>
        <p>This browser could not start WebGL. The map further down shows the same positions.</p>
      </div>
    );
  }
  return (
    <div className="globe-wrap">
      <canvas
        ref={canvasRef}
        className="globe-canvas"
        aria-label="3D globe of satellite positions, with the sunlit and night sides of the Earth. Drag to rotate, scroll to zoom, click a point to select it."
      />
      <span ref={moonRef} className="globe-label" hidden>
        Moon
      </span>
    </div>
  );
}
