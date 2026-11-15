/**
 * Integration tests against a real PostgreSQL (TEST_DATABASE_URL, docs/QC.md "Ingestion").
 * The tests run in their own schema (worker_test), rebuilt from the migrations each time.
 */
import { sql } from 'kysely';
import { pino } from 'pino';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { FETCHED_AT_MS, omm } from '../__fixtures__/omm.ts';
import type { Db } from '../db/connection.ts';
import { migrateToLatest } from '../db/migrations.ts';
import { freshTestSchema } from '../db/test-database.ts';
import { type PoliteClient, type SourceResponse, SourceStopError } from '../sources/http.ts';
import { type CelestrakGroup, ingestCelestrak } from './ingest-celestrak.ts';

const log = pino({ level: 'silent' });
const HISTORY: CelestrakGroup = { group: 'stations', keepHistory: true };
const LATEST_ONLY: CelestrakGroup = { group: 'active', keepHistory: false };

type Answer = SourceResponse | Error;

/** A source client that answers each group from a script instead of the network. */
function scripted(answers: Record<string, Answer[]>): PoliteClient {
  return {
    get: async ({ cacheKey }) => {
      const next = answers[cacheKey]?.shift();
      if (next === undefined) throw new Error(`No scripted answer for ${cacheKey}`);
      if (next instanceof Error) throw next;
      return next;
    },
  };
}

function body(records: unknown[], fromCache = false): SourceResponse {
  return {
    body: JSON.stringify(records),
    fetchedAtMs: FETCHED_AT_MS,
    fromCache,
    httpStatus: fromCache ? null : 200,
  };
}

let db: Db;

beforeAll(async () => {
  db = await freshTestSchema('worker_test');
});

beforeEach(async () => {
  await sql`TRUNCATE ingestion_runs, element_sets, element_set_rejects, tracked_objects RESTART IDENTITY CASCADE`.execute(
    db,
  );
});

afterAll(async () => {
  await db.destroy();
});

const count = async (table: 'element_sets' | 'element_set_rejects' | 'tracked_objects') =>
  Number((await db.selectFrom(table).select(db.fn.countAll().as('n')).executeTakeFirstOrThrow()).n);

