/**
 * Your sky (spec SKY-01 to SKY-04): what stands above the visitor's own horizon at the view
 * time, as a sky to look around in and as words. Stars, Moon, planets, and every satellite, in
 * one frame; computed in the browser, so the station never leaves it.
 */
import {
  bodyLookAngles,
  compassPoint,
  deg,
  moonPhase,
  nextNight,
  type Pass,
  predictPasses,
  radToDeg,
  STALENESS_MAX_AGE_DAYS,
  type Station,
  satelliteFromOmm,
  type UtcMs,
  utcMs,
} from '@kaksha/astro';
import { type ElementSet, ommFromElementSet } from '@kaksha/shared';
import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router';
import { useLatestElements } from '../app/api.ts';
import { DataAgeNote } from '../components/DataAgeNote.tsx';
import { HeadIcon, Icon } from '../components/Icon.tsx';
import { PageHead } from '../components/PageHead.tsx';
import { StationForm } from '../components/StationForm.tsx';
import { Term } from '../components/Term.tsx';
import { fixed, localClock, utc } from '../lib/format.ts';
import { siteOf } from '../lib/station.ts';
import { heightText, NOTABLE } from '../lib/story.ts';
import { type NamedSatellite, PLANETS, type SkyAim, SkyCanvas } from '../sky/SkyCanvas.tsx';
import { useKaksha } from '../state/store.ts';
import { useCatalogue } from '../workers/useCatalogue.ts';
import { TimeBar, useSimTime } from './TimeBar.tsx';

const MINUTE_MS = 60_000;
const HOUR_MS = 60 * MINUTE_MS;
const DAY_MS = 24 * HOUR_MS;
/** Crewed stations and Hubble: large enough to see without a telescope when the light is right. */
const WATCHABLE = [25544, 48274, 20580] as const;
const PASS_WINDOW_DAYS = 3;
const PASSES_SHOWN = 6;
const LISTED = ['Moon', ...PLANETS] as const;
const START_AIM: SkyAim = { azimuthRad: Math.PI, elevationRad: 0.6 };

function load(element: ElementSet | undefined) {
  if (element === undefined) return null;
  try {
    return satelliteFromOmm(ommFromElementSet(element));
  } catch {
    return null;
  }
}

function moonName(illuminated: number, waxing: boolean): string {
  if (illuminated < 0.02) return 'New Moon';
  if (illuminated > 0.98) return 'Full Moon';
  if (Math.abs(illuminated - 0.5) < 0.04) return waxing ? 'First quarter' : 'Last quarter';
  if (illuminated < 0.5) return waxing ? 'Waxing crescent' : 'Waning crescent';
  return waxing ? 'Waxing gibbous' : 'Waning gibbous';
}

/** The brightest thing worth facing: the Moon if it is up, else the highest planet, else south. */
function firstAim(site: Station, t: UtcMs): SkyAim {
  const up = LISTED.map((b) => ({ b, ...bodyLookAngles(b, site, t) })).filter((l) => l.elevationRad > 0.15);
  const best = up.find((l) => l.b === 'Moon') ?? up.sort((a, b) => b.elevationRad - a.elevationRad)[0];
  return best === undefined ? START_AIM : { azimuthRad: best.azimuthRad, elevationRad: best.elevationRad };
}

