/**
 * Launch Library 2 ingestion (spec MAP-03, MAP-04): upcoming launches every 10 minutes, the
 * latest 100 flown launches and launch sites daily. Each run is one row in ingestion_runs
 * (source 'll2') and at most one request.
 *
 * - Halt: a stopped run (any non-200 answer, 429 included) skips every later LL2 run until a
 *   human runs `pnpm ingest --resume`.
 * - Budget: a run that would make Kaksha's LL2_REQUESTS_PER_HOUR-th network request inside the
 *   last hour is skipped, so the client stays inside LL2's published limit of 15 even when
 *   runs are started by hand on top of the schedule.
 * - Status changes: a launch whose status differs from the stored one is logged in
 *   launch_status_changes, which the API streams over SSE. A record older than the stored one
 *   (LL2 last_updated earlier) never overwrites it.
 * - Lists: a launch's last_seen_run_id is the last upcoming-list run that listed it, which is
 *   how the API knows the current list. A previous-list run inserts new launches but never
 *   moves last_seen_run_id, so a launch in both lists (the 24 hours after NET) stays upcoming.
 */
import { LAUNCH_SITE_SEED, satcatSiteCode } from '@kaksha/shared';
import { sql } from 'kysely';
import type { Db } from '../db/connection.ts';
import type { Logger } from '../env.ts';
import { type PoliteClient, type SourceResponse, SourceStopError } from '../sources/http.ts';
import {
  fetchLaunches,
  fetchPrevious,
  fetchSites,
  LAUNCHES_REQUEST,
  type LaunchRow,
  LL2,
  LL2_REQUESTS_PER_HOUR,
  PREVIOUS_REQUEST,
  parseLaunches,
  parseSites,
  SITES_REQUEST,
} from '../sources/ll2.ts';
import { activeHalt } from './ingest-celestrak.ts';

export type Ll2Summary = {
  readonly status: 'ok' | 'skipped' | 'stopped' | 'error';
  readonly fetched: number;
  readonly rejected: number;
  /** Launches: status changes seen in this run. Sites: always 0. */
  readonly changes: number;
};

type Context = { readonly db: Db; readonly client: PoliteClient; readonly log: Logger };

const SKIPPED: Ll2Summary = { status: 'skipped', fetched: 0, rejected: 0, changes: 0 };

/** LL2 requests Kaksha made in the last hour: every run that was not skipped or served from cache. */
export async function ll2RequestsLastHour(db: Db): Promise<number> {
  const row = await db
    .selectFrom('ingestion_runs')
    .select((eb) => eb.fn.countAll<string>().as('n'))
    .where('source', '=', LL2)
    .where('status', '!=', 'skipped')
    .where((eb) => eb.or([eb('from_cache', 'is', null), eb('from_cache', '=', false)]))
    .where('started_at', '>', sql<Date>`now() - interval '1 hour'`)
    .executeTakeFirstOrThrow();
  return Number(row.n);
}

async function skip(db: Db, log: Logger, request: string, error: string): Promise<Ll2Summary> {
  await db
    .insertInto('ingestion_runs')
    .values({ source: LL2, request, status: 'skipped', finished_at: new Date().toISOString(), error })
    .execute();
  log.warn({ request }, error);
  return SKIPPED;
}

/** Halt and budget checks, then a running row: its id, or the summary of a skipped run. */
async function startRun(db: Db, log: Logger, request: string, resume: boolean): Promise<string | Ll2Summary> {
  const halt = resume ? null : await activeHalt(db, LL2);
  if (halt !== null) {
    return skip(
      db,
      log,
      request,
      `Skipped: run ${halt.id} was stopped (${halt.error ?? 'no detail'}). Check, then run pnpm ingest --resume.`,
    );
  }
  const used = await ll2RequestsLastHour(db);
  if (used >= LL2_REQUESTS_PER_HOUR) {
    return skip(
      db,
      log,
      request,
      `Skipped: ${used} LL2 requests in the last hour; Kaksha's ceiling is ${LL2_REQUESTS_PER_HOUR}.`,
    );
  }
  const { id } = await db
    .insertInto('ingestion_runs')
    .values({ source: LL2, request, status: 'running' })
    .returning('id')
    .executeTakeFirstOrThrow();
  return id;
}

async function failRun(
  db: Db,
  log: Logger,
  runId: string,
  request: string,
  error: unknown,
): Promise<Ll2Summary> {
  const stopped = error instanceof SourceStopError;
  await db
    .updateTable('ingestion_runs')
    .set({
      status: stopped ? 'stopped' : 'error',
      finished_at: new Date().toISOString(),
      http_status: stopped ? error.httpStatus : null,
      error: error instanceof Error ? error.message.slice(0, 500) : String(error),
    })
    .where('id', '=', runId)
    .execute();
  log.error({ runId, request, err: error }, stopped ? 'LL2 asked us to stop' : 'LL2 run failed');
  return { status: stopped ? 'stopped' : 'error', fetched: 0, rejected: 0, changes: 0 };
}

