/**
 * The front page: globe and map (spec weeks 6-7: WEB-01 to WEB-09, WEB-11) as one full-width
 * stage, with a plain introduction, a guided tour (EXP-03) and the selected satellite set on it.
 * Element sets come from the API once; workers propagate them at 10 Hz; the globe and the map
 * below it draw the same snapshots.
 */

import {
  geocentricIcrfKm,
  icrfToEcefRotation,
  ORBIT_CLASSES,
  type OrbitClass,
  type Sgp4Satellite,
  satelliteFromOmm,
  satelliteStaleness,
  sunPositionTemeKm,
  temeToEcef,
  utcMs,
  vec3,
} from '@kaksha/astro';
import type { ElementSet } from '@kaksha/shared';
import { ommFromElementSet } from '@kaksha/shared';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router';
import { useLatestElements } from '../app/api.ts';
import { DataAgeNote } from '../components/DataAgeNote.tsx';
import { HeadIcon, Icon } from '../components/Icon.tsx';
import { OrbitMark } from '../components/OrbitMark.tsx';
import { Term } from '../components/Term.tsx';
import { type Focus, type FrameStats, Globe } from '../globe/Globe.tsx';
import { HOME_DISTANCE_UNITS, type Rgb } from '../globe/GlobeScene.ts';
import { utc } from '../lib/format.ts';
import { groundTrack, type TrackPoint } from '../lib/groundTrack.ts';
import { orbitLineEcefKm } from '../lib/orbitLine.ts';
import { overhead } from '../lib/overhead.ts';
import { siteOf } from '../lib/station.ts';
import { NOTABLE } from '../lib/story.ts';
import type { Mode } from '../lib/useMode.ts';
import { CatalogueMap } from '../map/CatalogueMap.tsx';
import { simTimeMs, useKaksha } from '../state/store.ts';
import { type Catalogue, useCatalogue } from '../workers/useCatalogue.ts';
import { SearchBox } from './SearchBox.tsx';
import { SelectionPanel } from './SelectionPanel.tsx';
import { TimeBar, useSimTime } from './TimeBar.tsx';
import { TOUR, type TourAim } from './tour.ts';

/** The selected object's orbit line and ground track are redrawn when time moves this far. */
const PATH_REFRESH_SIM_MS = 20_000;
const ORBIT_LINE_SAMPLES = 240;
/** The camera stays at least this far out when it follows a selection, thousand km. */
const SELECT_MIN_DISTANCE_UNITS = 18;
const OVERHEAD_REFRESH_MS = 1000;

const CLASS_LABEL: Record<OrbitClass, string> = {
  LEO: 'Low orbit',
  MEO: 'Medium and other',
  GEO: 'Geostationary',
  HEO: 'Long ovals',
};
const CLASS_CARD: Record<OrbitClass, { readonly range: string; readonly text: string }> = {
  LEO: {
    range: 'Below 2,000 km',
    text: 'Space stations, Earth-observing satellites and the big internet constellations. Close enough to photograph the ground and answer quickly.',
  },
  MEO: {
    range: 'Between the low orbits and the ring, and anything else',
    text: 'Mostly navigation. GPS satellites fly at about 20,200 km and lap the Earth twice a day.',
  },
  GEO: {
    range: '35,786 ± 200 km, tilted 15° at most',
    text: 'Weather and television. In step with the turning Earth, each one stays above the same part of the equator.',
  },
  HEO: {
    range: 'Eccentricity 0.25 or more',
    text: 'Orbits that dive close and swing far out: some telescopes, satellites serving the far north, and spent stages on the way to higher orbits.',
  },
};
const PROOF = [
  {
    value: '0.12 mm',
    text: 'largest difference from the 33 published test cases for the orbit model',
    to: '/workbench',
  },
  {
    value: '0.17 s',
    text: 'largest difference in pass times from the independent Skyfield library',
    to: '/limits',
  },
  {
    value: '22 of 22',
    text: 'official close-approach warnings of a test day found again',
    to: '/conjunctions',
  },
  { value: '8 of 8', text: 'known Space Station reboosts detected from its orbit alone', to: '/sat/25544' },
] as const;

