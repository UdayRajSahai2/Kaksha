/** LL2 ingestion against a real Postgres schema, with scripted source answers (docs/QC.md). */
import { LAUNCH_SITE_SEED } from '@kaksha/shared';
import { sql } from 'kysely';
import { pino } from 'pino';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { Db } from '../db/connection.ts';
import { freshTestSchema } from '../db/test-database.ts';
import { type PoliteClient, type SourceResponse, SourceStopError } from '../sources/http.ts';
import {
  LAUNCHES_REQUEST,
  LL2,
  LL2_REQUESTS_PER_HOUR,
  PREVIOUS_REQUEST,
  parseLaunches,
  parseSites,
  SITES_REQUEST,
} from '../sources/ll2.ts';
import { ingestLaunches, ingestLaunchSites, ll2RequestsLastHour } from './ingest-ll2.ts';

const log = pino({ level: 'silent' });
let db: Db;

// Synthetic records in LL2 2.3.0's `normal` shape (sources/ll2.ts); not copied from LL2.
const ID_A = '00000000-0000-4000-8000-00000000000a';
const ID_B = '00000000-0000-4000-8000-00000000000b';
const status = (id: number, abbrev: string, name: string) => ({ id, abbrev, name, description: '' });
const GO = status(1, 'Go', 'Go for Launch');
const TBD = status(2, 'TBD', 'To Be Determined');
const SUCCESS = status(3, 'Success', 'Launch Successful');

function launch(id: string, over: Record<string, unknown> = {}) {
  return {
    id,
    name: 'Test Rocket | Test Payload',
    status: GO,
    net: '2026-11-22T10:30:00Z',
    net_precision: { id: 1, abbrev: 'MIN', name: 'Minute', description: '' },
    window_start: '2026-11-22T10:30:00Z',
    window_end: '2026-11-22T11:00:00Z',
    last_updated: '2026-11-21T09:00:00Z',
    launch_service_provider: { id: 1, name: 'Test Launch Co', abbrev: 'TLC' },
    rocket: { id: 1, configuration: { id: 1, name: 'Test Rocket', full_name: 'Test Rocket Block 2' } },
    mission: { id: 1, name: 'Test Payload', orbit: { id: 8, abbrev: 'LEO', name: 'Low Earth Orbit' } },
    pad: { id: 1, name: 'LC-1', latitude: 28.5, longitude: -80.6, location: { id: 12, name: 'Test site' } },
    ...over,
  };
}
const page = (results: unknown[], count = results.length) =>
  JSON.stringify({ count, next: null, previous: null, results });

const answer = (body: string, iso = '2026-11-21T10:00:00Z', fromCache = false): SourceResponse => ({
  body,
  fetchedAtMs: Date.parse(iso),
  fromCache,
  httpStatus: fromCache ? null : 200,
});

function scripted(expectedKey: string, answers: (SourceResponse | Error)[]): PoliteClient {
  return {
    get: async ({ cacheKey }) => {
      expect(cacheKey).toBe(expectedKey);
      const next = answers.shift();
      if (next === undefined) throw new Error('No scripted answer');
      if (next instanceof Error) throw next;
      return next;
    },
  };
}

beforeAll(async () => {
  db = await freshTestSchema('launch_library_test');
});
afterAll(async () => {
  await db.destroy();
});
beforeEach(async () => {
  await sql`TRUNCATE ingestion_runs, launch_sites, launches, launch_status_changes RESTART IDENTITY CASCADE`.execute(
    db,
  );
});

describe('parseLaunches', () => {
  it('normalises times to UTC and keeps a pad position only when both coordinates are given', () => {
    const { rows, rejected } = parseLaunches(
      page([
        launch(ID_A, { net: '2026-11-22T12:30:00+02:00' }),
        launch(ID_B, { pad: { id: 2, name: 'Sea', latitude: 10, longitude: null, location: null } }),
      ]),
    );
    expect(rejected).toEqual([]);
    expect(rows[0]).toMatchObject({
      net: '2026-11-22T10:30:00.000Z',
      rocket_name: 'Test Rocket Block 2',
      pad_lat_deg: 28.5,
    });
    expect(rows[1]).toMatchObject({ pad_lat_deg: null, pad_lon_deg: null, ll2_location_id: null });
  });

  it('keeps the ids the matcher and panels need, and a designator only in YYYY-NNN form', () => {
    const { rows } = parseLaunches(
      page([
        launch(ID_A, { launch_designator: '2026-247' }),
        launch(ID_B, { launch_designator: '2026-247A' }),
        launch(ID_A, { launch_designator: null }),
      ]),
    );
    expect(rows.map((r) => r.ll2_designator)).toEqual(['2026-247', null, null]);
    expect(rows[0]).toMatchObject({ rocket_config_id: 1, ll2_pad_id: 1, ll2_location_id: 12 });
  });

  it('rejects a record with an impossible coordinate, and fails when most records are bad', () => {
    const bad = launch(ID_B, { pad: { id: 3, name: 'x', latitude: 95, longitude: 0, location: null } });
    expect(parseLaunches(page([launch(ID_A), launch(ID_A), bad])).rejected).toHaveLength(1);
    expect(() => parseLaunches(page([bad]))).toThrow(/rejected 1 of 1/);
    expect(() => parseLaunches('{"detail":"Request was throttled."}')).toThrow(/not a results page/);
  });
});

