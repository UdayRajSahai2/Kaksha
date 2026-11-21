/**
 * The 2D map (spec WEB-07, MAP-06): every object's sub-satellite point from the same worker
 * snapshots the globe draws, so the two views cannot disagree, plus the selected object's
 * ground track. d3-geo equirectangular on canvas, Natural Earth land, no tile server.
 */
import { geoEquirectangular, geoGraticule, geoPath } from 'd3-geo';
import { useEffect, useRef, useState } from 'react';
import { feature } from 'topojson-client';
import type { GeometryCollection, Topology } from 'topojson-specification';
import landTopology from 'world-atlas/land-110m.json';
import { tokenCss } from '../lib/cssColor.ts';
import type { TrackPoint } from '../lib/groundTrack.ts';
import { pickNearest } from '../lib/picking.ts';
import type { Mode } from '../lib/useMode.ts';
import type { SnapshotEngine } from '../workers/engine.ts';

const topology = landTopology as unknown as Topology<{ land: GeometryCollection }>;
const land = feature(topology, topology.objects.land);
const graticule = geoGraticule().step([30, 30])();
const sphere = { type: 'Sphere' } as const;
const CLASS_TOKENS = ['--color-orbit-leo', '--color-orbit-meo', '--color-orbit-geo', '--color-orbit-heo'];
const PICK_RADIUS_PX = 8;

type Props = {
  readonly engine: SnapshotEngine;
  readonly classes: Uint8Array;
  readonly classMask: Uint8Array;
  readonly selectedIndex: number | null;
  readonly track: TrackPoint[][];
  readonly mode: Mode;
  readonly onPick: (index: number | null) => void;
};

export function CatalogueMap({ engine, classes, classMask, selectedIndex, track, mode, onPick }: Props) {
  const wrapRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [width, setWidth] = useState(0);
  const [tick, setTick] = useState(0);

  useEffect(() => {
    const wrap = wrapRef.current;
    if (!wrap) return;
    const observer = new ResizeObserver(([entry]) => setWidth(Math.floor(entry?.contentRect.width ?? 0)));
    observer.observe(wrap);
    return () => observer.disconnect();
  }, []);

  useEffect(() => engine.subscribe(() => setTick((n) => n + 1)), [engine]);

  // biome-ignore lint/correctness/useExhaustiveDependencies: tick (a new snapshot) and mode (new tokens) trigger a redraw without being read.
  useEffect(() => {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext('2d');
    const snapshot = engine.latest;
    if (!canvas || !ctx || width === 0) return;
    const height = Math.round(width / 2);
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = width * dpr;
    canvas.height = height * dpr;
    canvas.style.height = `${height}px`;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const projection = geoEquirectangular().fitSize([width, height], sphere);
    const path = geoPath(projection, ctx);

    ctx.fillStyle = tokenCss('--color-globe-space');
    ctx.fillRect(0, 0, width, height);
    ctx.beginPath();
    path(graticule);
    ctx.strokeStyle = tokenCss('--color-globe-grid');
    ctx.lineWidth = 0.5;
    ctx.stroke();
    ctx.beginPath();
    path(land);
    ctx.fillStyle = tokenCss('--color-globe-earth');
    ctx.fill();
    ctx.strokeStyle = tokenCss('--color-globe-coast');
    ctx.stroke();
    if (snapshot === null) return;

    const ll = snapshot.latLonDeg;
    CLASS_TOKENS.forEach((token, c) => {
      ctx.fillStyle = tokenCss(token);
      for (let i = 0; i < classes.length; i++) {
        if (classes[i] !== c || classMask[i] !== 1) continue;
        const p = projection([ll[i * 2 + 1] ?? Number.NaN, ll[i * 2] ?? Number.NaN]);
        if (p && Number.isFinite(p[0])) ctx.fillRect(p[0] - 1, p[1] - 1, 2, 2);
      }
    });

    if (track.length > 0) {
      ctx.beginPath();
      path({ type: 'MultiLineString', coordinates: track });
      ctx.strokeStyle = tokenCss('--color-accent');
      ctx.lineWidth = 1.5;
      ctx.stroke();
    }
    if (selectedIndex !== null) {
      const p = projection([ll[selectedIndex * 2 + 1] ?? Number.NaN, ll[selectedIndex * 2] ?? Number.NaN]);
      if (p && Number.isFinite(p[0])) {
        ctx.beginPath();
        ctx.arc(p[0], p[1], 6, 0, 2 * Math.PI);
        ctx.strokeStyle = tokenCss('--color-accent');
        ctx.lineWidth = 2;
        ctx.stroke();
      }
    }
  }, [engine, classes, classMask, selectedIndex, track, width, tick, mode]);

  const onClick = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const snapshot = engine.latest;
    if (!snapshot || width === 0) return;
    const box = e.currentTarget.getBoundingClientRect();
    const projection = geoEquirectangular().fitSize([width, Math.round(width / 2)], sphere);
    const xy = new Float32Array(classes.length * 2).fill(Number.NaN);
    for (let i = 0; i < classes.length; i++) {
      if (classMask[i] !== 1) continue;
      const p = projection([
        snapshot.latLonDeg[i * 2 + 1] ?? Number.NaN,
        snapshot.latLonDeg[i * 2] ?? Number.NaN,
      ]);
      if (p) xy.set(p, i * 2);
    }
    onPick(pickNearest({ xy }, e.clientX - box.left, e.clientY - box.top, PICK_RADIUS_PX));
  };

  return (
    <div ref={wrapRef} className="map-wrap">
      <canvas
        ref={canvasRef}
        onClick={onClick}
        aria-label="Map of sub-satellite points, equirectangular. Click a point to select it."
      />
    </div>
  );
}
