/**
 * Space industry (spec MAP-01, MAP-02, MAP-06), phase 3: how many objects are catalogued,
 * in orbit and active, by status, type and owner, from CelesTrak SATCAT (the single status
 * source), and where they are at the view time on the Industry map. Every count states its
 * source, definition and download time. Launch sites and launches come from Launch Library 2
 * (MAP-03), flown launches matched to SATCAT objects (MAP-04). Sites, launches, vehicles, owners
 * and objects open detail panels (MAP-05).
 */
import {
  ACTIVE_DEFINITION,
  ACTIVE_STATUS_CODES,
  type CatalogueSummary,
  OBJECT_TYPE_LABEL,
  OBJECT_TYPES,
  type ObjectType,
  OPS_STATUS,
  type OpsStatusCode,
  ownerName,
} from '@kaksha/shared';
import { type CSSProperties, useCallback, useMemo, useState } from 'react';
import { Link } from 'react-router';
import {
  useCatalogueObjects,
  useCatalogueSummary,
  useLatestElements,
  useLaunches,
  useLaunchSites,
} from '../app/api.ts';
import { HeadIcon, Icon } from '../components/Icon.tsx';
import { PageHead } from '../components/PageHead.tsx';
import { Term } from '../components/Term.tsx';
import { utc } from '../lib/format.ts';
import type { Mode } from '../lib/useMode.ts';
import { IndustryMap, type MapPick, type MapSite } from '../map/IndustryMap.tsx';
import { useCatalogue } from '../workers/useCatalogue.ts';
import { DetailButton, DetailPanel, useDetail } from './DetailPanel.tsx';
import { LaunchesPanel } from './LaunchesPanel.tsx';
import { useSimTime } from './TimeBar.tsx';

type StatusFilter = 'all' | 'active' | 'inactive';
const STATUS_FILTERS: readonly { value: StatusFilter; label: string }[] = [
  { value: 'all', label: 'All in orbit' },
  { value: 'active', label: 'Active' },
  { value: 'inactive', label: 'Not active' },
];
const OWNERS_SHOWN = 12;
const nf = (n: number) => n.toLocaleString('en');
const isActive = (code: string) => (ACTIVE_STATUS_CODES as readonly string[]).includes(code);

function fetchedText(summary: CatalogueSummary | undefined): string {
  return summary?.fetchedAt ? utc(Date.parse(summary.fetchedAt)) : 'not downloaded yet';
}

function Share({ count, of }: { readonly count: number; readonly of: number }) {
  return (
    <span className="bar-figure">
      <span className="bar-figure__bar" aria-hidden="true">
        <span style={{ '--fraction': of > 0 ? count / of : 0 } as CSSProperties} />
      </span>
      {nf(count)}
    </span>
  );
}

