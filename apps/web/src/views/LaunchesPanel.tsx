/**
 * Launches (spec MAP-03, MAP-04): Launch Library 2's nearest orbital launches with a T-minus
 * no finer than each NET's precision, status changes pushed over SSE without a reload, and the
 * flown launches with the SATCAT objects matched to each. Names, sites and vehicles open their
 * detail panels (MAP-05). The countdown runs on this device's clock, not the map's view time.
 */
import { type Launch, LL2_SOURCE, NET_PRECISIONS, type RecentLaunch } from '@kaksha/shared';
import { useEffect, useState } from 'react';
import { Link } from 'react-router';
import {
  type StreamState,
  useLaunches,
  useLaunchSites,
  useLaunchStream,
  useRecentLaunches,
} from '../app/api.ts';
import { HeadIcon, Icon } from '../components/Icon.tsx';
import { utc } from '../lib/format.ts';
import { netDisplay, netHasPassed } from '../lib/tminus.ts';
import { DetailButton } from './DetailPanel.tsx';

const SHOWN = 12;
const CHANGES_SHOWN = 5;
const DAY_MS = 86_400_000;
type Tab = 'upcoming' | 'recent';

function useNow(periodMs: number): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), periodMs);
    return () => clearInterval(id);
  }, [periodMs]);
  return now;
}

function StatusChip({ status }: { readonly status: Launch['status'] }) {
  const glyph = status.abbrev === 'Success' ? '✓' : /Failure/.test(status.abbrev) ? '✕' : null;
  return (
    <span className={status.abbrev === 'Success' ? 'chip chip--ok' : 'chip'} title={status.name}>
      {glyph === null ? null : <span aria-hidden="true">{glyph}</span>}
      {status.abbrev}
    </span>
  );
}

const STREAM_TEXT: Record<StreamState, string> = {
  connecting: 'Connecting to status updates…',
  open: 'Live: status changes appear here without a reload',
  retrying: 'Status updates disconnected; retrying (the list still refreshes every 5 minutes)',
};

/** "Provider · Vehicle · Orbit", with the vehicle opening its panel when LL2 gives its id. */
function LaunchMeta({ launch }: { readonly launch: Launch }) {
  return (
    <span className="panel__meta">
      {launch.provider === null ? '' : `${launch.provider} · `}
      {launch.rocket === null ? null : launch.vehicleId === null ? (
        launch.rocket
      ) : (
        <DetailButton to={{ kind: 'vehicle', id: launch.vehicleId }}>{launch.rocket}</DetailButton>
      )}
      {launch.orbit === null ? '' : ` · ${launch.orbit}`}
    </span>
  );
}

function SiteCell({ launch, siteName }: { readonly launch: Launch; readonly siteName: Map<number, string> }) {
  const name = launch.siteId === null ? undefined : siteName.get(launch.siteId);
  return (
    <td>
      {launch.siteId === null || name === undefined ? (
        (name ?? '—')
      ) : (
        <DetailButton to={{ kind: 'site', id: launch.siteId }}>{name}</DetailButton>
      )}
      {launch.padName === null ? null : <span className="panel__meta">{launch.padName}</span>}
    </td>
  );
}

function MatchCell({ launch }: { readonly launch: RecentLaunch }) {
  const m = launch.match;
  if (m === null) return <td className="panel__meta">Not matched yet</td>;
  if (m.outcome === 'matched' && m.designator !== null && m.confidence !== null) {
    return (
      <td>
        <span className="measured">{m.designator}</span>
        <span className="panel__meta">
          {launch.objects} {launch.objects === 1 ? 'object' : 'objects'}, {m.confidence} confidence
        </span>
      </td>
    );
  }
  return (
    <td className="panel__meta">
      {m.outcome === 'ambiguous' ? `Ambiguous (${m.candidates} groups fit)` : 'None catalogued yet'}
    </td>
  );
}

