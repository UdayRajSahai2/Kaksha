/**
 * Conjunctions for one primary (spec CONJ-01 to CONJ-06, WEB-11): close approaches over the
 * next days from the latest screening, the secondary's position in the primary's RTN frame,
 * and, on a local instance, the matching public CDM with its own probability of collision.
 * Kaksha computes miss distance only: no covariance, no Pc.
 */
import { SCREENED_PRIMARIES } from '@kaksha/shared';
import { Link, useSearchParams } from 'react-router';
import { useConjunctions } from '../app/api.ts';
import { RtnPlot } from '../charts/RtnPlot.tsx';
import { HeadIcon, Icon } from '../components/Icon.tsx';
import { PageHead } from '../components/PageHead.tsx';
import { Term } from '../components/Term.tsx';
import { fixed, utc } from '../lib/format.ts';

const DEFAULT_PRIMARY = 25544;

const ageDays = (fromIso: string, toIso: string) => (Date.parse(toIso) - Date.parse(fromIso)) / 86_400_000;

export function ConjunctionsView() {
  const [params] = useSearchParams();
  const parsed = Number(params.get('sat') ?? DEFAULT_PRIMARY);
  const primaryId = Number.isInteger(parsed) && parsed > 0 ? parsed : DEFAULT_PRIMARY;
  const result = useConjunctions(primaryId);
  const data = result.data;
  const items = data?.items ?? [];
  const local = items.some((i) => i.cdm !== null || i.secondarySource === 'spacetrack');
  const closest = [...items].sort((a, b) => a.missKm - b.missKm)[0];
  const windowEnd = data?.screenedTo == null ? null : Date.parse(data.screenedTo);
  const past = windowEnd !== null && windowEnd < Date.now();
  const named = SCREENED_PRIMARIES.find((p) => p.noradId === primaryId)?.name;

  return (
    <main id="main" className="container main conjunctions-view">
      <PageHead
        title="Close approaches"
        lead={`What passes near ${named ?? `catalogue ${primaryId}`} in orbit, how near, and how fast.`}
        notice={
          <>
            Positions from public <Term term="element set">element sets</Term> are off by a kilometre or more,
            so a miss distance here is a <Term term="screening-grade">screening result</Term>, not a collision
            risk. Kaksha gives no probability of collision: that needs a real{' '}
            <Term term="covariance">covariance</Term>. Not for operational use.
          </>
        }
      >
        <nav className="segmented" aria-label="Primary">
          {SCREENED_PRIMARIES.map((p) => (
            <Link
              key={p.noradId}
              className="btn"
              to={`/conjunctions?sat=${p.noradId}`}
              aria-current={p.noradId === primaryId ? 'page' : undefined}
            >
              {p.name}
            </Link>
          ))}
        </nav>
      </PageHead>
      {result.isPending ? (
        <section className="panel">
          <div className="state" role="status">
            <span className="loading-line">
              <span className="spinner" aria-hidden="true" />
              Loading screening…
            </span>
          </div>
        </section>
      ) : result.isError ? (
        <section className="panel">
          <div className="state" role="alert">
            <p className="state__title">The screening could not be loaded</p>
            <p className="field__error">{result.error.message}</p>
          </div>
        </section>
      ) : data?.screenedFrom === null || data === undefined ? (
        <section className="panel">
          <div className="state">
            <p className="state__title">Not screened yet</p>
            <p>
              The worker screens {SCREENED_PRIMARIES.map((p) => p.name).join(', ')} every 8 hours. For another
              object, run <code>pnpm screen --sat {primaryId}</code> on the server.
            </p>
          </div>
        </section>
      ) : (
        <>
          {past ? (
            <p className="notice notice--warn" role="status">
              <Icon name="limits" />
              <span>
                <strong>Past screening. </strong>
                This one ended {utc(windowEnd)}; nothing after that has been checked. The worker screens again
                once new orbit data is in.
              </span>
            </p>
          ) : null}
          {closest === undefined ? null : (
            <div className="answer">
              <p className="answer__main">
                Closest: {closest.secondaryName ?? `catalogue ${closest.secondaryId}`},{' '}
                <span className="nowrap">{fixed(closest.missKm, 1)} km</span> away
              </p>
              <p className="answer__more">
                At {utc(Date.parse(closest.tca))}, with the two closing at {fixed(closest.relSpeedKmS, 1)}{' '}
                km/s. The prediction rests on orbit data up to{' '}
                {fixed(
                  Math.max(
                    ageDays(closest.primaryEpoch, closest.tca),
                    ageDays(closest.secondaryEpoch, closest.tca),
                  ),
                  1,
                )}{' '}
                days old by then.
              </p>
            </div>
          )}
          <section className="panel" aria-labelledby="rtn-title">
            <div className="panel__head">
              <h2 id="rtn-title">
                <HeadIcon name="target" />
                Where they pass
              </h2>
              <span className="panel__meta">
                {items.length} within {fixed(data.thresholdKm ?? 0, 0)}&nbsp;km,{' '}
                {utc(Date.parse(data.screenedFrom))} to {utc(Date.parse(data.screenedTo ?? ''))}
              </span>
            </div>
            <div className="panel__body">
              {items.length === 0 ? (
                <div className="state">
                  <p className="state__title">No close approaches in this window</p>
                  <p>Nothing came within {fixed(data.thresholdKm ?? 0, 0)} km of the primary.</p>
                </div>
              ) : (
                <>
                  <RtnPlot items={items} limitKm={data.thresholdKm ?? 10} />
                  <p className="panel__meta">
                    Each mark is a secondary at its time of closest approach, relative to the primary at the
                    centre: transverse (along-track) across, radial or cross-track up.
                    {local ? ' Squares have a matching public CDM.' : ''}
                  </p>
                </>
              )}
            </div>
          </section>
          {items.length > 0 ? (
            <section className="panel" aria-labelledby="list-title">
              <div className="panel__head">
                <h2 id="list-title">
                  <HeadIcon name="conjunction" />
                  Close approaches
                </h2>
                <span className="panel__meta">Model {data.modelVersion}</span>
              </div>
              <div className="table-wrap">
                <table className="table">
                  <thead>
                    <tr>
                      <th scope="col">
                        <Term term="TCA">TCA</Term> (UTC)
                      </th>
                      <th scope="col">Secondary</th>
                      <th scope="col" className="num">
                        Miss, km
                      </th>
                      <th scope="col" className="num">
                        Speed, km/s
                      </th>
                      <th scope="col" className="num">
                        <Term term="RTN">R / T / N</Term>, km
                      </th>
                      <th scope="col" className="num">
                        <Term term="epoch">Element age</Term>, d
                      </th>
                      {local ? <th scope="col">Public CDM (local)</th> : null}
                    </tr>
                  </thead>
                  <tbody>
                    {items.map((i) => (
                      <tr key={`${i.secondaryId}-${i.tca}`}>
                        <th scope="row" className="measured">
                          {utc(Date.parse(i.tca))}
                        </th>
                        <td>
                          {i.secondaryName ?? 'Unnamed'}{' '}
                          <span className="measured panel__meta">{i.secondaryId}</span>
                        </td>
                        <td className="num">
                          <strong>{fixed(i.missKm, 2)}</strong>
                        </td>
                        <td className="num">{fixed(i.relSpeedKmS, 2)}</td>
                        <td className="num">
                          {fixed(i.rtnKm.rKm, 2)} / {fixed(i.rtnKm.tKm, 2)} / {fixed(i.rtnKm.nKm, 2)}
                        </td>
                        <td className="num">
                          {fixed(
                            Math.max(ageDays(i.primaryEpoch, i.tca), ageDays(i.secondaryEpoch, i.tca)),
                            1,
                          )}
                        </td>
                        {local ? (
                          <td>
                            {i.cdm === null
                              ? 'none'
                              : `${i.cdm.minRangeKm === null ? '?' : fixed(i.cdm.minRangeKm, 3)} km, Pc ${i.cdm.pc === null ? 'not given' : i.cdm.pc.toExponential(1)} (18 SDS)`}
                          </td>
                        ) : null}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          ) : null}
        </>
      )}
      <footer className="footer">
        <div className="footer__inner">
          <p>
            Screened with model {data?.modelVersion ?? '—'}: SGP4 on the newest element set of each object, a
            60 s time grid, closest approach refined to 1 ms. Element age is the older of the pair at TCA.
            Sources: CelesTrak GP data
            {local ? ', and Space-Track catalogue and public CDMs (this local instance only)' : ''}.{' '}
            <Link to="/limits">Known limits</Link>
          </p>
        </div>
      </footer>
    </main>
  );
}