export function SkyView() {
  const { station, selectedNoradId, select, setTime } = useKaksha();
  const site = useMemo(() => siteOf(station), [station]);
  const latest = useLatestElements();
  const items = latest.data?.items;
  const catalogue = useCatalogue(items);
  const tMs = useSimTime();
  const t = utcMs(tMs);
  const [aim, setAim] = useState<SkyAim>(() => firstAim(site, t));
  const [showFigures, setShowFigures] = useState(true);
  const [showSatellites, setShowSatellites] = useState(true);
  const [choosing, setChoosing] = useState(false);

  const byId = useMemo(() => new Map(items?.map((e) => [e.noradId, e]) ?? []), [items]);
  const named: NamedSatellite[] = useMemo(() => {
    const ids = new Set<number>(WATCHABLE);
    if (selectedNoradId !== null) ids.add(selectedNoradId);
    return [...ids].flatMap((noradId) => {
      const element = byId.get(noradId);
      const satellite = load(element);
      const known = NOTABLE.find((n) => n.noradId === noradId)?.name;
      return satellite === null
        ? []
        : [{ noradId, satellite, name: known ?? element?.objectName ?? `Catalogue ${noradId}` }];
    });
  }, [byId, selectedNoradId]);

  // Night and passes change slowly: recomputed by the minute and by the hour of view time.
  const minute = Math.floor(tMs / MINUTE_MS) * MINUTE_MS;
  const hour = Math.floor(tMs / HOUR_MS) * HOUR_MS;
  const night = useMemo(() => nextNight(site, utcMs(minute)), [site, minute]);
  const isDark = night !== null && night.start <= minute;
  const passes = useMemo(
    () =>
      named
        .filter((n) => (WATCHABLE as readonly number[]).includes(n.noradId))
        .filter((n) => Math.abs(hour - n.satellite.epochUtcMs) <= STALENESS_MAX_AGE_DAYS * DAY_MS)
        .flatMap((n) =>
          predictPasses(n.satellite, site, utcMs(hour), utcMs(hour + PASS_WINDOW_DAYS * DAY_MS), {
            minElevation: deg(station.maskDeg),
          })
            .filter((p) => p.visible)
            .map((pass) => ({ ...n, pass })),
        )
        .sort((a, b) => a.pass.rise.t - b.pass.rise.t),
    [named, site, hour, station.maskDeg],
  );
  const issEpochMs = named.find((n) => n.noradId === 25544)?.satellite.epochUtcMs ?? null;
  const tooOld = issEpochMs !== null && Math.abs(hour - issEpochMs) > STALENESS_MAX_AGE_DAYS * DAY_MS;

  const phase = moonPhase(t);
  const bodies = LISTED.map((name) => ({ name, ...bodyLookAngles(name, site, t) }));
  const upCount = bodies.filter((b) => b.elevationRad > 0).length;

  const showPass = (noradId: number, pass: Pass) => {
    select(noradId);
    setTime(pass.culmination.t);
    setAim({ azimuthRad: pass.culmination.azimuthRad, elevationRad: pass.culmination.elevationRad });
  };
  const goToNight = () => {
    if (night === null) return;
    // An hour in, when the last twilight has gone at most latitudes; sooner on a short night.
    const at = utcMs(Math.min(night.start + HOUR_MS, (night.start + night.end) / 2));
    setTime(at);
    setAim(firstAim(site, at));
  };

  // A new station has a different sky: face something in it.
  // biome-ignore lint/correctness/useExhaustiveDependencies: only the station should turn the view, not the clock.
  useEffect(() => setAim(firstAim(site, t)), [site]);

  return (
    <main id="main" className="sky-view container main">
      <PageHead
        title={`The sky over ${station.name}`}
        lead="Real stars, planets and satellites, where they stand above your horizon at the time shown. Drag to look around."
      >
        <button
          type="button"
          className="btn"
          aria-expanded={choosing}
          aria-controls="sky-station"
          onClick={() => setChoosing((v) => !v)}
        >
          <Icon name="station" />
          Change place
        </button>
      </PageHead>
      {choosing ? (
        <section id="sky-station" className="panel" aria-label="Your place">
          <StationForm />
        </section>
      ) : null}

      <div className="sky-layout">
        <section className="sky-stage" data-mode="dark" aria-label="Sky">
          <SkyCanvas
            site={site}
            catalogue={catalogue}
            named={named}
            aim={aim}
            showFigures={showFigures}
            showSatellites={showSatellites}
            onPick={(i) => select(i === null ? null : (items?.[i]?.noradId ?? null))}
          />
          <fieldset className="sky-stage__toggles">
            <legend className="visually-hidden">Show</legend>
            <button
              type="button"
              className="btn btn--sm"
              aria-pressed={showFigures}
              onClick={() => setShowFigures((v) => !v)}
            >
              Constellations
            </button>
            <button
              type="button"
              className="btn btn--sm"
              aria-pressed={showSatellites}
              onClick={() => setShowSatellites((v) => !v)}
            >
              Satellites
            </button>
          </fieldset>
          {isDark ? null : (
            <div className="sky-stage__day">
              <p>
                {night === null
                  ? 'It does not get dark here within a day of this time.'
                  : 'The Sun is up or just set, so the stars are hidden.'}
              </p>
              {night === null ? null : (
                <button type="button" className="btn btn--primary" onClick={goToNight}>
                  <Icon name="moon" />
                  Go to tonight
                </button>
              )}
            </div>
          )}
        </section>

        <div className="column">
          <section className="panel" aria-labelledby="up-title">
            <div className="panel__head">
              <h2 id="up-title">
                <HeadIcon name="moon" />
                Moon and planets
              </h2>
              <span className="panel__meta">{upCount} above the horizon</span>
            </div>
            <ul className="sky-list">
              {bodies.map((b) => {
                const el = radToDeg(b.elevationRad);
                const up = el > 0;
                return (
                  <li key={b.name}>
                    <button
                      type="button"
                      className="sky-list__item"
                      disabled={!up}
                      onClick={() => setAim({ azimuthRad: b.azimuthRad, elevationRad: b.elevationRad })}
                    >
                      <span className="sky-list__name">
                        {b.name}
                        {b.name === 'Moon' ? (
                          <small>
                            {moonName(phase.illuminated, phase.waxing)}, {fixed(phase.illuminated * 100, 0)} %
                            lit
                          </small>
                        ) : null}
                      </span>
                      <span className="sky-list__where">
                        {up ? (
                          <>
                            {heightText(el)}, {compassPoint(b.azimuthRad)}
                            <small className="measured">{fixed(el, 0)}° up</small>
                          </>
                        ) : (
                          'below the horizon'
                        )}
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
            <p className="panel__foot">
              Pick one to face it. {night === null ? '' : isDark ? 'Dark until ' : 'Dark from '}
              {night === null ? null : (
                <span className="measured">
                  {utc(isDark ? night.end : night.start)} ({localClock(isDark ? night.end : night.start)})
                </span>
              )}
              {night === null ? '' : '.'}
            </p>
          </section>

          <section className="panel" aria-labelledby="watch-title">
            <div className="panel__head">
              <h2 id="watch-title">
                <HeadIcon name="satellite" />
                Worth going outside for
              </h2>
            </div>
            {latest.isError ? (
              <div className="state" role="alert">
                <p className="state__title">Satellites could not be loaded</p>
                <p className="field__error">{latest.error.message}</p>
              </div>
            ) : latest.isPending ? (
              <div className="state" role="status">
                <span className="loading-line">
                  <span className="spinner" aria-hidden="true" />
                  Loading orbits…
                </span>
              </div>
            ) : tooOld ? (
              <div className="state">
                <p className="state__title">Not listed: the orbit data is too old</p>
                <p>
                  It is from {utc(issEpochMs ?? 0)}. At more than {STALENESS_MAX_AGE_DAYS} days Kaksha cannot
                  say when a station will pass, so it does not guess. Refresh the data with{' '}
                  <code>pnpm ingest</code>.
                </p>
              </div>
            ) : passes.length === 0 ? (
              <div className="state">
                <p className="state__title">No visible passes in the next {PASS_WINDOW_DAYS} days</p>
                <p>
                  A pass shows only while your sky is dark and the satellite is still in sunlight, which comes
                  and goes over weeks.
                </p>
              </div>
            ) : (
              <ul className="sky-list">
                {passes.slice(0, PASSES_SHOWN).map(({ noradId, name, pass }) => (
                  <li key={`${noradId}-${pass.rise.t}`}>
                    <button type="button" className="sky-list__item" onClick={() => showPass(noradId, pass)}>
                      <span className="sky-list__name">
                        {name}
                        <small className="measured">
                          {utc(pass.rise.t)} ({localClock(pass.rise.t)})
                        </small>
                      </span>
                      <span className="sky-list__where">
                        {compassPoint(pass.rise.azimuthRad)} to {compassPoint(pass.set.azimuthRad)}
                        <small>{heightText(radToDeg(pass.culmination.elevationRad))}</small>
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
            <p className="panel__foot">
              The Space Station, Tiangong and Hubble, while they are sunlit and your sky is dark. Pick one to
              see it at its highest. Weather is not considered. Other satellites:{' '}
              <Link to="/passes">pass planner</Link>.
            </p>
          </section>
          {issEpochMs === null || tooOld ? null : <DataAgeNote epochMs={issEpochMs} atMs={tMs} />}
        </div>
      </div>

      <TimeBar />
      <footer className="footer">
        <div className="footer__inner">
          <p>
            Stars: Yale Bright Star Catalogue, 5th ed., to <Term term="magnitude">magnitude</Term> 5.5, about
            what a dark site shows; a city shows far fewer. Moon and planets: astronomy-engine, within 0.03°
            of JPL DE421 through Skyfield. Satellites: CelesTrak element sets with SGP4, screening-grade;
            solid while sunlit, faint in the Earth’s shadow, and most are too dim to see. Heights ignore
            refraction (0.5° at the horizon). The Sun and Moon are drawn larger than life, and constellation
            lines are a drawing aid.
          </p>
          <p className="footer__links">
            <Link to="/limits">Known limits</Link>
            <Link to="/sources">Data sources</Link>
          </p>
        </div>
      </footer>
    </main>
  );
}
