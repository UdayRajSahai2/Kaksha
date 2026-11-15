/**
 * The globe and map view (spec weeks 6-7: WEB-01 to WEB-09, WEB-11). Element sets come
 * from the API once; workers propagate them at 10 Hz; globe and map draw the same snapshots.
 */

import {
  ORBIT_CLASSES,
  type OrbitClass,
  type Sgp4Satellite,
  satelliteFromOmm,
  satelliteStaleness,
  utcMs,
} from '@kaksha/astro';
import type { ElementSet } from '@kaksha/shared';
import { ommFromElementSet } from '@kaksha/shared';
import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router';
import { useLatestElements } from '../app/api.ts';
import { type FrameStats, Globe } from '../globe/Globe.tsx';
import { utc } from '../lib/format.ts';
import { groundTrack, type TrackPoint } from '../lib/groundTrack.ts';
import { orbitLineEcefKm } from '../lib/orbitLine.ts';
import type { Mode } from '../lib/useMode.ts';
import { CatalogueMap } from '../map/CatalogueMap.tsx';
import { simTimeMs, useKaksha } from '../state/store.ts';
import { SnapshotEngine } from '../workers/engine.ts';
import { PropagationPool } from '../workers/pool.ts';
import { SearchBox } from './SearchBox.tsx';
import { SelectionPanel } from './SelectionPanel.tsx';
import { TimeBar, useSimTime } from './TimeBar.tsx';

/** Propagation rate: 10 Hz (spec WEB-04). */
const PROPAGATE_EVERY_MS = 100;
/** The selected object's orbit line and ground track are redrawn when time moves this far. */
const PATH_REFRESH_SIM_MS = 20_000;
const ORBIT_LINE_SAMPLES = 240;
const DATA_SOURCES = 'https://github.com/UdayRajSahai2/Kaksha/blob/main/docs/data-sources.md';
const CLASS_LABEL: Record<OrbitClass, string> = {
  LEO: 'LEO, below 2,000 km',
  MEO: 'MEO and other',
  GEO: 'GEO, 35,786 ± 200 km',
  HEO: 'HEO, e ≥ 0.25',
};

type Catalogue = {
  readonly engine: SnapshotEngine;
  readonly classes: Uint8Array;
  readonly workerCount: number;
};

function useCatalogue(items: readonly ElementSet[] | undefined): Catalogue | null {
  const [catalogue, setCatalogue] = useState<Catalogue | null>(null);
  useEffect(() => {
    if (items === undefined) return;
    let pool: PropagationPool | null = null;
    let cancelled = false;
    void PropagationPool.start(items).then((started) => {
      pool = started.pool;
      if (cancelled) {
        pool.stop();
        return;
      }
      setCatalogue({
        engine: new SnapshotEngine(started.pool),
        classes: started.classes,
        workerCount: started.pool.workers,
      });
    });
    return () => {
      cancelled = true;
      pool?.stop();
      setCatalogue(null);
    };
  }, [items]);

  // Keep a snapshot just ahead of the drawn time while playing, so the globe interpolates
  // between two real ones instead of extrapolating.
  useEffect(() => {
    if (catalogue === null) return;
    const id = window.setInterval(() => {
      const s = useKaksha.getState();
      const ahead = s.playing ? PROPAGATE_EVERY_MS : 0;
      catalogue.engine.request(Math.round(simTimeMs(s, Date.now() + ahead)));
    }, PROPAGATE_EVERY_MS);
    return () => window.clearInterval(id);
  }, [catalogue]);
  return catalogue;
}

function epochSummary(items: readonly ElementSet[]) {
  const epochs = items.map((e) => Date.parse(e.epoch)).sort((a, b) => a - b);
  return {
    count: items.length,
    oldest: epochs[0] ?? null,
    median: epochs[Math.floor(epochs.length / 2)] ?? null,
    newest: epochs.at(-1) ?? null,
  };
}