function finished(response: SourceResponse, fetched: number, inserted: number, rejected: number) {
  return {
    status: 'ok' as const,
    finished_at: new Date().toISOString(),
    fetched_at: new Date(response.fetchedAtMs).toISOString(),
    from_cache: response.fromCache,
    http_status: response.httpStatus,
    fetched,
    inserted,
    rejected,
  };
}

/**
 * One LL2 request outside the scheduled jobs (the matcher validation), under the same halt and
 * hourly budget and recorded the same way. Null when the run was skipped or failed.
 */
export async function countedLl2Request(
  db: Db,
  log: Logger,
  request: string,
  get: () => Promise<SourceResponse>,
): Promise<SourceResponse | null> {
  const started = await startRun(db, log, request, false);
  if (typeof started !== 'string') return null;
  try {
    const response = await get();
    await db
      .updateTable('ingestion_runs')
      .set(finished(response, 0, 0, 0))
      .where('id', '=', started)
      .execute();
    return response;
  } catch (error) {
    await failRun(db, log, started, request, error);
    return null;
  }
}

/** The launch-site seed, for sites no LL2 download has listed yet. Never overwrites LL2 rows. */
export async function seedLaunchSites(db: Db): Promise<void> {
  await db
    .insertInto('launch_sites')
    .values(
      LAUNCH_SITE_SEED.map((s) => ({
        ll2_location_id: s.ll2LocationId,
        name: s.name,
        country_code: s.countryCode,
        lat_deg: s.latDeg,
        lon_deg: s.lonDeg,
        active: s.active,
        satcat_code: s.satcatCode,
        source: 'seed' as const,
      })),
    )
    .onConflict((oc) => oc.column('ll2_location_id').doNothing())
    .execute();
}

export async function ingestLaunchSites(
  { db, client, log }: Context,
  options: { readonly resume: boolean },
): Promise<Ll2Summary> {
  await seedLaunchSites(db);
  const started = await startRun(db, log, SITES_REQUEST, options.resume);
  if (typeof started !== 'string') return started;
  const runId = started;
  try {
    const response = await fetchSites(client);
    const { rows, rejected, count, skipped } = parseSites(response.body);
    if (count > rows.length + rejected.length + skipped) {
      log.warn(
        { count, read: rows.length + rejected.length + skipped },
        'LL2 lists more locations than one page',
      );
    }
    await db.transaction().execute(async (tx) => {
      if (rows.length > 0) {
        await tx
          .insertInto('launch_sites')
          .values(
            rows.map((r) => ({
              ...r,
              satcat_code: satcatSiteCode(r.ll2_location_id),
              source: 'll2' as const,
              ingestion_run_id: runId,
              updated_at: new Date(response.fetchedAtMs).toISOString(),
            })),
          )
          .onConflict((oc) =>
            oc.column('ll2_location_id').doUpdateSet((eb) => ({
              name: eb.ref('excluded.name'),
              country_code: eb.ref('excluded.country_code'),
              lat_deg: eb.ref('excluded.lat_deg'),
              lon_deg: eb.ref('excluded.lon_deg'),
              timezone_name: eb.ref('excluded.timezone_name'),
              active: eb.ref('excluded.active'),
              satcat_code: eb.ref('excluded.satcat_code'),
              source: eb.ref('excluded.source'),
              ingestion_run_id: eb.ref('excluded.ingestion_run_id'),
              updated_at: eb.ref('excluded.updated_at'),
            })),
          )
          .execute();
      }
      await tx
        .updateTable('ingestion_runs')
        .set(finished(response, rows.length + rejected.length + skipped, rows.length, rejected.length))
        .where('id', '=', runId)
        .execute();
    });
    if (rejected.length > 0) log.warn({ runId, rejected: rejected.slice(0, 5) }, 'LL2 locations rejected');
    log.info(
      { runId, fromCache: response.fromCache, stored: rows.length, skipped },
      'LL2 sites run finished',
    );
    return { status: 'ok', fetched: rows.length, rejected: rejected.length, changes: 0 };
  } catch (error) {
    return failRun(db, log, runId, SITES_REQUEST, error);
  }
}

export type LaunchList = 'upcoming' | 'previous';

