/**
 * One trend chart for element history (spec HIST-06), drawn with uPlot. Time axis in UTC;
 * the unit is in the axis label; detected events are dashed vertical lines with a short label
 * (shape and text, not colour alone). Gaps arrive as nulls and are not bridged.
 */
import { useEffect, useRef } from 'react';
import uPlot from 'uplot';
import 'uplot/dist/uPlot.min.css';
import { tokenCss } from '../lib/cssColor.ts';
import type { Columns } from '../lib/series.ts';
import type { Mode } from '../lib/useMode.ts';

export type ChartEvent = { readonly tS: number; readonly label: string };
export type ChartSeries = { readonly label: string; readonly colorToken: string };

type Props = {
  readonly title: string;
  readonly unit: string;
  readonly columns: Columns;
  readonly series: readonly ChartSeries[];
  readonly events: readonly ChartEvent[];
  readonly mode: Mode;
  /** Decimal places for tick and legend values. */
  readonly digits: number;
};

const HEIGHT_PX = 220;
const Y_AXIS_PX = 84;

/**
 * Fits the y axis to the data with 10% padding. uPlot's default range for a nearly flat series
 * reaches down to zero, which flattens a 0.01 deg inclination change into a straight line.
 */
const fitRange: uPlot.Range.Function = (_u, min, max) => {
  const span = max - min || Math.abs(max) * 1e-4 || 1;
  return [min - span * 0.1, max + span * 0.1];
};

function eventMarkers(events: readonly ChartEvent[]): uPlot.Plugin {
  return {
    hooks: {
      draw: (u) => {
        const ctx = u.ctx;
        const dpr = uPlot.pxRatio;
        ctx.save();
        ctx.strokeStyle = tokenCss('--color-accent');
        ctx.fillStyle = tokenCss('--color-ink-2');
        // uPlot leaves the alignment its axes used.
        ctx.textAlign = 'left';
        ctx.textBaseline = 'alphabetic';
        ctx.lineWidth = 1 * dpr;
        ctx.setLineDash([4 * dpr, 3 * dpr]);
        ctx.font = `${11 * dpr}px ${tokenCss('--font-body')}`;
        // Every event gets its line; a label only where it clears the previous one, so dense
        // histories (the ISS reboosts) stay readable. The events table lists every one in text.
        let labelEnd = Number.NEGATIVE_INFINITY;
        for (const e of [...events].sort((a, b) => a.tS - b.tS)) {
          const x = u.valToPos(e.tS, 'x', true);
          if (x < u.bbox.left || x > u.bbox.left + u.bbox.width) continue;
          ctx.beginPath();
          ctx.moveTo(x, u.bbox.top);
          ctx.lineTo(x, u.bbox.top + u.bbox.height);
          ctx.stroke();
          const width = ctx.measureText(e.label).width;
          const left = x + 4 * dpr;
          if (left > labelEnd && left + width < u.bbox.left + u.bbox.width) {
            ctx.fillText(e.label, left, u.bbox.top + 12 * dpr);
            labelEnd = left + width + 8 * dpr;
          }
        }
        ctx.restore();
      },
    },
  };
}

export function TrendChart({ title, unit, columns, series, events, mode, digits }: Props) {
  const wrapRef = useRef<HTMLDivElement>(null);

  // biome-ignore lint/correctness/useExhaustiveDependencies: mode is not read, but switching it changes the tokens the chart reads.
  useEffect(() => {
    const wrap = wrapRef.current;
    if (!wrap) return;
    const ink = tokenCss('--color-ink-2');
    const grid = tokenCss('--color-rule');
    const axis = (label: string): uPlot.Axis => ({
      label,
      stroke: ink,
      grid: { stroke: grid, width: 1 },
      ticks: { stroke: grid, width: 1 },
      font: `12px ${tokenCss('--font-outlier')}`,
      labelFont: `12px ${tokenCss('--font-body')}`,
    });
    const opts: uPlot.Options = {
      width: Math.max(280, wrap.clientWidth),
      height: HEIGHT_PX,
      tzDate: (ts) => uPlot.tzDate(new Date(ts * 1000), 'Etc/UTC'),
      scales: { x: { time: true }, y: { range: fitRange } },
      axes: [
        axis('Epoch (UTC)'),
        { ...axis(unit), size: Y_AXIS_PX, values: (_, ticks) => ticks.map((v) => v.toFixed(digits)) },
      ],
      series: [
        { label: 'Epoch (UTC)' },
        ...series.map((s) => ({
          label: s.label,
          stroke: tokenCss(s.colorToken),
          width: 1.5,
          points: { show: columns.timesS.length < 120, size: 4 },
          value: (_: uPlot, v: number | null) => (v === null ? '—' : `${v.toFixed(digits)} ${unit}`),
        })),
      ],
      plugins: [eventMarkers(events)],
      legend: { live: true },
    };
    const plot = new uPlot(opts, [columns.timesS, ...columns.values] as uPlot.AlignedData, wrap);
    const resize = new ResizeObserver(([entry]) => {
      const width = Math.floor(entry?.contentRect.width ?? 0);
      if (width > 0) plot.setSize({ width: Math.max(280, width), height: HEIGHT_PX });
    });
    resize.observe(wrap);
    return () => {
      resize.disconnect();
      plot.destroy();
    };
  }, [columns, series, events, unit, digits, mode]);

  return (
    <figure className="trend">
      <figcaption className="trend__title">{title}</figcaption>
      <div ref={wrapRef} className="trend__plot" />
    </figure>
  );
}
