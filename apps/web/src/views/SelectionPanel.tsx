/**
 * The selected object: where it is at the view time and the element set behind it
 * (source, epoch, age, and the measured position uncertainty at that age, spec HIST-05),
 * with links to its passes, history and the workbench.
 */
import {
  derivedElements,
  ecefToGeodetic,
  orbitClass,
  propagateTeme,
  radToDeg,
  type Sgp4Satellite,
  STALENESS_MAX_AGE_DAYS,
  satelliteStaleness,
  temeToEcef,
  utcMs,
} from '@kaksha/astro';
import type { ElementSet } from '@kaksha/shared';
import { ommFromElementSet } from '@kaksha/shared';
import { Link } from 'react-router';
import { age, fixed, km2, latitude, longitude, utc, withUnit } from '../lib/format.ts';
import { useKaksha } from '../state/store.ts';

type Props = {
  readonly element: ElementSet | null;
  readonly satellite: Sgp4Satellite | null;
  readonly tMs: number;
};

export function SelectionPanel({ element, satellite, tMs }: Props) {
  const select = useKaksha((s) => s.select);
  if (element === null || satellite === null) {
    return (
      <section className="panel" aria-label="Selected satellite">
        <div className="state">
          <p className="state__title">No satellite selected</p>
          <p>Click a point on the globe or map, or search by name or catalogue number.</p>
        </div>
      </section>
    );
  }

  const t = utcMs(tMs);
  const result = propagateTeme(satellite, t);
  const geo = result.ok
    ? ecefToGeodetic(temeToEcef(result.state.posTemeKm, result.state.velTemeKmS, t).posEcefKm)
    : null;
  const d = derivedElements(satellite);
  const staleness = satelliteStaleness(satellite, t);
  const u = staleness.uncertainty;
  const workbench = `/workbench?${new URLSearchParams({
    elements: JSON.stringify(ommFromElementSet(element)),
    t: new Date(tMs).toISOString(),
  })}`;

  return (
    <section className="panel" aria-label="Selected satellite">
      <header className="panel__head">
        <h2>{element.objectName ?? `Catalogue ${element.noradId}`}</h2>
        <button type="button" className="btn" onClick={() => select(null)}>
          Clear
        </button>
      </header>
      <div className="panel__body">
        <dl className="facts">
          <dt>Catalogue number</dt>
          <dd className="measured">{element.noradId}</dd>
          <dt>International designator</dt>
          <dd className="measured">{element.objectId ?? 'not published'}</dd>
          <dt>Orbit class</dt>
          <dd>{orbitClass(d)}</dd>
          {geo ? (
            <>
              <dt>Sub-satellite point</dt>
              <dd className="measured">
                {latitude(radToDeg(geo.latRad))}, {longitude(radToDeg(geo.lonRad))}
              </dd>
              <dt>Height above WGS-84</dt>
              <dd className="measured">{withUnit(geo.altKm, 1, 'km')}</dd>
            </>
          ) : (
            <>
              <dt>Position</dt>
              <dd>SGP4 cannot propagate this element set to the view time.</dd>
            </>
          )}
          <dt>Perigee × apogee (mean)</dt>
          <dd className="measured">
            {fixed(d.perigeeAltKm, 0)} × {withUnit(d.apogeeAltKm, 0, 'km')}
          </dd>
          <dt>Inclination</dt>
          <dd className="measured">{fixed(d.inclinationDeg, 2)}°</dd>
          <dt>Period</dt>
          <dd className="measured">{withUnit(d.periodMin, 1, 'min')}</dd>
          <dt>Position uncertainty at this age</dt>
          <dd>
            {u !== null ? (
              <>
                typical <span className="measured">{km2(u.p50Km)}</span>, 95&nbsp;% within{' '}
                <span className="measured">{km2(u.p95Km)}</span>
              </>
            ) : staleness.regime === 'unmeasured' ? (
              'not measured for this kind of orbit'
            ) : (
              `not measured beyond ${STALENESS_MAX_AGE_DAYS} days from epoch`
            )}
          </dd>
        </dl>
        <p className="panel__meta">
          Element set from {element.source === 'celestrak' ? 'CelesTrak' : 'Space-Track (local only)'}, epoch{' '}
          {utc(Date.parse(element.epoch))}. The view time is {age(tMs - Date.parse(element.epoch))}. Model:
          SGP4. Uncertainty: position drift against later element sets, measured on Kaksha's tracked objects;
          the sphere on the globe has the 95&nbsp;% radius. A manoeuvre after the epoch is not included.
        </p>
        <div className="button-row">
          <Link className="btn" to={`/passes?sat=${element.noradId}`}>
            Passes
          </Link>
          <Link className="btn" to={`/sat/${element.noradId}`}>
            Orbit history
          </Link>
          <Link className="btn" to={workbench}>
            Workbench
          </Link>
          <a className="btn" href={`/v1/satellites/${element.noradId}/czml`} download>
            CZML for Cesium
          </a>
        </div>
      </div>
    </section>
  );
}