export async function ingestLaunches(
  { db, client, log }: Context,
  options: { readonly resume: boolean; readonly list?: LaunchList },
): Promise<Ll2Summary> {
  const upcoming = (options.list ?? 'upcoming') === 'upcoming';
  const request = upcoming ? LAUNCHES_REQUEST : PREVIOUS_REQUEST;
  const started = await startRun(db, log, request, options.resume);
  if (typeof started !== 'string') return started;
  const runId = started;
  try {
    const response = await (upcoming ? fetchLaunches(client) : fetchPrevious(client));
    const { rows, rejected } = parseLaunches(response.body);
    const detectedAt = new Date(response.fetchedAtMs).toISOString();
    const { created, changes } = await db.transaction().execute(async (tx) => {
      const stored = new Map(
        rows.length === 0
          ? []
          : (
              await tx
                .selectFrom('launches')
                .select(['id', 'status_id', 'status_abbrev', 'll2_last_updated'])
                .where(
                  'id',
                  'in',
                  rows.map((r) => r.id),
                )
                .execute()
            ).map((s) => [s.id, s]),
      );
      const fresh: LaunchRow[] = [];
      const stale: string[] = [];
      const changed: { row: LaunchRow; fromId: number; fromAbbrev: string }[] = [];
      for (const row of rows) {
        const before = stored.get(row.id);
        if (before !== undefined && before.ll2_last_updated.getTime() > Date.parse(row.ll2_last_updated)) {
          stale.push(row.id);
          continue;
        }
        fresh.push(row);
        if (before !== undefined && before.status_id !== row.status_id) {
          changed.push({ row, fromId: before.status_id, fromAbbrev: before.status_abbrev });
        }
      }
      if (fresh.length > 0) {
        await tx
          .insertInto('launches')
          .values(
            fresh.map((r) => ({
              ...r,
              fetched_at: detectedAt,
              first_seen_run_id: runId,
              last_seen_run_id: runId,
            })),
          )
          .onConflict((oc) =>
            oc.column('id').doUpdateSet((eb) => ({
              name: eb.ref('excluded.name'),
              ll2_designator: eb.ref('excluded.ll2_designator'),
              status_id: eb.ref('excluded.status_id'),
              status_abbrev: eb.ref('excluded.status_abbrev'),
              status_name: eb.ref('excluded.status_name'),
              net: eb.ref('excluded.net'),
              net_precision_id: eb.ref('excluded.net_precision_id'),
              net_precision_abbrev: eb.ref('excluded.net_precision_abbrev'),
              net_precision_name: eb.ref('excluded.net_precision_name'),
              window_start: eb.ref('excluded.window_start'),
              window_end: eb.ref('excluded.window_end'),
              provider_name: eb.ref('excluded.provider_name'),
              rocket_config_id: eb.ref('excluded.rocket_config_id'),
              rocket_name: eb.ref('excluded.rocket_name'),
              mission_name: eb.ref('excluded.mission_name'),
              orbit_abbrev: eb.ref('excluded.orbit_abbrev'),
              ll2_pad_id: eb.ref('excluded.ll2_pad_id'),
              pad_name: eb.ref('excluded.pad_name'),
              pad_lat_deg: eb.ref('excluded.pad_lat_deg'),
              pad_lon_deg: eb.ref('excluded.pad_lon_deg'),
              ll2_location_id: eb.ref('excluded.ll2_location_id'),
              ll2_last_updated: eb.ref('excluded.ll2_last_updated'),
              fetched_at: eb.ref('excluded.fetched_at'),
              last_seen_run_id: upcoming
                ? eb.ref('excluded.last_seen_run_id')
                : eb.ref('launches.last_seen_run_id'),
            })),
          )
          .execute();
      }
      if (stale.length > 0) {
        await tx
          .updateTable('launches')
          .set(upcoming ? { last_seen_run_id: runId, fetched_at: detectedAt } : { fetched_at: detectedAt })
          .where('id', 'in', stale)
          .execute();
      }
      if (changed.length > 0) {
        await tx
          .insertInto('launch_status_changes')
          .values(
            changed.map(({ row, fromId, fromAbbrev }) => ({
              launch_id: row.id,
              from_status_id: fromId,
              from_status_abbrev: fromAbbrev,
              to_status_id: row.status_id,
              to_status_abbrev: row.status_abbrev,
              to_status_name: row.status_name,
              ll2_last_updated: row.ll2_last_updated,
              detected_at: detectedAt,
              ingestion_run_id: runId,
            })),
          )
          .execute();
      }
      const created = rows.filter((r) => !stored.has(r.id)).length;
      await tx
        .updateTable('ingestion_runs')
        .set(finished(response, rows.length + rejected.length, created, rejected.length))
        .where('id', '=', runId)
        .execute();
      return { created, changes: changed.length };
    });
    if (rejected.length > 0) log.warn({ runId, rejected: rejected.slice(0, 5) }, 'LL2 launches rejected');
    log.info(
      { runId, fromCache: response.fromCache, launches: rows.length, created, changes },
      `LL2 ${options.list ?? 'upcoming'} launches run finished`,
    );
    return { status: 'ok', fetched: rows.length, rejected: rejected.length, changes };
  } catch (error) {
    return failRun(db, log, runId, request, error);
  }
}