function RecentTable({ siteName }: { readonly siteName: Map<number, string> }) {
  const recent = useRecentLaunches(true);
  const [all, setAll] = useState(false);
  if (recent.isError) {
    return (
      <div className="state" role="alert">
        <p className="state__title">Flown launches could not be loaded</p>
        <p className="field__error">{recent.error.message}</p>
      </div>
    );
  }
  const data = recent.data;
  if (data === undefined) {
    return (
      <div className="state state--center" role="status">
        <span className="spinner" aria-hidden="true" />
        <p className="state__title">Loading flown launches…</p>
      </div>
    );
  }
  if (data.items.length === 0) {
    return (
      <div className="state">
        <p className="state__title">No flown launches downloaded yet</p>
        <p>
          Run <code>pnpm ingest</code> once; the worker then refreshes them daily.
        </p>
      </div>
    );
  }
  const shown = all ? data.items : data.items.slice(0, SHOWN);
  return (
    <>
      <div className="table-wrap">
        <table className="table launches-table">
          <thead>
            <tr>
              <th scope="col">Launched</th>
              <th scope="col">Launch</th>
              <th scope="col">Site</th>
              <th scope="col">SATCAT group</th>
            </tr>
          </thead>
          <tbody>
            {shown.map((l) => (
              <tr key={l.id}>
                <td className="measured">
                  {utc(Date.parse(l.net)).slice(0, 16)}
                  <span className="panel__meta">
                    <StatusChip status={l.status} />
                  </span>
                </td>
                <th scope="row" className="launches-table__name">
                  <DetailButton to={{ kind: 'launch', id: l.id }}>{l.name}</DetailButton>
                  <LaunchMeta launch={l} />
                </th>
                <SiteCell launch={l} siteName={siteName} />
                <MatchCell launch={l} />
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {data.items.length > SHOWN ? (
        <div className="panel__body industry-more">
          <button type="button" className="btn btn--ghost btn--sm" onClick={() => setAll((v) => !v)}>
            {all ? `Show the latest ${SHOWN}` : `Show all ${data.items.length} launches`}
          </button>
        </div>
      ) : null}
      <p className="panel__foot">
        {LL2_SOURCE}, the latest {data.items.length} flown orbital launches, downloaded{' '}
        {data.fetchedAt ? utc(Date.parse(data.fetchedAt)) : 'not yet'}; matched to CelesTrak SATCAT downloaded{' '}
        {data.satcatFetchedAt ? utc(Date.parse(data.satcatFetchedAt)) : 'not yet'} by launch site and UTC
        date. Confidence is a stated rule, not a probability; its measured precision is under{' '}
        <Link to="/limits">Known limits</Link>.
      </p>
    </>
  );
}

export function LaunchesPanel() {
  const launches = useLaunches();
  const sites = useLaunchSites();
  const stream = useLaunchStream();
  const now = useNow(1000);
  const [all, setAll] = useState(false);
  const [tab, setTab] = useState<Tab>('upcoming');

  const data = launches.data;
  const siteName = new Map(sites.data?.items.map((s) => [s.id, s.name]) ?? []);
  const changed = new Map(data?.recentChanges.map((c) => [c.launchId, c] as const).reverse() ?? []);
  const listed = data?.items ?? [];
  // A flown or slipped launch lingers in an old list; a day of grace keeps one just flown in view.
  const items = listed.filter((l) => !netHasPassed(l.net, l.netPrecision?.abbrev ?? null, now - DAY_MS));
  const passed = listed.length - items.length;
  const listAgeDays = data?.fetchedAt == null ? 0 : (now - Date.parse(data.fetchedAt)) / DAY_MS;
  const shown = all ? items : items.slice(0, SHOWN);

  return (
    <section className="panel" aria-labelledby="launches-title">
      <div className="panel__head">
        <h2 id="launches-title">
          <HeadIcon name="rocket" />
          Launches
        </h2>
        <span
          className="live"
          role="status"
          data-state={stream.state === 'open' ? 'live' : stream.state === 'retrying' ? 'stale' : 'off'}
        >
          <span className="live__dot" aria-hidden="true" />
          {STREAM_TEXT[stream.state]}
        </span>
      </div>
      <div className="panel__body launches-tabs">
        <fieldset className="segmented" aria-label="Which launches">
          <button
            type="button"
            className="btn"
            aria-pressed={tab === 'upcoming'}
            onClick={() => setTab('upcoming')}
          >
            Upcoming
          </button>
          <button
            type="button"
            className="btn"
            aria-pressed={tab === 'recent'}
            onClick={() => setTab('recent')}
          >
            Flown, with objects
          </button>
        </fieldset>
      </div>

      {tab === 'recent' ? (
        <RecentTable siteName={siteName} />
      ) : launches.isError ? (
        <div className="state" role="alert">
          <p className="state__title">Launches could not be loaded</p>
          <p className="field__error">{launches.error.message}</p>
        </div>
      ) : data === undefined ? (
        <div className="state state--center" role="status">
          <span className="spinner" aria-hidden="true" />
          <p className="state__title">Loading launches…</p>
        </div>
      ) : data.fetchedAt === null ? (
        <div className="state">
          <span className="state__icon" aria-hidden="true">
            <Icon name="sources" size={22} />
          </span>
          <p className="state__title">No launch list downloaded yet</p>
          <p>
            Run <code>pnpm ingest</code> once; the worker then refreshes it every 10 minutes.
          </p>
        </div>
      ) : (
        <>
          {listAgeDays > 1 ? (
            <div className="panel__body">
              <p className="notice notice--warn" role="status">
                <Icon name="limits" />
                <span>
                  <strong>Old list. </strong>
                  Downloaded {Math.round(listAgeDays)} days ago, so dates may have moved since.
                  {passed > 0
                    ? ` ${passed} launch${passed === 1 ? '' : 'es'} whose time has passed ${passed === 1 ? 'is' : 'are'} left out.`
                    : ''}
                </span>
              </p>
            </div>
          ) : null}
          {data.recentChanges.length > 0 ? (
            <div className="panel__body">
              <h3 className="launch-changes__title">Status changes, last 24 hours</h3>
              <ul className="launch-changes">
                {data.recentChanges.slice(0, CHANGES_SHOWN).map((c) => (
                  <li key={c.id}>
                    <span className="measured">{utc(Date.parse(c.detectedAt))}</span>{' '}
                    <DetailButton to={{ kind: 'launch', id: c.launchId }}>{c.launchName}</DetailButton>:{' '}
                    {c.from.abbrev} → <strong>{c.to.abbrev}</strong>
                  </li>
                ))}
              </ul>
            </div>
          ) : null}
          <div className="table-wrap">
            <table className="table launches-table">
              <thead>
                <tr>
                  <th scope="col">When</th>
                  <th scope="col">Launch</th>
                  <th scope="col">Site</th>
                  <th scope="col">Status</th>
                </tr>
              </thead>
              <tbody>
                {shown.map((l) => {
                  const net = netDisplay(l.net, l.netPrecision?.abbrev ?? null, now);
                  const precision =
                    l.netPrecision === null ? undefined : NET_PRECISIONS[l.netPrecision.abbrev];
                  const change = changed.get(l.id);
                  return (
                    <tr key={l.id}>
                      <td title={precision?.description ?? 'LL2 gives no precision for this NET'}>
                        <span className="measured launches-table__tminus">{net.countdown ?? '—'}</span>
                        <span className="panel__meta">
                          NET {net.when}
                          {l.netPrecision === null ? '' : `, to the ${l.netPrecision.name.toLowerCase()}`}
                        </span>
                      </td>
                      <th scope="row" className="launches-table__name">
                        <DetailButton to={{ kind: 'launch', id: l.id }}>{l.name}</DetailButton>
                        <LaunchMeta launch={l} />
                      </th>
                      <SiteCell launch={l} siteName={siteName} />
                      <td>
                        <StatusChip status={l.status} />
                        {change === undefined ? null : (
                          <span className="panel__meta">
                            was {change.from.abbrev}, seen {utc(Date.parse(change.detectedAt))}
                          </span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          {items.length > SHOWN ? (
            <div className="panel__body industry-more">
              <button type="button" className="btn btn--ghost btn--sm" onClick={() => setAll((v) => !v)}>
                {all ? `Show the next ${SHOWN}` : `Show all ${items.length} launches`}
              </button>
            </div>
          ) : null}
          <p className="panel__foot">
            {LL2_SOURCE}, the nearest {listed.length || 100} orbital launches by NET, downloaded{' '}
            {data?.fetchedAt ? utc(Date.parse(data.fetchedAt)) : 'not yet'}; Kaksha checks every 10 minutes. A
            countdown appears only when LL2 gives the NET to the hour or better; coarser NETs show their day,
            month or period. Times UTC; countdown on this device&rsquo;s clock.
          </p>
        </>
      )}
    </section>
  );
}
