/**
 * Industry detail panels (spec MAP-05): satellite, launch, site, vehicle and owner (country or
 * organisation). The open panel is the `detail` search parameter (lib/detail.ts), so it can be
 * linked to and the back button closes it. Every panel ends with its source and download time.
 */
import {
  LAUNCH_SITE_NAMES,
  type LaunchMatch,
  type LaunchRef,
  OBJECT_TYPE_LABEL,
  OPS_STATUS,
  type OpsStatusCode,
  ownerName,
  type SatcatObjectRef,
} from '@kaksha/shared';
import { type ReactNode, useCallback, useEffect, useRef } from 'react';
import { useSearchParams } from 'react-router';
import {
  useLaunchDetail,
  useOwnerDetail,
  useSatcatObject,
  useSiteDetail,
  useVehicleDetail,
} from '../app/api.ts';
import { HeadIcon, Icon, type IconName } from '../components/Icon.tsx';
import { type Detail, detailParam, parseDetail } from '../lib/detail.ts';
import { fixed, latitude, longitude, utc, withUnit } from '../lib/format.ts';
import { netDisplay } from '../lib/tminus.ts';

export function useDetail() {
  const [params, setParams] = useSearchParams();
  const detail = parseDetail(params.get('detail'));
  const open = useCallback(
    (d: Detail) =>
      setParams((p) => {
        const next = new URLSearchParams(p);
        next.set('detail', detailParam(d));
        return next;
      }),
    [setParams],
  );
  const close = useCallback(
    () =>
      setParams((p) => {
        const next = new URLSearchParams(p);
        next.delete('detail');
        return next;
      }),
    [setParams],
  );
  return { detail, open, close };
}

/** A text button that opens a detail panel. */
export function DetailButton({ to, children }: { readonly to: Detail; readonly children: ReactNode }) {
  const { open } = useDetail();
  return (
    <button type="button" className="link-btn" onClick={() => open(to)}>
      {children}
    </button>
  );
}

const nf = (n: number) => n.toLocaleString('en');
const when = (iso: string | null) => (iso === null ? 'not recorded' : utc(Date.parse(iso)));
const KIND: Record<Detail['kind'], { label: string; icon: IconName }> = {
  satellite: { label: 'Satellite', icon: 'satellite' },
  launch: { label: 'Launch', icon: 'rocket' },
  site: { label: 'Launch site', icon: 'map' },
  vehicle: { label: 'Vehicle', icon: 'rocket' },
  owner: { label: 'Owner', icon: 'industry' },
};

const METHOD_TEXT: Record<NonNullable<LaunchMatch['method']>, string> = {
  'site-date': 'same launch site and UTC date',
  'site-date-order': 'same site and UTC date as other launches, paired in launch order',
  'site-adjacent-day': 'same site, one day apart',
  'date-only': 'same UTC date; this site has no SATCAT code to compare',
};
const CONFIDENCE_TEXT: Record<NonNullable<LaunchMatch['confidence']>, string> = {
  high: 'High confidence',
  medium: 'Medium confidence',
  low: 'Low confidence',
};

function statusText(code: string | null): string {
  return code === null ? 'None given' : `${code} ${OPS_STATUS[code as OpsStatusCode].label}`;
}

function siteText(code: string | null): string {
  return code === null ? 'Not given' : `${LAUNCH_SITE_NAMES[code] ?? code} (${code})`;
}

function Loading({ what }: { readonly what: string }) {
  return (
    <div className="state state--center" role="status">
      <span className="spinner" aria-hidden="true" />
      <p className="state__title">Loading {what}…</p>
    </div>
  );
}

function Failed({ error }: { readonly error: Error }) {
  return (
    <div className="state" role="alert">
      <p className="state__title">This could not be loaded</p>
      <p className="field__error">{error.message}</p>
    </div>
  );
}

