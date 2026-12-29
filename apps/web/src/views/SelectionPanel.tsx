/**
 * The selected object: where it is at the view time and the element set behind it
 * (source, epoch, age, and the measured position uncertainty at that age, spec HIST-05),
 * with links to its passes, history and the workbench.
 */
import {
  derivedElements,
  ecefToGeodetic,
  isSunlit,
  magnitude,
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
import { geoContains } from 'd3-geo';
import { Link } from 'react-router';
import { Icon } from '../components/Icon.tsx';
import { Term } from '../components/Term.tsx';
import { age, fixed, km2, latitude, longitude, utc, withUnit } from '../lib/format.ts';
import { land } from '../lib/land.ts';
import { motionText, NOTABLE, type OrbitFacts, whereText } from '../lib/story.ts';
import { useKaksha } from '../state/store.ts';

type Props = {
  readonly element: ElementSet;
  readonly satellite: Sgp4Satellite | null;
  readonly tMs: number;
};

export function SelectionPanel({ element, satellite, tMs }: Props) {
  const select = useKaksha((s) => s.select);
  if (satellite === null) {
    return (
      <section className="panel" aria-label="Selected satellite">
        <div className="state">
          <p className="state__title">{element.objectName ?? `Catalogue ${element.noradId}`}</p>
          <p>SGP4 cannot load this element set, so its position is unknown.</p>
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
  const facts: OrbitFacts | null =
    result.ok && geo !== null
      ? {
          orbitClass: orbitClass(d),
          altKm: geo.altKm,
          speedKmS: magnitude(result.state.velTemeKmS),
          periodMin: d.periodMin,
          sunlit: isSunlit(result.state.posTemeKm, t),
          overLand: geoContains(land, [radToDeg(geo.lonRad), radToDeg(geo.latRad)]),
        }
      : null;
  const note = NOTABLE.find((n) => n.noradId === element.noradId)?.note;
  const workbench = `/workbench?${new URLSearchParams({
    elements: JSON.stringify(ommFromElementSet(element)),
    t: new Date(tMs).toISOString(),
  })}`;

  return (
    <section className="panel" aria-label="Selected satellite">
      <div className="panel__body">
        <header className="sat-head">
          <div className="sat-head__row">
            <h2 className="sat-head__name">{element.objectName ?? `Catalogue ${element.noradId}`}</h2>
            <button
              type="button"
              className="btn btn--ghost btn--icon"
              onClick={() => select(null)}
              aria-label="Clear"
              title="Clear the selection"
            >
              <Icon name="close" />
            </button>
          </div>
          <dl className="sat-head__ids">
            <div>
              <dt className="visually-hidden">Catalogue number</dt>
              <dd className="measured">{element.noradId}</dd>
            </div>
            <div>
              <dt className="visually-hidden">International designator</dt>
              <dd className="measured">{element.objectId ?? 'not published'}</dd>
            </div>
            <div>
              <dt className="visually-hidden">Orbit class</dt>
              <dd>{orbitClass(d)}</dd>
            </div>
          </dl>
        </header>
        {note === undefined ? null : <p className="sat-note">{note}</p>}
        {facts === null ? null : (
          <p className="sat-story">
            <strong>{whereText(facts)}</strong> {motionText(facts)}
          </p>
        )}
        <dl className="readout">
          {geo ? (
            <>
              <div>
                <dt>Height above WGS-84</dt>
                <dd>{withUnit(geo.altKm, 1, 'km')}</dd>
              </div>
              <div>
                <dt>Sub-satellite point</dt>
                <dd>
                  {latitude(radToDeg(geo.latRad))}
                  <br />
                  {longitude(radToDeg(geo.lonRad))}
                </dd>
              </div>
            </>
          ) : (
            <div className="readout__wide">
              <dt>Position</dt>
              <dd>
                <small>SGP4 cannot propagate this element set to the view time.</small>
              </dd>
            </div>
          )}
          <div className="readout__wide">
            <dt>
              Lowest × highest point (<Term term="perigee">perigee</Term> × <Term term="apogee">apogee</Term>,
              mean)
            </dt>
            <dd>
              {fixed(d.perigeeAltKm, 0)} × {withUnit(d.apogeeAltKm, 0, 'km')}
            </dd>
          </div>
          <div>
            <dt>
              <Term term="inclination">Inclination</Term>
            </dt>
            <dd>{fixed(d.inclinationDeg, 2)}°</dd>
          </div>
          <div>
            <dt>
              <Term term="period">Period</Term>
            </dt>
            <dd>{withUnit(d.periodMin, 1, 'min')}</dd>
          </div>
        </dl>
        <div className="sat-uncertainty">
          <span className="sat-uncertainty__label">How far off it may be, at this data age</span>
          <span>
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
          </span>
        </div>
        <div className="sat-actions">
          <Link className="btn" to={`/passes?sat=${element.noradId}`}>
            When can I see it?
          </Link>
          <Link className="btn" to={`/sat/${element.noradId}`}>
            Has it moved orbit?
          </Link>
          <Link className="btn" to={workbench}>
            Check the maths
          </Link>
          <a className="btn" href={`/v1/satellites/${element.noradId}/czml`} download>
            <Icon name="download" />
            Export CZML
          </a>
        </div>
      </div>
      <p className="panel__foot">
        Element set from {element.source === 'celestrak' ? 'CelesTrak' : 'Space-Track (local only)'}, epoch{' '}
        {utc(Date.parse(element.epoch))}. The view time is {age(tMs - Date.parse(element.epoch))}. Model:
        SGP4. Uncertainty: position drift against later element sets, measured on Kaksha's tracked objects;
        the sphere on the globe has the 95&nbsp;% radius. A manoeuvre after the epoch is not included.
      </p>
    </section>
  );
}
