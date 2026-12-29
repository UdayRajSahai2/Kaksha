/**
 * Orbit history for one satellite (spec HIST-01, HIST-02, HIST-04, HIST-06): did it
 * manoeuvre recently, and when will it come down? Trend charts of derived mean elements with
 * detected events marked, the events as a table (the charts' text alternative), and the
 * decay range.
 */
import { useMemo, useState } from 'react';
import { Link, useParams } from 'react-router';
import { useDerivedHistory, useOrbitEvents, useSatellite } from '../app/api.ts';
import { type ChartEvent, TrendChart } from '../charts/TrendChart.tsx';
import { HeadIcon } from '../components/Icon.tsx';
import { PageHead } from '../components/PageHead.tsx';
import { Term } from '../components/Term.tsx';
import { fixed, utc } from '../lib/format.ts';
import { withGaps } from '../lib/series.ts';
import type { Mode } from '../lib/useMode.ts';
import { DecayPanel } from './DecayPanel.tsx';

/** Fewer element sets than this make no trend worth drawing. */
const MIN_POINTS = 3;
const EVENTS_SHOWN = 10;
const KIND_LABEL = { raise: 'Raise', lower: 'Lower', 'plane-change': 'Plane change' } as const;
const KIND_SENTENCE = {
  raise: 'orbit raised',
  lower: 'orbit lowered',
  'plane-change': 'orbit plane turned',
} as const;

