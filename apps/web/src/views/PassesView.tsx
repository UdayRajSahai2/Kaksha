/**
 * Pass planner (spec week 8: PASS-01 to PASS-04, DOP-01, WEB-10): when does this satellite
 * pass over my station? The satellite is the store's selection, also set by ?sat= in the URL;
 * the station is the store's, kept in this browser only.
 */
import { type Sgp4Satellite, satelliteFromOmm } from '@kaksha/astro';
import { ommFromElementSet } from '@kaksha/shared';
import { useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import { useSatellite } from '../app/api.ts';
import { DataAgeNote } from '../components/DataAgeNote.tsx';
import { PageHead } from '../components/PageHead.tsx';
import { PassesPanel } from '../components/PassesPanel.tsx';
import { Term } from '../components/Term.tsx';
import { age, utc } from '../lib/format.ts';
import { useKaksha } from '../state/store.ts';
import { SearchBox } from './SearchBox.tsx';
import { TimeBar, useSimTime } from './TimeBar.tsx';

const WINDOWS_H = [24, 72, 168] as const;

/** Keeps ?sat= and the store's selection in step, so links and the globe agree. */
function useSelectionFromUrl(): number | null {
  const [params, setParams] = useSearchParams();
  const { selectedNoradId, select } = useKaksha();
  const fromUrl = Number(params.get('sat'));
  const urlId = Number.isInteger(fromUrl) && fromUrl > 0 ? fromUrl : null;

  useEffect(() => {
    if (urlId !== null && urlId !== useKaksha.getState().selectedNoradId) select(urlId);
  }, [urlId, select]);
  useEffect(() => {
    if (selectedNoradId !== null && selectedNoradId !== urlId) {
      setParams({ sat: String(selectedNoradId) }, { replace: true });
    }
  }, [selectedNoradId, urlId, setParams]);
  return selectedNoradId ?? urlId;
}

export function PassesView() {
  const noradId = useSelectionFromUrl();
  const detail = useSatellite(noradId);
  const tMs = useSimTime();
  const [windowHours, setWindowHours] = useState<(typeof WINDOWS_H)[number]>(24);
  const element = detail.data?.latest ?? null;
  const satellite: Sgp4Satellite | null = useMemo(() => {
    if (element === null) return null;
    try {
      return satelliteFromOmm(ommFromElementSet(element));
    } catch {
      return null;
    }
  }, [element]);

  return (
    <main id="main" className="container main passes-view">
      <PageHead
        title="Pass planner"
        lead="When will a satellite fly over you, where should you look, and will you see it?"
        notice={
          <>
            <Term term="screening-grade">Screening-grade</Term> predictions from public{' '}
            <Term term="element set">element sets</Term>. Check again close to the pass. Not for operational
            use.
          </>
        }
      />
      <section className="panel" aria-label="Satellite">
        <div className="panel__body passes-view__pick">
          <SearchBox />
          <div className="field">
            <span className="field__label">Satellite</span>
            {noradId === null ? (
              <p className="sat-chosen panel__meta">None chosen. Search, or pick one on the globe.</p>
            ) : detail.isError ? (
              <p className="sat-chosen field__error">{detail.error.message}</p>
            ) : (
              <p className="sat-chosen">
                <strong>{element?.objectName ?? 'Loading…'}</strong>{' '}
                <span className="measured panel__meta">{noradId}</span>
              </p>
            )}
          </div>
          <fieldset className="fieldset">
            <legend className="field__label">Window</legend>
            <div className="segmented">
              {WINDOWS_H.map((h) => (
                <button
                  key={h}
                  type="button"
                  className="btn"
                  aria-pressed={h === windowHours}
                  onClick={() => setWindowHours(h)}
                >
                  {h === 24 ? '24 hours' : `${h / 24} days`}
                </button>
              ))}
            </div>
          </fieldset>
        </div>
      </section>
      {satellite === null && noradId !== null && detail.isSuccess && (
        <p className="field__error">SGP4 cannot load this element set, so no passes can be predicted.</p>
      )}
      {satellite === null ? null : <DataAgeNote epochMs={satellite.epochUtcMs} atMs={tMs} />}
      <PassesPanel satellite={satellite} tMs={tMs} windowHours={windowHours} />
      <TimeBar />
      <footer className="footer">
        <div className="footer__inner">
          <p>
            {element
              ? `Element set: ${element.source === 'celestrak' ? 'CelesTrak' : 'Space-Track (local only)'}, epoch ${utc(Date.parse(element.epoch))}; the window starts ${age(tMs - Date.parse(element.epoch))}. `
              : ''}
            Model: SGP4 (satellite.js 7.1.0), WGS-84 station, geometric elevation.{' '}
            <Link to="/limits">Known limits</Link>
          </p>
        </div>
      </footer>
    </main>
  );
}