describe('parseSites', () => {
  it('skips sites off Earth or without coordinates', () => {
    const site = (id: number, body: string, lat: number | null) => ({
      id,
      name: `Site ${id}`,
      celestial_body: { id: 1, name: body },
      active: true,
      country: { alpha_3_code: 'USA' },
      latitude: lat,
      longitude: lat === null ? null : 10,
      timezone_name: 'UTC',
    });
    const parsed = parseSites(page([site(1, 'Earth', 20), site(2, 'Moon', 5), site(3, 'Earth', null)]));
    expect(parsed.rows.map((r) => r.ll2_location_id)).toEqual([1]);
    expect(parsed.skipped).toBe(2);
  });
});

describe('ingestLaunches', () => {
  it('stores launches, then logs a status change only when the status differs', async () => {
    const ctx = (answers: SourceResponse[]) => ({ db, log, client: scripted(LAUNCHES_REQUEST, answers) });
    await ingestLaunches(ctx([answer(page([launch(ID_A), launch(ID_B, { status: TBD })]))]), {
      resume: false,
    });
    const second = await ingestLaunches(
      ctx([
        answer(
          page([
            launch(ID_A, { status: SUCCESS, last_updated: '2026-11-22T10:40:00Z' }),
            launch(ID_B, { status: TBD, last_updated: '2026-11-22T10:40:00Z' }),
          ]),
          '2026-11-22T10:50:00Z',
        ),
      ]),
      { resume: false },
    );
    expect(second).toMatchObject({ status: 'ok', fetched: 2, changes: 1 });
    const changes = await db.selectFrom('launch_status_changes').selectAll().execute();
    expect(changes).toHaveLength(1);
    expect(changes[0]).toMatchObject({
      launch_id: ID_A,
      from_status_abbrev: 'Go',
      to_status_abbrev: 'Success',
    });
    expect(changes[0]?.detected_at.toISOString()).toBe('2026-11-22T10:50:00.000Z');
    const stored = await db
      .selectFrom('launches')
      .select(['id', 'status_abbrev', 'first_seen_run_id', 'last_seen_run_id'])
      .orderBy('id')
      .execute();
    expect(stored.map((s) => s.status_abbrev)).toEqual(['Success', 'TBD']);
    expect(stored[0]?.first_seen_run_id).not.toBe(stored[0]?.last_seen_run_id);
  });

  it('never lets an older LL2 record overwrite a newer one, but still marks it seen', async () => {
    const ctx = (body: string) => ({ db, log, client: scripted(LAUNCHES_REQUEST, [answer(body)]) });
    await ingestLaunches(
      ctx(page([launch(ID_A, { status: SUCCESS, last_updated: '2026-11-22T11:00:00Z' })])),
      { resume: false },
    );
    await ingestLaunches(ctx(page([launch(ID_A, { status: GO, last_updated: '2026-11-21T09:00:00Z' })])), {
      resume: false,
    });
    const row = await db
      .selectFrom('launches')
      .select(['status_abbrev', 'last_seen_run_id'])
      .executeTakeFirstOrThrow();
    expect(row).toEqual({ status_abbrev: 'Success', last_seen_run_id: '2' });
    expect(await db.selectFrom('launch_status_changes').selectAll().execute()).toEqual([]);
  });

  it('adds flown launches from the previous list without taking any off the upcoming list', async () => {
    await ingestLaunches(
      { db, log, client: scripted(LAUNCHES_REQUEST, [answer(page([launch(ID_A)]))]) },
      {
        resume: false,
      },
    );
    const flown = page([
      launch(ID_A, { status: SUCCESS, last_updated: '2026-11-22T11:00:00Z', launch_designator: '2026-260' }),
      launch(ID_B, { status: SUCCESS, net: '2026-11-01T00:00:00Z', launch_designator: '2026-240' }),
    ]);
    const summary = await ingestLaunches(
      { db, log, client: scripted(PREVIOUS_REQUEST, [answer(flown, '2026-11-22T12:00:00Z')]) },
      { resume: false, list: 'previous' },
    );
    expect(summary).toMatchObject({ status: 'ok', fetched: 2, changes: 1 });
    const rows = await db
      .selectFrom('launches')
      .select(['id', 'status_abbrev', 'll2_designator', 'last_seen_run_id'])
      .orderBy('id')
      .execute();
    expect(rows).toEqual([
      { id: ID_A, status_abbrev: 'Success', ll2_designator: '2026-260', last_seen_run_id: '1' },
      { id: ID_B, status_abbrev: 'Success', ll2_designator: '2026-240', last_seen_run_id: '2' },
    ]);
  });

  it('stops on any non-200 answer and skips later runs until resumed', async () => {
    const stop = new SourceStopError(LL2, 429, 'Request was throttled.');
    const stopped = await ingestLaunches(
      { db, log, client: scripted(LAUNCHES_REQUEST, [stop]) },
      { resume: false },
    );
    expect(stopped.status).toBe('stopped');
    const later = await ingestLaunches(
      { db, log, client: scripted(LAUNCHES_REQUEST, []) },
      { resume: false },
    );
    expect(later.status).toBe('skipped');
    const resumed = await ingestLaunches(
      { db, log, client: scripted(LAUNCHES_REQUEST, [answer(page([launch(ID_A)]))]) },
      { resume: true },
    );
    expect(resumed.status).toBe('ok');
  });

  it(`skips once ${LL2_REQUESTS_PER_HOUR} network requests were made in the last hour; cached runs do not count`, async () => {
    const body = page([launch(ID_A)]);
    for (let i = 0; i < LL2_REQUESTS_PER_HOUR; i++) {
      const fromCache = i % 2 === 1;
      await ingestLaunches(
        { db, log, client: scripted(LAUNCHES_REQUEST, [answer(body, undefined, fromCache)]) },
        { resume: false },
      );
    }
    expect(await ll2RequestsLastHour(db)).toBe(LL2_REQUESTS_PER_HOUR / 2);
    for (let i = 0; i < LL2_REQUESTS_PER_HOUR / 2; i++) {
      await ingestLaunches(
        { db, log, client: scripted(LAUNCHES_REQUEST, [answer(body)]) },
        { resume: false },
      );
    }
    expect(await ll2RequestsLastHour(db)).toBe(LL2_REQUESTS_PER_HOUR);
    const over = await ingestLaunches({ db, log, client: scripted(LAUNCHES_REQUEST, []) }, { resume: false });
    expect(over.status).toBe('skipped');
    // Runs from more than an hour ago no longer count.
    await sql`UPDATE ingestion_runs SET started_at = now() - interval '61 minutes'`.execute(db);
    expect(await ll2RequestsLastHour(db)).toBe(0);
  });
});