export function OrbitHistoryView({ mode }: { readonly mode: Mode }) {
  const params = useParams();
  const parsed = Number(params.noradId);
  const noradId = Number.isInteger(parsed) && parsed > 0 ? parsed : null;
  const detail = useSatellite(noradId);
  const derived = useDerivedHistory(noradId);
  const events = useOrbitEvents(noradId);
  const items = derived.data?.items ?? [];

  const charts = useMemo(() => {
    const times = items.map((i) => Date.parse(i.epoch));
    return {
      altitude: withGaps(times, [items.map((i) => i.perigeeAltKm), items.map((i) => i.apogeeAltKm)]),
      inclination: withGaps(times, [items.map((i) => i.inclinationDeg)]),
      eccentricity: withGaps(times, [items.map((i) => i.eccentricity)]),
      raan: withGaps(times, [items.map((i) => i.raanDeg)]),
    };
  }, [items]);

  const markers: ChartEvent[] = useMemo(
    () =>
      (events.data?.items ?? []).map((e) => ({
        tS: Date.parse(e.afterEpoch) / 1000,
        label: `${KIND_LABEL[e.kind]} (${e.confidence})`,
      })),
    [events.data],
  );

  const newestFirst = useMemo(
    () => [...(events.data?.items ?? [])].sort((a, b) => Date.parse(b.afterEpoch) - Date.parse(a.afterEpoch)),
    [events.data],
  );
  const [allEvents, setAllEvents] = useState(false);
  const last = newestFirst[0];
  const name = detail.data?.objectName ?? (noradId === null ? 'Unknown object' : `Catalogue ${noradId}`);
  const tracked = detail.data?.tracked ?? false;
  const loading = derived.isPending || detail.isPending;

  return (
    <main id="main" className="container main history-view">
      <PageHead
        title={name}
        lead="How this orbit has changed: when it fired its thrusters, and how fast it is coming down."
        notice={
          <>
            Mean elements from each published <Term term="element set">element set</Term>, and{' '}
            <Term term="manoeuvre">manoeuvres</Term> found by a statistical detector. Detections can be wrong;
            each shows its confidence and the element sets it falls between.
          </>
        }
      />
      {noradId === null ? (
        <section className="panel">
          <div className="state" role="alert">
            <p className="field__error">The address needs a catalogue number, such as /sat/25544.</p>
          </div>
        </section>
      ) : loading ? (
        <section className="panel" aria-label="Loading">
          <div className="state" role="status">
            <span className="loading-line">
              <span className="spinner" aria-hidden="true" />
              Loading history…
            </span>
          </div>
        </section>
      ) : derived.isError || detail.isError ? (
        <section className="panel">
          <div className="state" role="alert">
            <p className="state__title">The history could not be loaded</p>
            <p className="field__error">{(derived.error ?? detail.error)?.message}</p>
          </div>
        </section>
      ) : items.length < MIN_POINTS ? (
        <section className="panel">
          <div className="state">
            <p className="state__title">Not enough history yet</p>
            <p>
              {tracked
                ? `${items.length} element set${items.length === 1 ? '' : 's'} stored so far${items[0] ? `, since ${utc(Date.parse(items[0].epoch))}` : ''}. History grows by about two element sets a day while the worker runs (pnpm worker); on a local instance, pnpm backfill:spacetrack adds up to two years.`
                : 'History is kept for about 200 tracked objects (crewed stations, the 100 brightest objects and GPS). This object keeps only its latest element set.'}
            </p>
          </div>
        </section>
      ) : (
        <>
          {events.data === undefined ? null : (
            <div className="answer">
              <p className="answer__main">
                {last === undefined ? (
                  'No manoeuvre detected in this history'
                ) : (
                  <>
                    Last detected manoeuvre: {KIND_SENTENCE[last.kind]}, by{' '}
                    <span className="nowrap">{utc(Date.parse(last.afterEpoch))}</span>
                  </>
                )}
              </p>
              <p className="answer__more">
                {last === undefined
                  ? 'Either it has not fired its thrusters, or the steps are too small to tell from the noise.'
                  : `${last.confidence[0]?.toUpperCase()}${last.confidence.slice(1)} confidence. ${newestFirst.length.toLocaleString('en')} found since ${utc(Date.parse(items[0]?.epoch ?? '')).slice(0, 10)}.`}
              </p>
            </div>
          )}
          <section className="panel" aria-label="Trends">
            <div className="panel__head">
              <h2>
                <HeadIcon name="trend" />
                Trends
              </h2>
              <span className="panel__meta">
                {items.length.toLocaleString('en')} element sets, {utc(Date.parse(items[0]?.epoch ?? ''))} to{' '}
                {utc(Date.parse(items.at(-1)?.epoch ?? ''))}
              </span>
            </div>
            <div className="panel__body trend-grid">
              <TrendChart
                title="Perigee and apogee height (mean)"
                unit="km"
                digits={1}
                columns={charts.altitude}
                series={[
                  { label: 'Perigee', colorToken: '--color-orbit-leo' },
                  { label: 'Apogee', colorToken: '--color-orbit-geo' },
                ]}
                events={markers}
                mode={mode}
              />
              <TrendChart
                title="Inclination"
                unit="deg"
                digits={3}
                columns={charts.inclination}
                series={[{ label: 'Inclination', colorToken: '--color-orbit-leo' }]}
                events={markers}
                mode={mode}
              />
              <TrendChart
                title="Eccentricity"
                unit=""
                digits={5}
                columns={charts.eccentricity}
                series={[{ label: 'Eccentricity', colorToken: '--color-orbit-meo' }]}
                events={markers}
                mode={mode}
              />
              <TrendChart
                title="Right ascension of the ascending node"
                unit="deg"
                digits={1}
                columns={charts.raan}
                series={[{ label: 'RAAN', colorToken: '--color-orbit-heo' }]}
                events={markers}
                mode={mode}
              />
            </div>
          </section>
          {noradId !== null ? <DecayPanel noradId={noradId} /> : null}
          <section className="panel" aria-labelledby="events-title">
            <div className="panel__head">
              <h2 id="events-title">
                <HeadIcon name="history" />
                Detected manoeuvres
              </h2>
              <span className="panel__meta">Detector {events.data?.detectorVersion ?? '—'}</span>
            </div>
            {(events.data?.items.length ?? 0) === 0 ? (
              <div className="state">
                <p className="state__title">None detected in this history</p>
                <p>A quiet history, or steps too small to tell from the fit noise.</p>
              </div>
            ) : (
              <div className="table-wrap">
                <table className="table">
                  <thead>
                    <tr>
                      <th scope="col">Kind</th>
                      <th scope="col">Between (UTC)</th>
                      <th scope="col" className="num">
                        Step
                      </th>
                      <th scope="col" className="num">
                        Step / noise
                      </th>
                      <th scope="col">Confidence</th>
                    </tr>
                  </thead>
                  <tbody>
                    {(allEvents ? newestFirst : newestFirst.slice(0, EVENTS_SHOWN)).map((e) => (
                      <tr key={`${e.kind}-${e.afterEpoch}`}>
                        <th scope="row">{KIND_LABEL[e.kind]}</th>
                        <td className="measured">
                          {utc(Date.parse(e.beforeEpoch))} and {utc(Date.parse(e.afterEpoch))}
                        </td>
                        <td className="num">
                          {e.step > 0 ? '+' : ''}
                          {fixed(e.step, e.stepUnit === 'km' ? 2 : 4)}{' '}
                          {e.stepUnit === 'km' ? 'km in a' : '° in i'}
                        </td>
                        <td className="num">{fixed(e.robustZ, 0)}</td>
                        <td>{e.confidence}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            {newestFirst.length > EVENTS_SHOWN ? (
              <div className="panel__body industry-more">
                <button
                  type="button"
                  className="btn btn--ghost btn--sm"
                  onClick={() => setAllEvents((v) => !v)}
                >
                  {allEvents ? `Show the latest ${EVENTS_SHOWN}` : `Show all ${newestFirst.length}`}
                </button>
              </div>
            ) : null}
          </section>
        </>
      )}
      <footer className="footer">
        <div className="footer__inner">
          <p>
            Derived with model {derived.data?.modelVersion ?? '—'}: semi-major axis from SGP4's Brouwer mean
            motion (WGS-72); heights above a 6,378.135 km sphere. Sources: CelesTrak GP data
            {items.some((i) => i.source === 'spacetrack')
              ? ' and Space-Track history (this local instance only)'
              : ''}
            .
          </p>
          <p className="footer__links">
            <Link to={noradId === null ? '/' : `/passes?sat=${noradId}`}>Passes</Link>
            <Link to="/limits">Known limits</Link>
          </p>
        </div>
      </footer>
    </main>
  );
}
