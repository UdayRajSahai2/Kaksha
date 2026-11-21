/**
 * The Industry map (spec MAP-02, MAP-06): where catalogued objects are over the Earth at the
 * view time, on an Equal Earth projection with Natural Earth outlines, drawn with d3-geo on a
 * canvas (no tile server). Zoomed out and unfiltered it shows density bins, which compare
 * fairly because the projection is equal-area; zoomed in, or with any filter, it shows points.
 * Positions are the same worker snapshots the globe draws. Launch sites (MAP-03) are triangles
 * on top: filled when a launch in the upcoming list uses the site, hollow otherwise. A click
 * (not a drag) picks the nearest site triangle, else, when points are drawn, the nearest object
 * (spec MAP-05); the tables give the same panels by keyboard.
 */
import { geoEqualEarth, geoGraticule, geoPath } from 'd3-geo';
import { useEffect, useMemo, useRef, useState } from 'react';
import { feature, mesh } from 'topojson-client';
import type { GeometryCollection, Topology } from 'topojson-specification';
import countriesTopology from 'world-atlas/countries-110m.json';
import { Icon } from '../components/Icon.tsx';
import { binPoints, binStrength } from '../lib/bins.ts';
import { tokenCss } from '../lib/cssColor.ts';
import type { Mode } from '../lib/useMode.ts';
import type { SnapshotEngine } from '../workers/engine.ts';

const topology = countriesTopology as unknown as Topology<{
  countries: GeometryCollection;
  land: GeometryCollection;
}>;
const land = feature(topology, topology.objects.land);
const borders = mesh(topology, topology.objects.countries, (a, b) => a !== b);
const graticule = geoGraticule().step([30, 30])();
const sphere = { type: 'Sphere' } as const;

/** Bin cell, CSS pixels; about 2° of longitude at the equator on a 1,000 px wide map. */
const CELL_PX = 8;
/** At this zoom or more the map draws points instead of bins. */
const POINTS_FROM_ZOOM = 2;
const MIN_ZOOM = 1;
const MAX_ZOOM = 16;
const STEP_ZOOM = 1.6;

export type MapSite = {
  readonly id: number;
  readonly latDeg: number;
  readonly lonDeg: number;
  readonly upcoming: boolean;
};
export type MapPick =
  | { readonly kind: 'site'; readonly id: number }
  | { readonly kind: 'object'; readonly index: number };
/** Half the width of a site triangle, CSS pixels. */
const SITE_PX = 5;
/** A click within this of a site or a point picks it, CSS pixels. */
const PICK_SITE_PX = 10;
const PICK_POINT_PX = 6;
/** A pointer that moved less than this between down and up clicked rather than dragged. */
const CLICK_SLOP_PX = 4;

type View = { readonly k: number; readonly x: number; readonly y: number };
const HOME: View = { k: 1, x: 0, y: 0 };

type Props = {
  readonly engine: SnapshotEngine;
  /** 1 for each object (element-set index) the filters keep. */
  readonly mask: Uint8Array;
  /** True when any filter is set: the map then draws points at every zoom. */
  readonly filtered: boolean;
  readonly mode: Mode;
  readonly onBinMax: (max: number | null) => void;
  readonly sites: readonly MapSite[];
  readonly onPick: (pick: MapPick) => void;
};

/** Keeps the map covering the canvas: no panning past its edges. */
function clampView(v: View, w: number, h: number): View {
  const k = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, v.k));
  return { k, x: Math.min(0, Math.max(w - w * k, v.x)), y: Math.min(0, Math.max(h - h * k, v.y)) };
}

function zoomAbout(v: View, factor: number, cx: number, cy: number, w: number, h: number): View {
  const k = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, v.k * factor));
  const r = k / v.k;
  return clampView({ k, x: cx - (cx - v.x) * r, y: cy - (cy - v.y) * r }, w, h);
}

/** The nearest of n screen points within maxPx of (x, y), or -1. */
export function nearest(xy: Float32Array, x: number, y: number, maxPx: number): number {
  let best = -1;
  let bestD2 = maxPx * maxPx;
  for (let i = 0; i < xy.length / 2; i++) {
    const dx = (xy[i * 2] ?? Number.NaN) - x;
    const dy = (xy[i * 2 + 1] ?? Number.NaN) - y;
    const d2 = dx * dx + dy * dy;
    if (d2 <= bestD2) {
      best = i;
      bestD2 = d2;
    }
  }
  return best;
}

