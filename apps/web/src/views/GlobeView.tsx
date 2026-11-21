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
import { HeadIcon, Icon } from '../components/Icon.tsx';
import { type FrameStats, Globe } from '../globe/Globe.tsx';
import { utc } from '../lib/format.ts';
import { groundTrack, type TrackPoint } from '../lib/groundTrack.ts';
import { orbitLineEcefKm } from '../lib/orbitLine.ts';
import type { Mode } from '../lib/useMode.ts';
import { CatalogueMap } from '../map/CatalogueMap.tsx';
import { useKaksha } from '../state/store.ts';
import { useCatalogue } from '../workers/useCatalogue.ts';
import { SearchBox } from './SearchBox.tsx';
import { SelectionPanel } from './SelectionPanel.tsx';
import { TimeBar, useSimTime } from './TimeBar.tsx';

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
      <header className="page-head">
        <h1 className="visually-hidden">Globe</h1>
        <p className="notice">
          <Icon name="info" />
          <span>
            Screening-grade positions from public element sets with SGP4, typically good to about a kilometre
            at epoch and worse as the elements age. Not for operational use.
          </span>
        </p>
      </header>
      <div className="globe-layout">
        <div className="globe-layout__scene">
          <section className="stage" aria-label="Globe">
            <div className="globe-panel">
              {catalogue === null ? (
                <div className="state state--center" role="status">
                  <span className="spinner" aria-hidden="true" />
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
            </div>
            <div className="stage__hud stage__hud--top">
              <fieldset className="class-filters">
                <legend className="visually-hidden">Orbit classes shown</legend>
                {ORBIT_CLASSES.map((c, i) => (
                  <label key={c} className="class-filter">
                    <input type="checkbox" checked={visibleClasses.has(c)} onChange={() => toggleClass(c)} />
                    <span className={`swatch swatch--${c.toLowerCase()}`} aria-hidden="true" />
                    <span>{CLASS_LABEL[c]}</span>
                    <span className="measured class-filter__count">
                      {(counts[i] ?? 0).toLocaleString('en')}
                    </span>
                  </label>
                ))}
              </fieldset>
            </div>
            <section className="stage__hud stage__hud--foot" aria-label="Performance">
              <span className="measured">
                {catalogue
                  ? `${catalogue.classes.length.toLocaleString('en')} objects on ${catalogue.workerCount} workers`
                  : '—'}
              </span>
              <span className="measured">
                Propagation {propagationMs === null ? '—' : `${propagationMs.toFixed(1)} ms`} per snapshot
                <br />
                Frame{' '}
                {stats
                  ? `${stats.frameCpuMs.toFixed(1)} ms CPU per frame, ${stats.fps.toFixed(0)} fps`
                  : 'idle (still)'}
              </span>
            </section>
          </section>
        </div>
        <aside className="globe-layout__side">
          <section className="panel" aria-label="Find a satellite">
            <div className="panel__body">
              <SearchBox />
            </div>
          </section>
          <SelectionPanel element={selectedElement} satellite={selectedSatellite} tMs={tMs} />
        </aside>
      </div>
      <TimeBar />
      <section className="panel" aria-label="Map">
        <div className="panel__head">
          <h2>
            <HeadIcon name="map" />
            Map
          </h2>
          <span className="panel__meta">Equirectangular, the same positions as the globe</span>
        </div>
        {catalogue ? (
          <CatalogueMap
            engine={catalogue.engine}
            classes={catalogue.classes}
            classMask={classMask}
            selectedIndex={selectedIndex}
            track={paths.track}
            mode={mode}
            onPick={pick}
          />
        ) : (
          <div className="state">
            <p className="state__title">The map draws once the propagation workers start</p>
          </div>
        )}
      </section>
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
          <p className="footer__links">
            <Link to="/limits">Known limits</Link>
            <a href={DATA_SOURCES} target="_blank" rel="noopener noreferrer">
              Data sources
            </a>
          </p>
        </div>
      </footer>
    </main>
  );
}