export function GlobeView({ mode }: { readonly mode: Mode }) {
  const latest = useLatestElements();
  const items = latest.data?.items;
  const catalogue = useCatalogue(items);
  const tMs = useSimTime();
  const { selectedNoradId, select, visibleClasses, toggleClass } = useKaksha();
  const [stats, setStats] = useState<FrameStats | null>(null);
  const [propagationMs, setPropagationMs] = useState<number | null>(null);

  const indexByNorad = useMemo(() => new Map(items?.map((e, i) => [e.noradId, i]) ?? []), [items]);
  const selectedIndex = selectedNoradId === null ? null : (indexByNorad.get(selectedNoradId) ?? null);
  const selectedElement = selectedIndex === null ? null : (items?.[selectedIndex] ?? null);
  const selectedSatellite: Sgp4Satellite | null = useMemo(() => {
    if (selectedElement === null) return null;
    try {
      return satelliteFromOmm(ommFromElementSet(selectedElement));
    } catch {
      return null;
    }
  }, [selectedElement]);

  const staleness = selectedSatellite === null ? null : satelliteStaleness(selectedSatellite, utcMs(tMs));

  const classMask = useMemo(() => {
    const mask = new Uint8Array(catalogue?.classes.length ?? 0);
    catalogue?.classes.forEach((c, i) => {
      const name = ORBIT_CLASSES[c];
      mask[i] = name !== undefined && visibleClasses.has(name) ? 1 : 0;
    });
    return mask;
  }, [catalogue, visibleClasses]);

  const counts = useMemo(() => {
    const n = [0, 0, 0, 0];
    for (const c of catalogue?.classes ?? []) if (c < n.length) n[c] = (n[c] ?? 0) + 1;
    return n;
  }, [catalogue]);

  useEffect(() => {
    if (catalogue === null) return;
    return catalogue.engine.subscribe((s) => setPropagationMs(s.elapsedMs));
  }, [catalogue]);

  // Orbit line and ground track for the selected object, refreshed as time moves.
  const pathTime = Math.round(tMs / PATH_REFRESH_SIM_MS) * PATH_REFRESH_SIM_MS;
  const paths = useMemo(() => {
    if (selectedSatellite === null) return { orbit: null, track: [] as TrackPoint[][] };
    const period = selectedSatellite.periodMin;
    const stepS = Math.min(300, Math.max(10, (period * 60) / 240));
    return {
      orbit: orbitLineEcefKm(selectedSatellite, pathTime, ORBIT_LINE_SAMPLES),
      track: groundTrack(selectedSatellite, utcMs(pathTime), -period / 2, period, stepS),
    };
  }, [selectedSatellite, pathTime]);

  const pick = (index: number | null) => select(index === null ? null : (items?.[index]?.noradId ?? null));
  const summary = useMemo(() => (items ? epochSummary(items) : null), [items]);

  if (latest.isError) {
    return (
      <main className="container main">
        <section className="panel">
          <div className="state">
            <p className="state__title">The API is not reachable</p>
            <p>
              {latest.error.message} Start it with <code>pnpm api</code> (it serves <code>/v1</code> on port
              3000), then reload.
            </p>
          </div>
        </section>
      </main>
    );
  }

  return (
    <main className="container main globe-view">
      <p className="notice">
        Screening-grade positions from public element sets with SGP4, typically good to about a kilometre at
        epoch and worse as the elements age. Not for operational use.
      </p>
      <div className="globe-layout">
        <div className="globe-layout__scene">
          <section className="panel globe-panel" aria-label="Globe">
            {catalogue === null ? (
              <div className="state">
                <p className="state__title">
                  {latest.isPending ? 'Loading element sets…' : 'Starting propagation workers…'}
                </p>
              </div>
            ) : (
              <Globe
                engine={catalogue.engine}
                classes={catalogue.classes}
                classMask={classMask}
                selectedIndex={selectedIndex}
                orbitLine={paths.orbit}
                uncertaintyKm={staleness?.uncertainty?.p95Km ?? null}
                mode={mode}
                onPick={pick}
                onStats={setStats}
              />
            )}
          </section>
          <section className="panel" aria-label="Map">
            <div className="panel__head">
              <h2>Map</h2>
              <span className="panel__meta">Equirectangular · same positions as the globe</span>
            </div>
            {catalogue && (
              <CatalogueMap
                engine={catalogue.engine}
                classes={catalogue.classes}
                classMask={classMask}
                selectedIndex={selectedIndex}
                track={paths.track}
                mode={mode}
                onPick={pick}
              />
            )}
          </section>
        </div>
        <aside className="globe-layout__side">
          <section className="panel" aria-label="Find and filter">
            <div className="panel__body">
              <SearchBox />
              <fieldset className="fieldset">
                <legend className="field__label">Orbit classes shown</legend>
                {ORBIT_CLASSES.map((c, i) => (
                  <label key={c} className="legend-row">
                    <input type="checkbox" checked={visibleClasses.has(c)} onChange={() => toggleClass(c)} />
                    <span className={`swatch swatch--${c.toLowerCase()}`} aria-hidden="true" />
                    <span>{CLASS_LABEL[c]}</span>
                    <span className="measured panel__meta">{(counts[i] ?? 0).toLocaleString('en')}</span>
                  </label>
                ))}
              </fieldset>
            </div>
          </section>
          <SelectionPanel element={selectedElement} satellite={selectedSatellite} tMs={tMs} />
          <section className="panel" aria-label="Performance">
            <div className="panel__body">
              <p className="panel__meta measured">
                {catalogue
                  ? `${catalogue.classes.length.toLocaleString('en')} objects · ${catalogue.workerCount} workers`
                  : '—'}
                <br />
                Propagation {propagationMs === null ? '—' : `${propagationMs.toFixed(1)} ms`} per snapshot
                <br />
                Frame{' '}
                {stats
                  ? `${stats.frameCpuMs.toFixed(1)} ms CPU · ${stats.fps.toFixed(0)} fps`
                  : 'idle (still)'}
              </p>
            </div>
          </section>
        </aside>
      </div>
      <TimeBar />
      <footer className="footer">
        <div className="footer__inner">
          <p>
            Element sets: CelesTrak GP data
            {summary && summary.newest !== null && summary.oldest !== null && summary.median !== null
              ? `, ${summary.count.toLocaleString('en')} objects, epochs ${utc(summary.oldest)} to ${utc(summary.newest)} (median ${utc(summary.median)})`
              : ''}
            . Model: SGP4 (satellite.js 7.1.0); Earth-fixed frame by GMST rotation only. Coastlines: Natural
            Earth. Orbit classes follow the IADC protected regions.
          </p>
          <p>
            <Link to="/limits">Known limits</Link> ·{' '}
            <a href={DATA_SOURCES} target="_blank" rel="noopener noreferrer">
              Data sources
            </a>
          </p>
        </div>
      </footer>
    </main>
  );
}
