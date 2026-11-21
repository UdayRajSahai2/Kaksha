/**
 * React wrapper around GlobeScene. Owns the canvas, the animation loop and click picking;
 * reads simulation time from the store each frame without re-rendering React.
 */
import { useEffect, useRef, useState } from 'react';
import { tokenRgb } from '../lib/cssColor.ts';
import type { Mode } from '../lib/useMode.ts';
import { simTimeMs, useKaksha } from '../state/store.ts';
import type { SnapshotEngine } from '../workers/engine.ts';
import { coastlineEcefKm } from './coastline.ts';
import { GlobeScene } from './GlobeScene.ts';

export type FrameStats = { readonly frameCpuMs: number; readonly fps: number };

type Props = {
  readonly engine: SnapshotEngine;
  readonly classes: Uint8Array;
  readonly classMask: Uint8Array;
  readonly selectedIndex: number | null;
  readonly orbitLine: Float32Array | null;
  /** 95th percentile position error of the selected object at the view time, km (HIST-05). */
  readonly uncertaintyKm: number | null;
  readonly mode: Mode;
  readonly onPick: (index: number | null) => void;
  readonly onStats: (stats: FrameStats) => void;
};

/** A click that moved less than this is a pick; more is a drag of the camera. */
const CLICK_SLOP_PX = 4;
const STATS_INTERVAL_MS = 500;

export function Globe({
  engine,
  classes,
  classMask,
  selectedIndex,
  orbitLine,
  uncertaintyKm,
  mode,
  onPick,
  onStats,
}: Props) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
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
    const frame = () => {
      const started = performance.now();
      const state = useKaksha.getState();
      if (state.playing || positionsStale.current) {
        if (engine.positionsAt(simTimeMs(state, Date.now()), scratch)) scene.setPositions(scratch);
        positionsStale.current = false;
      }
      if (scene.renderIfDirty()) {
        frames++;
        cpuMs += performance.now() - started;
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

  // biome-ignore lint/correctness/useExhaustiveDependencies: mode is not read here, but switching it changes the CSS tokens the scene reads.
  useEffect(() => {
    sceneRef.current?.setColors({
      space: tokenRgb('--color-globe-space'),
      earth: tokenRgb('--color-globe-earth'),
      coast: tokenRgb('--color-globe-coast'),
      grid: tokenRgb('--color-globe-grid'),
      selected: tokenRgb('--color-accent'),
      classes: ['--color-orbit-leo', '--color-orbit-meo', '--color-orbit-geo', '--color-orbit-heo'].map(
        tokenRgb,
      ),
    });
  }, [mode, engine, classes]);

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
        <p>This browser could not start WebGL. The map below shows the same positions.</p>
      </div>
    );
  }
  return (
    <canvas
      ref={canvasRef}
      className="globe-canvas"
      aria-label="3D globe of satellite positions. Drag to rotate, scroll to zoom, click a point to select it."
    />
  );
}