describe('ingestLaunchSites', () => {
  it('seeds the crosswalk even when LL2 is not reached, then LL2 rows replace seed rows', async () => {
    const failed = await ingestLaunchSites(
      { db, log, client: scripted(SITES_REQUEST, [new Error('offline')]) },
      { resume: false },
    );
    expect(failed.status).toBe('error');
    const seeded = await db.selectFrom('launch_sites').select(['source']).execute();
    expect(seeded).toHaveLength(LAUNCH_SITE_SEED.length);

    const cape = {
      id: 12,
      name: 'Cape Canaveral SFS, FL, USA',
      celestial_body: { id: 1, name: 'Earth' },
      active: true,
      country: { alpha_3_code: 'USA' },
      latitude: 28.49,
      longitude: -80.58,
      timezone_name: 'America/New_York',
    };
    const ok = await ingestLaunchSites(
      { db, log, client: scripted(SITES_REQUEST, [answer(page([cape]))]) },
      { resume: false },
    );
    expect(ok.status).toBe('ok');
    const row = await db
      .selectFrom('launch_sites')
      .select(['source', 'satcat_code', 'lat_deg', 'timezone_name'])
      .where('ll2_location_id', '=', 12)
      .executeTakeFirstOrThrow();
    expect(row).toEqual({
      source: 'll2',
      satcat_code: 'AFETR',
      lat_deg: 28.49,
      timezone_name: 'America/New_York',
    });
    // A second seed (every run seeds first) leaves the LL2 row alone.
    await ingestLaunchSites(
      { db, log, client: scripted(SITES_REQUEST, [answer(page([cape]), undefined, true)]) },
      { resume: false },
    );
    const again = await db
      .selectFrom('launch_sites')
      .select('source')
      .where('ll2_location_id', '=', 12)
      .executeTakeFirstOrThrow();
    expect(again.source).toBe('ll2');
  });

  it('pairs every seed site with a SATCAT code CelesTrak publishes', async () => {
    const { LAUNCH_SITE_NAMES } = await import('@kaksha/shared');
    for (const s of LAUNCH_SITE_SEED) expect(LAUNCH_SITE_NAMES[s.satcatCode], s.name).toBeDefined();
    expect(new Set(LAUNCH_SITE_SEED.map((s) => s.ll2LocationId)).size).toBe(LAUNCH_SITE_SEED.length);
  });
});
