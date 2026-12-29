/**
 * Reentry range for one object (spec HIST-04), with the space weather it was made under
 * (spec ING-07). A range, never a single date; it says what it assumes.
 */
import type { DecayResponse, SpaceWeather } from '@kaksha/shared';
import { useDecay, useSpaceWeather } from '../app/api.ts';
import { HeadIcon } from '../components/Icon.tsx';
import { fixed, utc, withUnit } from '../lib/format.ts';

const DAY_MS = 86_400_000;
type OutOfScope = Extract<NonNullable<DecayResponse['estimate']>, { status: 'out-of-scope' }>['reason'];
const REASON: Record<OutOfScope, string> = {
  'too-few-samples': 'Too few element sets since the last manoeuvre to fit a decay rate.',
  eccentric: 'The orbit is too eccentric for this model, which assumes a near-circular orbit (e ≤ 0.005).',
  'above-model':
    'The orbit is above 1,000 km, the top of the density table; drag there is too slow to estimate.',
  'below-model': 'The latest element set is already below 120 km, the height the model treats as reentry.',
};

/** Whole days for long ranges; minutes when the range is under three days. Times are UTC. */
function when(ms: number, short: boolean): string {
  return short
    ? new Date(ms).toISOString().slice(0, 16).replace('T', ' ')
    : new Date(ms).toISOString().slice(0, 10);
}

function Estimate({ data, nowMs }: { readonly data: DecayResponse; readonly nowMs: number }) {
  const e = data.estimate;
  if (e === null) {
    return (
      <p>
        No estimate: decay is estimated only for the tracked objects, which keep a history of element sets.
      </p>
    );
  }
  if (e.status === 'out-of-scope') return <p>No estimate. {REASON[e.reason]}</p>;
  const epochMs = Date.parse(e.elementEpoch);
  const fit =
    e.status === 'estimated'
      ? `Mean height ${withUnit(e.meanAltKm, 1, 'km')} at ${utc(epochMs)}, falling ${withUnit(e.decayRateKmPerDay, 3, 'km')} a day (fitted over ${e.fitWindowDays} days, ${e.fitSamples} element sets).`
      : `Mean height ${withUnit(e.meanAltKm, 1, 'km')} at ${utc(epochMs)}.`;
  const since =
    e.sinceManoeuvre === null
      ? ' Assumes no manoeuvre from now on.'
      : ` Fitted only on element sets after the manoeuvre detected at ${utc(Date.parse(e.sinceManoeuvre))}; assumes no further manoeuvre.`;

  if (e.status === 'not-before') {
    return (
      <>
        <p className="decay-range">
          Reentry not expected before <span className="measured">{when(Date.parse(e.earliest), false)}</span>{' '}
          UTC
        </p>
        <p>
          The decay is too slow to measure against the fit noise in the history available, so no upper bound
          is given. {fit}
          {since}
        </p>
      </>
    );
  }

  const earliestMs = Date.parse(e.earliest);
  const latestMs = Date.parse(e.latest);
  const short = latestMs - earliestMs < 3 * DAY_MS;
  return (
    <>
      <p className="decay-range">
        {e.sinceManoeuvre === null ? 'Reentry expected' : 'If it never manoeuvres again, reentry'} between{' '}
        <span className="measured">{when(earliestMs, short)}</span> and{' '}
        <span className="measured">{when(latestMs, short)}</span> UTC
      </p>
      {latestMs < nowMs ? (
        <p className="notice">
          This range has passed and no newer element set has arrived since {utc(epochMs)}: the object has
          probably reentered.
        </p>
      ) : null}
      <p>
        {fit}
        {since} The range is where the reentry fell in 8 of 10 past cases with a similar time remaining
        (calibrated on 12 known reentries; on 12 others it held 91&nbsp;% of the time).
      </p>
    </>
  );
}

function Weather({ data }: { readonly data: SpaceWeather }) {
  const kp = data.kp.at(-1);
  const flux = data.f107.at(-1);
  if (kp === undefined && flux === undefined)
    return <p className="panel__meta">No space weather stored yet.</p>;
  const maxKp = data.kp.reduce((m, k) => Math.max(m, k.kp), 0);
  return (
    <p className="panel__meta">
      Space weather ({data.source}):{' '}
      {flux ? (
        <>
          10.7&nbsp;cm solar flux <span className="measured">{fixed(flux.fluxSfu, 0)}</span>&nbsp;sfu at{' '}
          {utc(Date.parse(flux.time))}
        </>
      ) : null}
      {flux && kp ? '; ' : null}
      {kp ? (
        <>
          planetary Kp <span className="measured">{fixed(kp.kp, 2)}</span> for the 3 hours from{' '}
          {utc(Date.parse(kp.time))}, highest in 7 days <span className="measured">{fixed(maxKp, 2)}</span>
        </>
      ) : null}
      . Higher flux and geomagnetic storms heat the upper atmosphere and speed up decay. The estimate does not
      forecast them, which is why it is a range.
    </p>
  );
}

export function DecayPanel({ noradId }: { readonly noradId: number }) {
  const decay = useDecay(noradId);
  const weather = useSpaceWeather(7);
  return (
    <section className="panel" aria-labelledby="decay-title">
      <div className="panel__head">
        <h2 id="decay-title">
          <HeadIcon name="decay" />
          Orbital decay
        </h2>
        <span className="panel__meta">Model {decay.data?.modelVersion ?? '—'}</span>
      </div>
      <div className="panel__body">
        {decay.isPending ? (
          <span className="loading-line" role="status">
            <span className="spinner" aria-hidden="true" />
            Loading estimate…
          </span>
        ) : decay.isError ? (
          <p className="field__error">{decay.error.message}</p>
        ) : (
          <Estimate data={decay.data} nowMs={Date.now()} />
        )}
        {weather.data ? <Weather data={weather.data} /> : null}
      </div>
    </section>
  );
}