function epochSummary(items: readonly ElementSet[]) {
  const epochs = items.map((e) => Date.parse(e.epoch)).sort((a, b) => a - b);
  return {
    count: items.length,
    oldest: epochs[0] ?? null,
    median: epochs[Math.floor(epochs.length / 2)] ?? null,
    newest: epochs.at(-1) ?? null,
  };
}

/** Objects above the visitor's horizon at the view time, refreshed once a second. */
function useOverheadCount(catalogue: Catalogue | null, site: ReturnType<typeof siteOf>): number | null {
  const [count, setCount] = useState<number | null>(null);
  useEffect(() => {
    if (catalogue === null) return;
    const n = catalogue.classes.length;
    const enu = new Float32Array(n * 3);
    const index = new Uint32Array(n);
    const update = () => {
      const snapshot = catalogue.engine.latest;
      if (snapshot) setCount(overhead(snapshot.posEcefKm, site, enu, index));
    };
    update();
    const id = window.setInterval(update, OVERHEAD_REFRESH_MS);
    return () => window.clearInterval(id);
  }, [catalogue, site]);
  return count;
}

const nowMs = () => simTimeMs(useKaksha.getState(), Date.now());

/** The Moon at its farthest, 407 thousand km, plus room for its name. */
const MOON_FIT_UNITS = 480;

/** Earth-fixed directions for the tour's camera, at the view time. */
function aimDirection(aim: TourAim, station: Rgb, satellite: Rgb | null): Rgb {
  const t = utcMs(nowMs());
  if (aim === 'north') return [0.05, 0, 1];
  if (aim === 'selected') return satellite ?? station;
  if (aim === 'terminator') {
    const s = temeToEcef(sunPositionTemeKm(t), vec3(0, 0, 0), t).posEcefKm;
    // A quarter turn of longitude from the Sun: the evening line runs down the middle.
    return [-s.y, s.x, Math.hypot(s.x, s.y) * 0.25];
  }
  if (aim === 'beside-moon') {
    const m = geocentricIcrfKm('Moon', t);
    const [x = 0, y = 0, z = 0] = icrfToEcefRotation(t).map((r) => r[0] * m.x + r[1] * m.y + r[2] * m.z);
    // Square to the Moon's direction, so the gap is seen side on, with the Moon to the right.
    return [y, -x, Math.abs(z) * 0.2];
  }
  return station;
}

