import {
  compassPoint,
  deg,
  type Pass,
  predictPasses,
  type Rad,
  radToDeg,
  type Sgp4Satellite,
  utcMs,
} from '@kaksha/astro';
import { type CSSProperties, useMemo, useState } from 'react';
import { fixed, localClock, utc } from '../lib/format.ts';
import { passSamples } from '../lib/passSamples.ts';
import { LIGHT_LABEL, passLight, passSentence } from '../lib/passStory.ts';
import { siteOf } from '../lib/station.ts';
import { useKaksha } from '../state/store.ts';
import { HeadIcon } from './Icon.tsx';
import { PassCurves, SkyPlot } from './PassPlots.tsx';
import { StationForm } from './StationForm.tsx';
import { Term } from './Term.tsx';

const HOUR_MS = 3_600_000;

const azText = (angle: Rad) => `${compassPoint(angle)} ${fixed(radToDeg(angle), 0)}°`;

/**
 * Passes of one satellite over the store's ground station (spec PASS-01 to PASS-03, DOP-01),
 * computed in the browser with packages/astro: the station never leaves this browser.
 */
export function PassesPanel({
  satellite,
  tMs,
  windowHours,
}: {
  readonly satellite: Sgp4Satellite | null;
  readonly tMs: number;
  readonly windowHours: number;
}) {
  const stationSettings = useKaksha((s) => s.station);
  const [frequencyMhz, setFrequencyMhz] = useState('437');
  const [selected, setSelected] = useState(0);
  const windowStart = Math.floor(tMs / 60_000) * 60_000;
  const observer = useMemo(() => siteOf(stationSettings), [stationSettings]);
  const maskDeg = stationSettings.maskDeg;

  const passes: Pass[] = useMemo(() => {
    if (!satellite) return [];
    return predictPasses(
      satellite,
      observer,
      utcMs(windowStart),
      utcMs(windowStart + windowHours * HOUR_MS),
      {
        minElevation: deg(maskDeg),
      },
    );
  }, [satellite, observer, maskDeg, windowStart, windowHours]);

  const current = passes[selected] ?? passes[0];
  const samples = satellite && current ? passSamples(satellite, observer, current) : [];
  const freq = Number(frequencyMhz);
  const next = passes[0];

  return (
    <section className="panel" aria-labelledby="passes-title">
      <div className="panel__head">
        <h2 id="passes-title">
          <HeadIcon name="station" />
          Passes over {stationSettings.name}
        </h2>
        <span className="panel__meta">Next {windowHours} h from the chosen time</span>
      </div>
      {next === undefined ? null : (
        <div className="panel__body answer" role="status">
          <p className="answer__main">
            {next.clippedByWindow && next.rise.t <= windowStart ? (
              <>
                In view now, until <span className="nowrap">{utc(next.set.t)}</span>
              </>
            ) : (
              <>
                Next pass: <span className="nowrap">{utc(next.rise.t)}</span>{' '}
                <span className="answer__aside">({localClock(next.rise.t)})</span>
              </>
            )}
          </p>
          <p className="answer__more">{passSentence(next, passLight(next, observer))}</p>
        </div>
      )}
      <StationForm />
      {!satellite ? null : passes.length === 0 ? (
        <div className="state" role="status">
          <p className="state__title">
            No passes above {maskDeg}° in the next {windowHours} hours
          </p>
          <p>
            Lower the <Term term="elevation mask">mask</Term>, or check the orbit: a geostationary satellite
            never rises or sets.
          </p>
        </div>
      ) : (
        <>
          <div className="table-wrap">
            <table className="table">
              <caption className="visually-hidden">Passes in the next {windowHours} hours</caption>
              <thead>
                <tr>
                  <th scope="col">Rise (UTC)</th>
                  <th scope="col" className="num">
                    Rises in
                  </th>
                  <th scope="col" className="num">
                    <Term term="elevation">Max elevation</Term>
                  </th>
                  <th scope="col" className="num">
                    Sets in
                  </th>
                  <th scope="col" className="num">
                    Duration
                  </th>
                  <th scope="col">Visible to the eye</th>
                  <th scope="col">Detail</th>
                </tr>
              </thead>
              <tbody>
                {passes.map((p, i) => (
                  <tr key={Number(p.rise.t)} className={p === current ? 'is-selected' : undefined}>
                    <th scope="row" className="measured">
                      {p.clippedByWindow && i === 0 ? 'In progress' : utc(p.rise.t)}
                    </th>
                    <td className="num">{azText(p.rise.azimuthRad)}</td>
                    <td className="num">
                      <span className="bar-figure">
                        <span className="bar-figure__bar" aria-hidden="true">
                          <span
                            style={
                              { '--fraction': radToDeg(p.culmination.elevationRad) / 90 } as CSSProperties
                            }
                          />
                        </span>
                        {fixed(radToDeg(p.culmination.elevationRad), 1)}°
                      </span>
                    </td>
                    <td className="num">{azText(p.set.azimuthRad)}</td>
                    <td className="num">
                      {fixed(p.durationS / 60, 1)}
                      {' '}min
                    </td>
                    <td>
                      {p.visible ? (
                        <span className="chip chip--ok">{LIGHT_LABEL.visible}</span>
                      ) : (
                        <span className="panel__meta">{LIGHT_LABEL[passLight(p, observer)]}</span>
                      )}
                    </td>
                    <td>
                      <button
                        type="button"
                        className="btn btn--sm"
                        aria-pressed={p === current}
                        onClick={() => setSelected(i)}
                      >
                        Show
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {current && samples.length > 1 && (
            <div className="panel__body pass-detail">
              <SkyPlot samples={samples} maskDeg={maskDeg} />
              <div className="pass-curves">
                <div className="field">
                  <label className="field__label" htmlFor="frequency">
                    Downlink frequency (MHz)
                  </label>
                  <input
                    id="frequency"
                    className="input"
                    inputMode="decimal"
                    value={frequencyMhz}
                    onChange={(e) => setFrequencyMhz(e.target.value)}
                  />
                </div>
                {Number.isFinite(freq) && freq > 0 ? (
                  <PassCurves samples={samples} frequencyMhz={freq} />
                ) : (
                  <p className="field__error">Enter a frequency above 0 MHz.</p>
                )}
              </div>
            </div>
          )}
        </>
      )}
      <p className="panel__foot">
        Coarse 30 s step, rise, set and peak refined to 1 ms; checked against Skyfield to 0.17 s. Elevation is
        geometric (no refraction). Visible means the satellite is sunlit (cylindrical shadow) while the Sun is
        6° or more below the station’s horizon.
      </p>
    </section>
  );
}