export function IndustryMap({ engine, mask, filtered, mode, onBinMax, sites, onPick }: Props) {
  const wrapRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [width, setWidth] = useState(0);
  const [tick, setTick] = useState(0);
  const [view, setView] = useState<View>(HOME);
  const drag = useRef<{ x: number; y: number; view: View } | null>(null);
  /** Screen positions last drawn: objects (NaN when hidden or binned) and sites. */
  const drawn = useRef<{ objects: Float32Array | null; sites: Float32Array }>({
    objects: null,
    sites: new Float32Array(0),
  });

  useEffect(() => {
    const wrap = wrapRef.current;
    if (!wrap) return;
    const observer = new ResizeObserver(([entry]) => setWidth(Math.floor(entry?.contentRect.width ?? 0)));
    observer.observe(wrap);
    return () => observer.disconnect();
  }, []);
  useEffect(() => engine.subscribe(() => setTick((n) => n + 1)), [engine]);

  const frame = useMemo(() => {
    const projection = geoEqualEarth().fitWidth(width || 1, sphere);
    const height = Math.ceil(geoPath(projection).bounds(sphere)[1][1]);
    return { projection, height };
  }, [width]);

  // Ctrl or Cmd + wheel zooms about the cursor; a plain wheel keeps scrolling the page.
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const onWheel = (e: WheelEvent) => {
      if (!(e.ctrlKey || e.metaKey)) return;
      e.preventDefault();
      const box = canvas.getBoundingClientRect();
      const factor = Math.exp(-e.deltaY * 0.002);
      setView((v) => zoomAbout(v, factor, e.clientX - box.left, e.clientY - box.top, width, frame.height));
    };
    canvas.addEventListener('wheel', onWheel, { passive: false });
    return () => canvas.removeEventListener('wheel', onWheel);
  }, [width, frame.height]);

  const binned = !filtered && view.k < POINTS_FROM_ZOOM;

  // biome-ignore lint/correctness/useExhaustiveDependencies: tick (a new snapshot) and mode (new tokens) trigger a redraw without being read.
  useEffect(() => {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext('2d');
    const snapshot = engine.latest;
    if (!canvas || !ctx || width === 0) return;
    const { projection, height } = frame;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = width * dpr;
    canvas.height = height * dpr;
    canvas.style.height = `${height}px`;

    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, width, height);
    ctx.setTransform(dpr * view.k, 0, 0, dpr * view.k, dpr * view.x, dpr * view.y);
    const path = geoPath(projection, ctx);
    const hair = 1 / view.k;
    ctx.beginPath();
    path(sphere);
    ctx.fillStyle = tokenCss('--color-globe-space');
    ctx.fill();
    ctx.beginPath();
    path(graticule);
    ctx.strokeStyle = tokenCss('--color-globe-grid');
    ctx.lineWidth = 0.75 * hair;
    ctx.stroke();
    ctx.beginPath();
    path(land);
    ctx.fillStyle = tokenCss('--color-globe-earth');
    ctx.fill();
    ctx.beginPath();
    path(borders);
    ctx.strokeStyle = tokenCss('--color-globe-grid');
    ctx.lineWidth = 0.75 * hair;
    ctx.stroke();
    ctx.beginPath();
    path(land);
    ctx.strokeStyle = tokenCss('--color-globe-coast');
    ctx.lineWidth = 0.75 * hair;
    ctx.stroke();
    ctx.beginPath();
    path(sphere);
    ctx.strokeStyle = tokenCss('--color-rule');
    ctx.lineWidth = hair;
    ctx.stroke();
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    const siteXy = new Float32Array(sites.length * 2).fill(Number.NaN);
    drawn.current = { objects: null, sites: siteXy };
    const drawSites = () => {
      ctx.lineWidth = 1.25;
      ctx.strokeStyle = tokenCss('--color-ink');
      ctx.fillStyle = tokenCss('--color-ink');
      sites.forEach((s, j) => {
        const p = projection([s.lonDeg, s.latDeg]);
        if (!p) return;
        const x = p[0] * view.k + view.x;
        const y = p[1] * view.k + view.y;
        siteXy[j * 2] = x;
        siteXy[j * 2 + 1] = y;
        ctx.beginPath();
        ctx.moveTo(x, y - SITE_PX);
        ctx.lineTo(x + SITE_PX, y + SITE_PX * 0.75);
        ctx.lineTo(x - SITE_PX, y + SITE_PX * 0.75);
        ctx.closePath();
        if (s.upcoming) ctx.fill();
        ctx.stroke();
      });
    };

    if (snapshot === null) {
      drawSites();
      onBinMax(null);
      return;
    }
    const ll = snapshot.latLonDeg;
    const n = Math.min(mask.length, ll.length / 2);
    const xy = new Float32Array(n * 2).fill(Number.NaN);
    for (let i = 0; i < n; i++) {
      if (mask[i] !== 1) continue;
      const p = projection([ll[i * 2 + 1] ?? Number.NaN, ll[i * 2] ?? Number.NaN]);
      if (p && Number.isFinite(p[0])) {
        xy[i * 2] = p[0] * view.k + view.x;
        xy[i * 2 + 1] = p[1] * view.k + view.y;
      }
    }

    if (binned) {
      const grid = binPoints(xy, width, height, CELL_PX);
      // Cells are clipped to the Earth's outline, so the edge cells do not square it off.
      ctx.save();
      ctx.beginPath();
      geoPath(projection, ctx)(sphere);
      ctx.clip();
      ctx.fillStyle = tokenCss('--color-accent');
      for (let r = 0; r < grid.rows; r++) {
        for (let c = 0; c < grid.cols; c++) {
          const count = grid.counts[r * grid.cols + c] ?? 0;
          if (count === 0) continue;
          ctx.globalAlpha = 0.04 + 0.92 * binStrength(count, grid.max);
          ctx.fillRect(c * CELL_PX, r * CELL_PX, CELL_PX - 1, CELL_PX - 1);
        }
      }
      ctx.globalAlpha = 1;
      ctx.restore();
      drawSites();
      onBinMax(grid.max);
      return;
    }
    drawn.current = { objects: xy, sites: siteXy };
    ctx.fillStyle = tokenCss('--color-cool');
    const size = view.k >= 6 || filtered ? 3 : 2;
    for (let i = 0; i < n; i++) {
      const x = xy[i * 2] ?? Number.NaN;
      if (Number.isNaN(x)) continue;
      ctx.fillRect(x - size / 2, (xy[i * 2 + 1] ?? 0) - size / 2, size, size);
    }
    drawSites();
    onBinMax(null);
  }, [engine, mask, width, frame, view, binned, tick, mode, onBinMax, sites]);

  const zoomBy = (factor: number) =>
    setView((v) => zoomAbout(v, factor, width / 2, frame.height / 2, width, frame.height));

  return (
    <div className="industry-map">
      <div ref={wrapRef} className="industry-map__canvas">
        <canvas
          ref={canvasRef}
          role="img"
          aria-label={`Map of where catalogued objects are, Equal Earth projection, ${binned ? 'as density cells' : 'as points'}, with launch sites as triangles; click a triangle or a point for its details. The tables beside it give the counts; the launch list below names the sites.`}
          onPointerDown={(e) => {
            e.currentTarget.setPointerCapture(e.pointerId);
            drag.current = { x: e.clientX, y: e.clientY, view };
          }}
          onPointerMove={(e) => {
            const start = drag.current;
            if (start === null) return;
            setView(
              clampView(
                {
                  k: start.view.k,
                  x: start.view.x + e.clientX - start.x,
                  y: start.view.y + e.clientY - start.y,
                },
                width,
                frame.height,
              ),
            );
          }}
          onPointerUp={(e) => {
            const start = drag.current;
            drag.current = null;
            if (start === null || Math.hypot(e.clientX - start.x, e.clientY - start.y) > CLICK_SLOP_PX)
              return;
            const box = e.currentTarget.getBoundingClientRect();
            const x = e.clientX - box.left;
            const y = e.clientY - box.top;
            const site = nearest(drawn.current.sites, x, y, PICK_SITE_PX);
            const s = sites[site];
            if (s !== undefined) return onPick({ kind: 'site', id: s.id });
            const objects = drawn.current.objects;
            const index = objects === null ? -1 : nearest(objects, x, y, PICK_POINT_PX);
            if (index >= 0) onPick({ kind: 'object', index });
          }}
          onDoubleClick={(e) => {
            const box = e.currentTarget.getBoundingClientRect();
            setView((v) =>
              zoomAbout(v, STEP_ZOOM, e.clientX - box.left, e.clientY - box.top, width, frame.height),
            );
          }}
          data-zoomed={view.k > 1}
        />
      </div>
      <fieldset className="industry-map__zoom">
        <legend className="visually-hidden">Zoom</legend>
        <button
          type="button"
          className="btn btn--icon btn--sm"
          onClick={() => zoomBy(STEP_ZOOM)}
          aria-label="Zoom in"
          disabled={view.k >= MAX_ZOOM}
        >
          <Icon name="zoomIn" />
        </button>
        <button
          type="button"
          className="btn btn--icon btn--sm"
          onClick={() => zoomBy(1 / STEP_ZOOM)}
          aria-label="Zoom out"
          disabled={view.k <= MIN_ZOOM}
        >
          <Icon name="zoomOut" />
        </button>
        <button
          type="button"
          className="btn btn--icon btn--sm"
          onClick={() => setView(HOME)}
          aria-label="Show the whole Earth"
          disabled={view.k === 1}
        >
          <Icon name="zoomReset" />
        </button>
      </fieldset>
    </div>
  );
}