/** Launches as a list of buttons, with a date (flown) or a NET as precise as LL2 gives it. */
function LaunchList({ items, empty }: { readonly items: readonly LaunchRef[]; readonly empty: string }) {
  if (items.length === 0) return <p className="panel__meta">{empty}</p>;
  const nowMs = Date.now();
  return (
    <ul className="detail-list">
      {items.map((l) => (
        <li key={l.id}>
          <DetailButton to={{ kind: 'launch', id: l.id }}>{l.name}</DetailButton>
          <span className="panel__meta">
            {netDisplay(l.net, l.netPrecision?.abbrev ?? null, nowMs).when} · {l.status.abbrev}
            {l.designator === null ? '' : ` · ${l.designator}`}
          </span>
        </li>
      ))}
    </ul>
  );
}

function ObjectTable({ objects }: { readonly objects: readonly SatcatObjectRef[] }) {
  return (
    <div className="table-wrap">
      <table className="table detail-objects">
        <thead>
          <tr>
            <th scope="col">Designator</th>
            <th scope="col">Name</th>
            <th scope="col">Type</th>
            <th scope="col">Status</th>
          </tr>
        </thead>
        <tbody>
          {objects.map((o) => (
            <tr key={o.noradId}>
              <td className="measured">{o.objectId ?? '—'}</td>
              <th scope="row">
                <DetailButton to={{ kind: 'satellite', noradId: o.noradId }}>{o.name}</DetailButton>
              </th>
              <td>{o.type}</td>
              <td title={o.status === null ? undefined : OPS_STATUS[o.status as OpsStatusCode].definition}>
                {o.decayDate === null ? statusText(o.status) : `Decayed ${o.decayDate}`}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function MatchFacts({
  match,
  ll2Designator,
  objects,
}: {
  readonly match: LaunchMatch | null;
  readonly ll2Designator: string | null;
  readonly objects: number;
}) {
  if (match === null) {
    return <p>Not matched yet: Kaksha matches a launch once it has flown and SATCAT has been read since.</p>;
  }
  if (match.outcome === 'not_found') {
    return (
      <p>
        No SATCAT launch group fits yet. CelesTrak usually catalogues new objects within days; a launch that
        failed usually leaves none.
      </p>
    );
  }
  if (match.outcome === 'ambiguous') {
    return (
      <p>
        Ambiguous: {match.candidates} SATCAT launch groups fit, so Kaksha names none rather than guess.
        {ll2Designator === null ? '' : ` LL2 gives ${ll2Designator}.`}
      </p>
    );
  }
  return (
    <dl className="facts">
      <dt>Launch group</dt>
      <dd>
        <span className="measured">{match.designator}</span>, {nf(objects)} catalogued{' '}
        {objects === 1 ? 'object' : 'objects'}
      </dd>
      <dt>Match</dt>
      <dd>
        <span className="chip">{match.confidence === null ? '' : CONFIDENCE_TEXT[match.confidence]}</span>{' '}
        {match.method === null ? '' : METHOD_TEXT[match.method]}
      </dd>
      <dt>LL2&rsquo;s designator</dt>
      <dd>
        {ll2Designator === null
          ? 'Not given yet'
          : ll2Designator === match.designator
            ? `${ll2Designator}, agrees`
            : `${ll2Designator}, differs from Kaksha's match`}
      </dd>
    </dl>
  );
}

function SatellitePanel({ noradId }: { readonly noradId: number }) {
  const q = useSatcatObject(noradId);
  if (q.isError) return <Failed error={q.error} />;
  const d = q.data;
  if (d === undefined) return <Loading what="the catalogue entry" />;
  return (
    <>
      <div className="panel__body">
        <p className="detail-name">{d.name}</p>
        <dl className="facts">
          <dt>Catalogue number</dt>
          <dd className="measured">{d.noradId}</dd>
          <dt>Designator</dt>
          <dd className="measured">{d.objectId ?? 'Not given'}</dd>
          <dt>Type</dt>
          <dd>{OBJECT_TYPE_LABEL[d.type]}</dd>
          <dt>Status</dt>
          <dd title={d.status === null ? undefined : OPS_STATUS[d.status as OpsStatusCode].definition}>
            {statusText(d.status)}
          </dd>
          <dt>Owner</dt>
          <dd>
            <DetailButton to={{ kind: 'owner', code: d.owner }}>{ownerName(d.owner)}</DetailButton>{' '}
            <span className="measured panel__meta">{d.owner}</span>
          </dd>
          <dt>Launched</dt>
          <dd>
            {d.launchDate ?? 'Date not given'},{' '}
            {d.launchSiteId === null ? (
              siteText(d.launchSite)
            ) : (
              <DetailButton to={{ kind: 'site', id: d.launchSiteId }}>{siteText(d.launchSite)}</DetailButton>
            )}
          </dd>
          <dt>Launch</dt>
          <dd>
            {d.launch === null ? (
              'None matched; Kaksha matches only the flown launches it holds, about the latest 100'
            ) : (
              <>
                <DetailButton to={{ kind: 'launch', id: d.launch.id }}>{d.launch.name}</DetailButton>{' '}
                <span className="panel__meta">
                  {CONFIDENCE_TEXT[d.launch.confidence].toLowerCase()} match
                </span>
              </>
            )}
          </dd>
          <dt>{d.decayDate === null ? 'In orbit' : 'Decayed'}</dt>
          <dd>
            {d.decayDate ??
              (d.orbitCenter === 'EA' || d.orbitCenter === null ? 'Earth orbit' : d.orbitCenter)}
          </dd>
          {d.periodMin !== null && d.inclinationDeg !== null ? (
            <>
              <dt>Orbit</dt>
              <dd className="measured">
                {withUnit(d.periodMin, 1, 'min')}, {fixed(d.inclinationDeg, 2)}°
                {d.apogeeKm !== null && d.perigeeKm !== null
                  ? `, ${nf(d.perigeeKm)} × ${nf(d.apogeeKm)} km`
                  : ''}
              </dd>
            </>
          ) : null}
          {d.rcsM2 !== null ? (
            <>
              <dt>Radar cross-section</dt>
              <dd className="measured">{withUnit(d.rcsM2, 2, 'm²')}</dd>
            </>
          ) : null}
        </dl>
      </div>
      <p className="panel__foot">
        CelesTrak SATCAT, downloaded {when(d.fetchedAt)}. Period, inclination and perigee × apogee altitude
        are CelesTrak&rsquo;s, from its latest element set; the map propagates Kaksha&rsquo;s own.
      </p>
    </>
  );
}

function LaunchPanel({ id }: { readonly id: string }) {
  const q = useLaunchDetail(id);
  if (q.isError) return <Failed error={q.error} />;
  const d = q.data;
  if (d === undefined) return <Loading what="the launch" />;
  const l = d.launch;
  const net = netDisplay(l.net, l.netPrecision?.abbrev ?? null, Date.now());
  return (
    <>
      <div className="panel__body">
        <p className="detail-name">{l.name}</p>
        <dl className="facts">
          <dt>Status</dt>
          <dd>{l.status.name}</dd>
          <dt>NET</dt>
          <dd>
            {net.when}
            {l.netPrecision === null ? '' : `, to the ${l.netPrecision.name.toLowerCase()}`}
          </dd>
          {l.windowStart !== null && l.windowEnd !== null && l.windowStart !== l.windowEnd ? (
            <>
              <dt>Window</dt>
              <dd className="measured">
                {utc(Date.parse(l.windowStart))} to {utc(Date.parse(l.windowEnd))}
              </dd>
            </>
          ) : null}
          <dt>Provider</dt>
          <dd>{l.provider ?? 'Not given'}</dd>
          <dt>Vehicle</dt>
          <dd>
            {l.vehicleId === null || l.rocket === null ? (
              (l.rocket ?? 'Not given')
            ) : (
              <DetailButton to={{ kind: 'vehicle', id: l.vehicleId }}>{l.rocket}</DetailButton>
            )}
          </dd>
          <dt>Mission</dt>
          <dd>
            {l.mission ?? 'Not given'}
            {l.orbit === null ? '' : `, to ${l.orbit}`}
          </dd>
          <dt>Site</dt>
          <dd>
            {l.siteId === null ? (
              'Not given'
            ) : (
              <DetailButton to={{ kind: 'site', id: l.siteId }}>
                {l.siteName ?? `LL2 location ${l.siteId}`}
              </DetailButton>
            )}
            {l.padName === null ? null : <span className="panel__meta detail-block">{l.padName}</span>}
          </dd>
        </dl>
        <h3 className="detail-sub">Objects in orbit from this launch</h3>
        <MatchFacts match={d.match} ll2Designator={l.ll2Designator} objects={d.objects.length} />
      </div>
      {d.objects.length > 0 ? <ObjectTable objects={d.objects} /> : null}
      <p className="panel__foot">
        {d.source}, downloaded {when(d.fetchedAt)}. Objects: CelesTrak SATCAT, downloaded{' '}
        {when(d.satcatFetchedAt)}
        {d.match === null ? '' : `; matched ${when(d.match.matchedAt)} by ${d.match.matcherVersion}`}.
        Confidence is a rule, not a probability; see Known limits.
      </p>
    </>
  );
}

function SitePanel({ id }: { readonly id: number }) {
  const q = useSiteDetail(id);
  if (q.isError) return <Failed error={q.error} />;
  const d = q.data;
  if (d === undefined) return <Loading what="the launch site" />;
  const s = d.site;
  return (
    <>
      <div className="panel__body">
        <p className="detail-name">{s.name}</p>
        <dl className="facts">
          <dt>Position</dt>
          <dd className="measured">
            {latitude(s.latDeg)}, {longitude(s.lonDeg)}
          </dd>
          <dt>Country</dt>
          <dd className="measured">{s.countryCode ?? 'None (at sea or in the air)'}</dd>
          {s.timezone === null ? null : (
            <>
              <dt>Time zone</dt>
              <dd>{s.timezone}</dd>
            </>
          )}
          <dt>SATCAT site</dt>
          <dd>{siteText(s.satcatCode)}</dd>
          <dt>State</dt>
          <dd>{s.active ? 'Active' : 'Inactive'}</dd>
        </dl>
        {d.catalogue === null ? null : (
          <>
            <h3 className="detail-sub">Catalogued from {s.satcatCode}</h3>
            <dl className="facts">
              <dt>Launches</dt>
              <dd className="measured">{nf(d.catalogue.launches)}</dd>
              <dt>Objects</dt>
              <dd className="measured">
                {nf(d.catalogue.objects)}, {nf(d.catalogue.onOrbit)} still in orbit
              </dd>
              <dt>First and latest</dt>
              <dd className="measured">
                {d.catalogue.firstLaunch ?? '—'} to {d.catalogue.latestLaunch ?? '—'}
              </dd>
            </dl>
            <p className="panel__meta">
              Every SATCAT object with code {s.satcatCode}; LL2 locations sharing that code share these
              counts.
            </p>
          </>
        )}
        <h3 className="detail-sub">Upcoming from here</h3>
        <LaunchList items={d.upcoming} empty="None in the current upcoming list." />
        <h3 className="detail-sub">Flown from here, latest first</h3>
        <LaunchList items={d.recent} empty="None among the flown launches Kaksha holds." />
      </div>
      <p className="panel__foot">
        Site:{' '}
        {s.from === 'seed'
          ? "Kaksha's seed file, not yet confirmed by LL2"
          : 'The Space Devs Launch Library 2'}
        , updated {when(d.fetchedAt)}. Counts: CelesTrak SATCAT, downloaded {when(d.satcatFetchedAt)}.
      </p>
    </>
  );
}

function VehiclePanel({ id }: { readonly id: number }) {
  const q = useVehicleDetail(id);
  if (q.isError) return <Failed error={q.error} />;
  const d = q.data;
  if (d === undefined) return <Loading what="the vehicle" />;
  const f = d.flown;
  return (
    <>
      <div className="panel__body">
        <p className="detail-name">{d.name}</p>
        <dl className="facts">
          <dt>Provider</dt>
          <dd>{d.providers.join(', ') || 'Not given'}</dd>
          <dt>Flown</dt>
          <dd>
            <span className="measured">{nf(f.total)}</span>
            {d.heldSince === null ? '' : ` since ${utc(Date.parse(d.heldSince)).slice(0, 10)}`}:{' '}
            {nf(f.success)} successful, {nf(f.failure)} failed
            {f.partialFailure > 0 ? `, ${nf(f.partialFailure)} partly failed` : ''}
          </dd>
        </dl>
        <p className="panel__meta">
          Counted among the flown launches Kaksha holds (about the latest 100, of every vehicle together), not
          the vehicle&rsquo;s whole record.
        </p>
        <h3 className="detail-sub">Upcoming</h3>
        <LaunchList items={d.upcoming} empty="None in the current upcoming list." />
        <h3 className="detail-sub">Flown, latest first</h3>
        <LaunchList items={d.recent} empty="None among the flown launches Kaksha holds." />
      </div>
      <p className="panel__foot">
        {d.source} (launcher configuration {d.id}), downloaded {when(d.fetchedAt)}.
      </p>
    </>
  );
}

function OwnerPanel({ code }: { readonly code: string }) {
  const q = useOwnerDetail(code);
  if (q.isError) return <Failed error={q.error} />;
  const d = q.data;
  if (d === undefined) return <Loading what="the owner" />;
  return (
    <>
      <div className="panel__body">
        <p className="detail-name">
          {ownerName(d.code)} <span className="measured panel__meta">{d.code}</span>
        </p>
        <dl className="facts">
          <dt>Catalogued</dt>
          <dd className="measured">{nf(d.total)}</dd>
          <dt>In orbit</dt>
          <dd className="measured">{nf(d.onOrbit)}</dd>
          <dt>Active</dt>
          <dd className="measured">{nf(d.active)}</dd>
          {d.byType.map((t) => (
            <FactRow key={t.type} term={`${OBJECT_TYPE_LABEL[t.type]} in orbit`} value={nf(t.count)} />
          ))}
          <dt>First and latest launch</dt>
          <dd className="measured">
            {d.firstLaunch ?? '—'} to {d.latestLaunch ?? '—'}
          </dd>
        </dl>
        <h3 className="detail-sub">Launched from</h3>
        <ul className="detail-list">
          {d.sites.slice(0, 8).map((s) => (
            <li key={s.code}>
              {s.launchSiteId === null ? (
                siteText(s.code)
              ) : (
                <DetailButton to={{ kind: 'site', id: s.launchSiteId }}>{siteText(s.code)}</DetailButton>
              )}
              <span className="panel__meta">{nf(s.objects)} objects</span>
            </li>
          ))}
        </ul>
      </div>
      <p className="panel__foot">
        CelesTrak SATCAT, downloaded {when(d.fetchedAt)}. The owner is SATCAT&rsquo;s source code, a country
        or an organisation, not the operator. Active is status +, P, B, S or X.
      </p>
    </>
  );
}

function FactRow({ term, value }: { readonly term: string; readonly value: string }) {
  return (
    <>
      <dt>{term}</dt>
      <dd className="measured">{value}</dd>
    </>
  );
}

/** The open panel, or nothing. Takes focus when it opens or changes, for keyboard and screen reader users. */
export function DetailPanel() {
  const { detail, close } = useDetail();
  const headRef = useRef<HTMLHeadingElement>(null);
  const key = detail === null ? null : detailParam(detail);

  useEffect(() => {
    if (key === null) return;
    headRef.current?.focus();
    headRef.current?.scrollIntoView({ block: 'nearest' });
  }, [key]);

  if (detail === null) return null;
  const kind = KIND[detail.kind];
  return (
    <section className="panel detail-panel" aria-labelledby="detail-title">
      <div className="panel__head">
        <h2 id="detail-title" ref={headRef} tabIndex={-1}>
          <HeadIcon name={kind.icon} />
          {kind.label}
        </h2>
        <button
          type="button"
          className="btn btn--icon btn--sm btn--ghost"
          onClick={close}
          aria-label="Close details"
        >
          <Icon name="close" />
        </button>
      </div>
      {detail.kind === 'satellite' ? <SatellitePanel noradId={detail.noradId} /> : null}
      {detail.kind === 'launch' ? <LaunchPanel id={detail.id} /> : null}
      {detail.kind === 'site' ? <SitePanel id={detail.id} /> : null}
      {detail.kind === 'vehicle' ? <VehiclePanel id={detail.id} /> : null}
      {detail.kind === 'owner' ? <OwnerPanel code={detail.code} /> : null}
    </section>
  );
}