export function IndustryView({ mode }: { readonly mode: Mode }) {
  const summary = useCatalogueSummary();
  const objects = useCatalogueObjects();
  const latest = useLatestElements();
  const items = latest.data?.items;
  const catalogue = useCatalogue(items);
  const tMs = useSimTime();
  const [status, setStatus] = useState<StatusFilter>('all');
  const [type, setType] = useState<ObjectType | 'all'>('all');
  const [owner, setOwner] = useState('all');
  const [allOwners, setAllOwners] = useState(false);
  const [binMax, setBinMax] = useState<number | null>(null);
  const onBinMax = useCallback((max: number | null) => setBinMax(max), []);
  const launchSites = useLaunchSites().data;
  const launches = useLaunches().data;
  const sites = useMemo<MapSite[]>(() => {
    const used = new Set(launches?.items.map((l) => l.siteId));
    return (launchSites?.items ?? []).map((s) => ({
      id: s.id,
      latDeg: s.latDeg,
      lonDeg: s.lonDeg,
      upcoming: used.has(s.id),
    }));
  }, [launchSites, launches]);

  const { open } = useDetail();
  const onPick = useCallback(
    (pick: MapPick) => {
      if (pick.kind === 'site') return open({ kind: 'site', id: pick.id });
      const noradId = items?.[pick.index]?.noradId;
      if (noradId !== undefined) open({ kind: 'satellite', noradId });
    },
    [open, items],
  );

  const filtered = status !== 'all' || type !== 'all' || owner !== 'all';
  const { mask, drawn } = useMemo(() => {
    const mask = new Uint8Array(items?.length ?? 0);
    const satcat = objects.data;
    const row = new Map(satcat?.noradIds.map((id, j) => [id, j]) ?? []);
    let drawn = 0;
    items?.forEach((e, i) => {
      const j = row.get(e.noradId);
      let keep = true;
      if (filtered) {
        if (j === undefined || satcat === undefined) keep = false;
        else {
          const code = satcat.status[j] ?? '';
          if (status === 'active' && !isActive(code)) keep = false;
          if (status === 'inactive' && isActive(code)) keep = false;
          if (type !== 'all' && satcat.types[j] !== type) keep = false;
          if (owner !== 'all' && satcat.owners[j] !== owner) keep = false;
        }
      }
      mask[i] = keep ? 1 : 0;
      if (keep) drawn++;
    });
    return { mask, drawn };
  }, [items, objects.data, filtered, status, type, owner]);

  const data = summary.data;
  const owners = data?.activeByOwner ?? [];
  const noSatcat = data !== undefined && data.fetchedAt === null;

  return (
    <main id="main" className="container main industry-view">
      <PageHead
        title="Launches and satellites"
        lead="What is flying next, what is already up there, and who it belongs to."
        notice={
          <>
            Counts are entries in CelesTrak&rsquo;s catalogue as published, with its own status codes. Map
            positions are <Term term="screening-grade">screening-grade</Term>.
          </>
        }
      />

      {summary.isError ? (
        <section className="panel">
          <div className="state" role="alert">
            <p className="state__title">The catalogue could not be loaded</p>
            <p className="field__error">{summary.error.message}</p>
          </div>
        </section>
      ) : noSatcat ? (
        <section className="panel">
          <div className="state">
            <span className="state__icon" aria-hidden="true">
              <Icon name="sources" size={22} />
            </span>
            <p className="state__title">No SATCAT downloaded yet</p>
            <p>
              Run <code>pnpm ingest</code> once; the worker then refreshes it daily (CelesTrak updates it once
              or twice a day).
            </p>
          </div>
        </section>
      ) : (
        <section className="stat-row" aria-label="Catalogue totals">
          <dl className="stat-row__grid">
            <div className="stat">
              <dt>Catalogued objects</dt>
              <dd className="measured">{data ? nf(data.total) : '—'}</dd>
              <p className="stat__def">Every object CelesTrak lists, decayed ones included</p>
            </div>
            <div className="stat">
              <dt>In orbit</dt>
              <dd className="measured">{data ? nf(data.onOrbit) : '—'}</dd>
              <p className="stat__def">No decay date in the catalogue</p>
            </div>
            <div className="stat">
              <dt>Active</dt>
              <dd className="measured">{data ? nf(data.active) : '—'}</dd>
              <p className="stat__def">Status +, P, B, S or X; does not require power or communications</p>
            </div>
          </dl>
          <p className="stat-row__source">
            <Icon name="sources" />
            CelesTrak SATCAT, downloaded {fetchedText(data)}
          </p>
        </section>
      )}

      <div className="industry-layout">
        <div className="industry-layout__main">
          <section className="panel industry-layout__map" aria-labelledby="where-title">
            <div className="panel__head">
              <h2 id="where-title">
                <HeadIcon name="globe" />
                Where they are
              </h2>
              <span className="panel__meta">Positions at {utc(tMs)}</span>
            </div>
            <div className="panel__body industry-filters">
              <fieldset className="segmented" aria-label="Status">
                {STATUS_FILTERS.map((f) => (
                  <button
                    key={f.value}
                    type="button"
                    className="btn"
                    aria-pressed={status === f.value}
                    onClick={() => setStatus(f.value)}
                  >
                    {f.label}
                  </button>
                ))}
              </fieldset>
              <label className="field industry-filters__select">
                <span className="visually-hidden">Object type</span>
                <select
                  className="input"
                  value={type}
                  onChange={(e) => setType(e.target.value as ObjectType | 'all')}
                >
                  <option value="all">Every type</option>
                  {OBJECT_TYPES.map((t) => (
                    <option key={t} value={t}>
                      {OBJECT_TYPE_LABEL[t]}
                    </option>
                  ))}
                </select>
              </label>
              <label className="field industry-filters__select">
                <span className="visually-hidden">Owner</span>
                <select className="input" value={owner} onChange={(e) => setOwner(e.target.value)}>
                  <option value="all">Every owner</option>
                  {owners.map((o) => (
                    <option key={o.owner} value={o.owner}>
                      {ownerName(o.owner)} ({nf(o.count)} active)
                    </option>
                  ))}
                </select>
              </label>
            </div>
            {latest.isError ? (
              <div className="state" role="alert">
                <p className="state__title">Element sets could not be loaded</p>
                <p className="field__error">{latest.error.message}</p>
              </div>
            ) : catalogue === null ? (
              <div className="state state--center industry-map__wait" role="status">
                <span className="spinner" aria-hidden="true" />
                <p className="state__title">
                  {latest.isPending ? 'Loading element sets…' : 'Starting propagation workers…'}
                </p>
              </div>
            ) : (
              <IndustryMap
                engine={catalogue.engine}
                mask={mask}
                filtered={filtered}
                mode={mode}
                onBinMax={onBinMax}
                sites={sites}
                onPick={onPick}
              />
            )}
            <div className="panel__foot industry-legend">
              {binMax !== null ? (
                <span className="industry-legend__bins">
                  <span className="industry-legend__ramp" aria-hidden="true" />
                  Each cell is an equal area of the Earth&rsquo;s surface; a stronger colour holds more
                  objects, up to <span className="measured">{nf(binMax)}</span> in one cell. Zoom in (or
                  filter) for single objects.
                </span>
              ) : (
                <span>
                  <span className="measured">{nf(drawn)}</span> objects drawn
                  {filtered
                    ? ', each one point; objects with an element set but no SATCAT entry are left out'
                    : ''}
                  .
                </span>
              )}
              <span className="industry-legend__sites">
                <span aria-hidden="true">▲</span> launch site with a launch in the list below,{' '}
                <span aria-hidden="true">△</span> other launch site
              </span>
              <span className="industry-legend__hint">
                Click a triangle or a point for its details. Drag to pan; Ctrl or Cmd with the wheel, or
                double-click, to zoom.
              </span>
            </div>
          </section>
          <LaunchesPanel />
        </div>

        <aside className="industry-layout__side">
          <DetailPanel />
          <section className="panel" aria-labelledby="status-title">
            <div className="panel__head">
              <h2 id="status-title">
                <HeadIcon name="pie" />
                By operational status
              </h2>
            </div>
            <div className="table-wrap">
              <table className="table">
                <thead>
                  <tr>
                    <th scope="col">Status</th>
                    <th scope="col" className="num">
                      Objects
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {(data?.byStatus ?? []).map((s) => (
                    <tr key={s.code ?? 'none'}>
                      <th
                        scope="row"
                        title={s.code === null ? undefined : OPS_STATUS[s.code as OpsStatusCode].definition}
                      >
                        <span className="measured status-code">{s.code ?? ''}</span>
                        {s.code === null ? 'None given' : OPS_STATUS[s.code as OpsStatusCode].label}
                      </th>
                      <td className="num">
                        <Share count={s.count} of={data?.total ?? 0} />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <p className="panel__foot">
              Every catalogued object, decayed ones included. Codes and definitions are CelesTrak&rsquo;s
              (satcat/status). Most debris and rocket bodies carry no status.
            </p>
          </section>

          <section className="panel" aria-labelledby="type-title">
            <div className="panel__head">
              <h2 id="type-title">
                <HeadIcon name="satellite" />
                In orbit, by type
              </h2>
            </div>
            <div className="table-wrap">
              <table className="table">
                <tbody>
                  {(data?.byType ?? []).map((t) => (
                    <tr key={t.type}>
                      <th scope="row">{OBJECT_TYPE_LABEL[t.type]}</th>
                      <td className="num">
                        <Share count={t.count} of={data?.onOrbit ?? 0} />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <p className="panel__foot">Objects with no decay date. Object types as CelesTrak assigns them.</p>
          </section>

          <section className="panel" aria-labelledby="owner-title">
            <div className="panel__head">
              <h2 id="owner-title">
                <HeadIcon name="industry" />
                Active, by owner
              </h2>
              <span className="panel__meta">{nf(owners.length)} owners</span>
            </div>
            <div className="table-wrap">
              <table className="table">
                <tbody>
                  {(allOwners ? owners : owners.slice(0, OWNERS_SHOWN)).map((o) => (
                    <tr key={o.owner}>
                      <th scope="row" className="owner-cell">
                        <DetailButton to={{ kind: 'owner', code: o.owner }}>
                          {ownerName(o.owner)}
                        </DetailButton>{' '}
                        <span className="measured panel__meta">{o.owner}</span>
                      </th>
                      <td className="num">
                        <Share count={o.count} of={data?.active ?? 0} />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {owners.length > OWNERS_SHOWN ? (
              <div className="panel__body industry-more">
                <button
                  type="button"
                  className="btn btn--ghost btn--sm"
                  onClick={() => setAllOwners((v) => !v)}
                >
                  {allOwners ? 'Show the top 12' : `Show all ${nf(owners.length)} owners`}
                </button>
              </div>
            ) : null}
            <p className="panel__foot">
              {ACTIVE_DEFINITION} Owner is the SATCAT source code (satcat/sources), a country or an
              organisation, not the operator.
            </p>
          </section>
        </aside>
      </div>

      <footer className="footer">
        <div className="footer__inner">
          <p>
            Catalogue: CelesTrak SATCAT, downloaded {fetchedText(data)}; CelesTrak updates it once or twice a
            day. Positions: CelesTrak GP element sets with SGP4, the same snapshots as the globe. Outlines:
            Natural Earth 1:110m. Equal Earth projection. Launches and launch sites: The Space Devs Launch
            Library 2 (thespacedevs.com), with Kaksha&rsquo;s pairing of LL2 sites to SATCAT site codes.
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