describe('CelesTrak ingestion', () => {
  it('migrations are idempotent', async () => {
    expect(await migrateToLatest(db, 'worker_test')).toEqual([]);
  });

  it('inserts element sets and records the run', async () => {
    const records = [omm(), omm({ NORAD_CAT_ID: 90002 })];
    const client = scripted({ 'GROUP=active': [body(records)] });
    const [summary] = await ingestCelestrak({ db, client, log }, { resume: false, groups: [LATEST_ONLY] });

    expect(summary).toMatchObject({ status: 'ok', fetched: 2, inserted: 2, rejected: 0 });
    const run = await db.selectFrom('ingestion_runs').selectAll().executeTakeFirstOrThrow();
    expect(run).toMatchObject({
      source: 'celestrak',
      request: 'GROUP=active',
      status: 'ok',
      from_cache: false,
      http_status: 200,
      fetched: 2,
      inserted: 2,
    });
    expect(run.fetched_at?.toISOString()).toBe(new Date(FETCHED_AT_MS).toISOString());
  });

  it('stores the epoch to the microsecond and keeps the raw OMM', async () => {
    const client = scripted({ 'GROUP=active': [body([omm()])] });
    await ingestCelestrak({ db, client, log }, { resume: false, groups: [LATEST_ONLY] });
    const row = await sql<{ epoch_text: string; raw_omm: Record<string, unknown> }>`
      SELECT to_char(epoch AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US') AS epoch_text, raw_omm
      FROM element_sets
    `.execute(db);
    expect(row.rows[0]?.epoch_text).toBe('2026-11-12T04:11:25.732896');
    expect(row.rows[0]?.raw_omm).toEqual(omm());
  });

  it('re-running the same data inserts zero rows (ING-02)', async () => {
    const records = [omm(), omm({ NORAD_CAT_ID: 90002 })];
    const client = scripted({ 'GROUP=active': [body(records), body(records, true)] });
    await ingestCelestrak({ db, client, log }, { resume: false, groups: [LATEST_ONLY] });
    const [second] = await ingestCelestrak({ db, client, log }, { resume: false, groups: [LATEST_ONLY] });

    expect(second).toMatchObject({ status: 'ok', fetched: 2, inserted: 0 });
    expect(await count('element_sets')).toBe(2);
  });

  it('quarantines bad records with a reason, once', async () => {
    const records = [omm(), omm({ NORAD_CAT_ID: 90003, ECCENTRICITY: 1.5 }), { garbage: true }];
    const client = scripted({ 'GROUP=active': [body(records), body(records, true)] });
    const [first] = await ingestCelestrak({ db, client, log }, { resume: false, groups: [LATEST_ONLY] });
    await ingestCelestrak({ db, client, log }, { resume: false, groups: [LATEST_ONLY] });

    expect(first).toMatchObject({ fetched: 3, inserted: 1, rejected: 2 });
    const rejects = await db
      .selectFrom('element_set_rejects')
      .select(['norad_id', 'reason'])
      .orderBy('id')
      .execute();
    expect(rejects).toEqual([
      { norad_id: 90003, reason: 'eccentricity-out-of-range' },
      { norad_id: null, reason: 'schema' },
    ]);
  });

  it('keeps every element set of a tracked object but only the latest of others (ING-06)', async () => {
    const older = { EPOCH: '2026-11-11T04:00:00.000000' };
    const client = scripted({
      'GROUP=stations': [body([omm({ ...older })]), body([omm()])],
      'GROUP=active': [
        body([omm({ ...older }), omm({ ...older, NORAD_CAT_ID: 90002 })]),
        body([omm(), omm({ NORAD_CAT_ID: 90002 })]),
      ],
    });
    const groups = [HISTORY, LATEST_ONLY];
    await ingestCelestrak({ db, client, log }, { resume: false, groups });
    const [, active] = await ingestCelestrak({ db, client, log }, { resume: false, groups });

    expect(active).toMatchObject({ pruned: 1 });
    const rows = await db
      .selectFrom('element_sets')
      .select(['norad_id'])
      .select(sql<string>`to_char(epoch AT TIME ZONE 'UTC', 'YYYY-MM-DD')`.as('day'))
      .orderBy('norad_id')
      .orderBy('epoch')
      .execute();
    expect(rows).toEqual([
      { norad_id: 90001, day: '2026-11-11' },
      { norad_id: 90001, day: '2026-11-12' },
      { norad_id: 90002, day: '2026-11-12' },
    ]);
    expect(await count('tracked_objects')).toBe(1);
  });

  it('records a run that fails on an unreadable response', async () => {
    const client = scripted({
      'GROUP=active': [
        { body: 'No GP data found', fetchedAtMs: FETCHED_AT_MS, fromCache: false, httpStatus: 200 },
      ],
    });
    const [summary] = await ingestCelestrak({ db, client, log }, { resume: false, groups: [LATEST_ONLY] });
    expect(summary?.status).toBe('error');
    const run = await db.selectFrom('ingestion_runs').selectAll().executeTakeFirstOrThrow();
    expect(run).toMatchObject({ status: 'error', inserted: 0 });
    expect(run.error).toMatch(/not JSON/);
    expect(run.finished_at).not.toBeNull();
  });

  it('a stop halts the remaining groups and later runs until resumed', async () => {
    const stop = new SourceStopError('celestrak', 403, 'GP data has not updated');
    const client = scripted({
      'GROUP=stations': [stop, body([omm()])],
      'GROUP=active': [body([omm({ NORAD_CAT_ID: 90002 })])],
    });
    const groups = [HISTORY, LATEST_ONLY];
    const first = await ingestCelestrak({ db, client, log }, { resume: false, groups });
    const scheduled = await ingestCelestrak({ db, client, log }, { resume: false, groups });
    const resumed = await ingestCelestrak({ db, client, log }, { resume: true, groups });

    expect(first.map((s) => s.status)).toEqual(['stopped', 'skipped']);
    expect(scheduled.map((s) => s.status)).toEqual(['skipped', 'skipped']);
    expect(resumed.map((s) => s.status)).toEqual(['ok', 'ok']);
    const stopped = await db
      .selectFrom('ingestion_runs')
      .selectAll()
      .where('status', '=', 'stopped')
      .executeTakeFirstOrThrow();
    expect(stopped).toMatchObject({ http_status: 403, request: 'GROUP=stations' });
    expect(await count('element_sets')).toBe(2);
  });
});