export function GlobeView({ mode }: { readonly mode: Mode }) {
  const latest = useLatestElements();
  const items = latest.data?.items;
  const catalogue = useCatalogue(items);
  const tMs = useSimTime();
  const { selectedNoradId, select, visibleClasses, toggleClass, showClasses, station } = useKaksha();
  const [stats, setStats] = useState<FrameStats | null>(null);
  const [propagationMs, setPropagationMs] = useState<number | null>(null);
  const [tourStep, setTourStep] = useState<number | null>(null);

  const site = useMemo(() => siteOf(station), [station]);
  const stationEcefKm: Rgb = useMemo(() => [site.posEcefKm.x, site.posEcefKm.y, site.posEcefKm.z], [site]);
  // Opens above the visitor's own station; later focuses come from search and the tour.
  const [focus, setFocus] = useState<Focus | null>(() => ({
    ecef: stationEcefKm,
    distanceUnits: HOME_DISTANCE_UNITS,
    jump: true,
  }));
  const overheadCount = useOverheadCount(catalogue, site);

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

  // Null until every orbit is classified: a count that is not known yet is not zero.
  const counts = useMemo(() => {
    if (catalogue === null) return null;
    const n = [0, 0, 0, 0];
    for (const c of catalogue.classes) if (c < n.length) n[c] = (n[c] ?? 0) + 1;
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

  const positionOf = useCallback(
    (noradId: number): Rgb | null => {
      const i = indexByNorad.get(noradId);
      const p = catalogue?.engine.latest?.posEcefKm;
      if (i === undefined || p === undefined) return null;
      const at: Rgb = [p[i * 3] ?? Number.NaN, p[i * 3 + 1] ?? Number.NaN, p[i * 3 + 2] ?? Number.NaN];
      return Number.isNaN(at[0]) ? null : at;
    },
    [indexByNorad, catalogue],
  );

  /** Selects an object the visitor named, and turns the globe to it: it may be on the far side. */
  const goTo = useCallback(
    (noradId: number) => {
      select(noradId);
      const at = positionOf(noradId);
      if (at === null) return;
      setFocus({
        ecef: at,
        distanceUnits: Math.max(SELECT_MIN_DISTANCE_UNITS, (Math.hypot(...at) / 1000) * 1.8),
      });
    },
    [select, positionOf],
  );

  const showStep = (index: number) => {
    const step = TOUR[index];
    if (step === undefined) return;
    setTourStep(index);
    showClasses(step.classes);
    select(step.noradId);
    setFocus({
      ecef: aimDirection(step.aim, stationEcefKm, step.noradId === null ? null : positionOf(step.noradId)),
      distanceUnits: step.distanceUnits,
      ...(step.aim === 'beside-moon' ? { halfWidthUnits: MOON_FIT_UNITS } : {}),
    });
  };
  const endTour = () => {
    setTourStep(null);
    showClasses(ORBIT_CLASSES);
    select(null);
    setFocus({ ecef: stationEcefKm, distanceUnits: HOME_DISTANCE_UNITS });
  };

  const pick = (index: number | null) => select(index === null ? null : (items?.[index]?.noradId ?? null));
  const summary = useMemo(() => (items ? epochSummary(items) : null), [items]);
  const step = tourStep === null ? undefined : TOUR[tourStep];

  if (latest.isError) {
    return (
      <main id="main" className="container main">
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
    <main id="main" className="globe-view">
      <title>Kaksha · Everything in orbit, right now</title>
      <section className="space" data-mode="dark" aria-label="Globe">
        <div className="space__scene">
          {catalogue === null ? (
            <div className="state state--center" role="status">
              <span className="spinner" aria-hidden="true" />
              <p className="state__title">
                {latest.isPending ? 'Fetching every published orbit…' : 'Working out where everything is…'}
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
              stationEcefKm={stationEcefKm}
              focus={focus}
              onPick={pick}
              onStats={setStats}
            />
          )}
        </div>

        <div className="space__lead">
          {step !== undefined && tourStep !== null ? (
            <section className="tour" aria-label="Guided tour" aria-live="polite">
              <p className="tour__count">
                Tour, {tourStep + 1} of {TOUR.length}
              </p>
              <h1 className="tour__title">{step.title}</h1>
              <p className="tour__body">{step.body}</p>
              <div className="button-row">
                {tourStep > 0 ? (
                  <button type="button" className="btn" onClick={() => showStep(tourStep - 1)}>
                    Back
                  </button>
                ) : null}
                {tourStep < TOUR.length - 1 ? (
                  <button type="button" className="btn btn--primary" onClick={() => showStep(tourStep + 1)}>
                    Next
                  </button>
                ) : (
                  <Link className="btn btn--primary" to="/sky" onClick={endTour}>
                    See your own sky
                  </Link>
                )}
                <button type="button" className="btn btn--ghost" onClick={endTour}>
                  End tour
                </button>
              </div>
            </section>
          ) : (
            <>
              <h1 className="space__title">
                {summary === null ? (
                  'Everything in orbit, right now'
                ) : (
                  <>
                    <span className="space__count">{summary.count.toLocaleString('en')}</span> objects are
                    circling the Earth.
                  </>
                )}
              </h1>
              <p className="space__sub">
                {overheadCount === null ? (
                  'Each dot is a real object, placed by its published orbit.'
                ) : (
                  <>
                    {overheadCount.toLocaleString('en')} of them are above the horizon in{' '}
                    <Link to="/sky">{station.name}</Link> at this moment.
                  </>
                )}
              </p>
              <SearchBox onSelect={goTo} />
              <fieldset className="quick-picks">
                <legend className="visually-hidden">Well-known satellites</legend>
                {NOTABLE.filter((n) => indexByNorad.has(n.noradId)).map((n) => (
                  <button
                    key={n.noradId}
                    type="button"
                    className="btn btn--sm"
                    aria-pressed={n.noradId === selectedNoradId}
                    title={n.note}
                    onClick={() => goTo(n.noradId)}
                  >
                    {n.name}
                  </button>
                ))}
              </fieldset>
              <button
                type="button"
                className="btn btn--primary space__tour"
                disabled={catalogue === null}
                onClick={() => showStep(0)}
              >
                <Icon name="route" />
                Take the one-minute tour
              </button>
            </>
          )}
          {summary?.median ? <DataAgeNote epochMs={summary.median} atMs={tMs} /> : null}
        </div>

        {selectedElement !== null ? (
          <div className="space__selection">
            <SelectionPanel element={selectedElement} satellite={selectedSatellite} tMs={tMs} />
          </div>
        ) : null}

        <div className="space__foot">
          <fieldset className="class-filters">
            <legend className="visually-hidden">Orbit classes shown</legend>
            {ORBIT_CLASSES.map((c, i) => (
              <label key={c} className="class-filter">
                <input type="checkbox" checked={visibleClasses.has(c)} onChange={() => toggleClass(c)} />
                <span className={`swatch swatch--${c.toLowerCase()}`} aria-hidden="true" />
                <span>{CLASS_LABEL[c]}</span>
                <span className="measured class-filter__count">
                  {counts?.[i]?.toLocaleString('en') ?? '…'}
                </span>
              </label>
            ))}
          </fieldset>
          <p className="space__notice">
            Positions are <Term term="screening-grade">screening-grade</Term>, not for operational use.
            {catalogue === null ? null : (
              <span className="measured space__perf">
                {catalogue.workerCount} workers
                {propagationMs === null ? '' : `, ${propagationMs.toFixed(0)} ms per update`}
                {stats ? `, ${stats.fps.toFixed(0)} fps` : ', still'}
              </span>
            )}
          </p>
        </div>
      </section>

      <TimeBar />

      <div className="container globe-below">
        <section aria-labelledby="reading-title" className="reading">
          <h2 id="reading-title" className="section-title">
            Four kinds of orbit
          </h2>
          <ul className="orbit-cards">
            {ORBIT_CLASSES.map((c, i) => (
              <li key={c} className="orbit-card">
                <OrbitMark orbitClass={c} />
                <div>
                  <h3>
                    {CLASS_LABEL[c]} <Term term={c}>{c}</Term>
                  </h3>
                  <p className="orbit-card__range">{CLASS_CARD[c].range}</p>
                  <p>{CLASS_CARD[c].text}</p>
                  <p className="measured orbit-card__count">
                    {counts === null ? 'Counting…' : `${counts[i]?.toLocaleString('en')} objects`}
                  </p>
                </div>
              </li>
            ))}
          </ul>
        </section>

        <section className="panel" aria-labelledby="map-title">
          <div className="panel__head">
            <h2 id="map-title">
              <HeadIcon name="map" />
              The same moment on a flat map
            </h2>
            <span className="panel__meta">Each dot is the point on the ground straight below an object</span>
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
              <p className="state__title">The map draws once the positions are ready</p>
            </div>
          )}
        </section>

        <section aria-labelledby="proof-title" className="proof">
          <h2 id="proof-title" className="section-title">
            Why believe any of this?
          </h2>
          <p className="section-lead">
            Because each calculation is checked against someone else’s answer. What the models leave out is
            written down too, on the <Link to="/limits">Known limits</Link> page.
          </p>
          <dl className="proof__grid">
            {PROOF.map((p) => (
              <div key={p.value}>
                <dt>
                  <Link to={p.to}>{p.text}</Link>
                </dt>
                <dd className="measured">{p.value}</dd>
              </div>
            ))}
          </dl>
        </section>

        <footer className="footer">
          <div className="footer__inner">
            <p>
              <Term term="element set">Element sets</Term>: CelesTrak GP data
              {summary && summary.newest !== null && summary.oldest !== null && summary.median !== null
                ? `, ${summary.count.toLocaleString('en')} objects, epochs ${utc(summary.oldest)} to ${utc(summary.newest)} (median ${utc(summary.median)})`
                : ''}
              . Model: <Term term="SGP4">SGP4</Term> (satellite.js 7.1.0), typically good to about a kilometre
              at epoch and worse as the elements age; Earth-fixed frame by GMST rotation only. Orbit classes
              follow the IADC protected regions. Earth images: NASA GIBS (Blue Marble and Black Marble 2016),
              composites, not live. Stars: Yale Bright Star Catalogue. Moon and planets: astronomy-engine.
              Coastlines: Natural Earth.
            </p>
            <p className="footer__links">
              <Link to="/limits">Known limits</Link>
              <Link to="/sources">Data sources</Link>
            </p>
          </div>
        </footer>
      </div>
    </main>
  );
}
