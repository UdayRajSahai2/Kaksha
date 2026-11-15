/** SWPC ingestion against a real Postgres schema, with scripted source answers (docs/QC.md). */
import { sql } from 'kysely';
import { pino } from 'pino';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { Db } from '../db/connection.ts';
import { freshTestSchema } from '../db/test-database.ts';
import { type PoliteClient, type SourceResponse, SourceStopError } from '../sources/http.ts';
import { parseProduct } from '../sources/swpc.ts';
import { ingestSwpc } from './ingest-swpc.ts';

const log = pino({ level: 'silent' });
let db: Db;

// Shapes as published on 15 November 2026 (sources/swpc.ts).
const KP = [
  { time_tag: '2026-11-15T00:00:00', Kp: 2.0, a_running: 7, station_count: 8 },
  { time_tag: '2026-11-15T03:00:00', Kp: 1.0, a_running: 4, station_count: 8 },
];
const F107 = [
  { time_tag: '2026-11-14T22:00:00', frequency: 2800, flux: 125.0, reporting_schedule: 'Afternoon' },
  {
    time_tag: '2026-11-14T20:00:00',
    frequency: 2800,
    flux: 124.0,
    reporting_schedule: 'Noon',
    ninety_day_mean: 112.0,
  },
  { time_tag: '2026-11-14T17:00:00', frequency: 2800, flux: 131.0, reporting_schedule: 'Morning' },
];

const ok = (json: unknown): SourceResponse => ({
  body: JSON.stringify(json),
  fetchedAtMs: Date.parse('2026-11-15T08:00:00Z'),
  fromCache: false,
  httpStatus: 200,
});

function scripted(answers: Record<string, (SourceResponse | Error)[]>): PoliteClient {
  return {
    get: async ({ cacheKey }) => {
      const next = answers[cacheKey]?.shift();
      if (next === undefined) throw new Error(`No scripted answer for ${cacheKey}`);
      if (next instanceof Error) throw next;
      return next;
    },
  };
}

beforeAll(async () => {
  db = await freshTestSchema('swpc_test');
});
afterAll(async () => {
  await db.destroy();
});
beforeEach(async () => {
  await sql`TRUNCATE ingestion_runs, space_weather RESTART IDENTITY CASCADE`.execute(db);
});

describe('parseProduct', () => {
  it('reads Kp as UTC and keeps only the noon F10.7 reading', () => {
    expect(parseProduct('kp', JSON.stringify(KP))).toEqual([
      { timeTag: '2026-11-15T00:00:00Z', value: 2 },
      { timeTag: '2026-11-15T03:00:00Z', value: 1 },
    ]);
    expect(parseProduct('f107', JSON.stringify(F107))).toEqual([
      { timeTag: '2026-11-14T20:00:00Z', value: 124 },
    ]);
  });

  it('rejects a changed shape instead of storing nonsense', () => {
    expect(() =>
      parseProduct(
        'kp',
        JSON.stringify([
          ['time_tag', 'Kp'],
          ['2026-11-15 00:00:00', '2'],
        ]),
      ),
    ).toThrow();
    expect(() => parseProduct('kp', JSON.stringify([{ time_tag: '2026-11-15T00:00:00', Kp: 12 }]))).toThrow();
  });
});

describe('ingestSwpc', () => {
  it('stores both indices, records the runs and is idempotent', async () => {
    const client = scripted({ kp: [ok(KP), ok(KP)], f107: [ok(F107), ok(F107)] });
    await ingestSwpc({ db, client, log }, { resume: false });
    const second = await ingestSwpc({ db, client, log }, { resume: false });
    expect(second.map((s) => s.status)).toEqual(['ok', 'ok']);
    const rows = await db
      .selectFrom('space_weather')
      .select(['index_name', 'value'])
      .orderBy('time_tag')
      .execute();
    expect(rows).toEqual([
      { index_name: 'f107', value: 124 },
      { index_name: 'kp', value: 2 },
      { index_name: 'kp', value: 1 },
    ]);
    const runs = await db.selectFrom('ingestion_runs').select(['source', 'status']).execute();
    expect(runs).toHaveLength(4);
    expect(runs.every((r) => r.source === 'swpc' && r.status === 'ok')).toBe(true);
  });

  it('stops on a 403 and skips later runs until resumed', async () => {
    const client = scripted({
      kp: [new SourceStopError('swpc', 403, 'Forbidden'), ok(KP)],
      f107: [ok(F107)],
    });
    const first = await ingestSwpc({ db, client, log }, { resume: false });
    expect(first.map((s) => s.status)).toEqual(['stopped', 'skipped']);
    const again = await ingestSwpc({ db, client, log }, { resume: false });
    expect(again.map((s) => s.status)).toEqual(['skipped', 'skipped']);
    const resumed = await ingestSwpc({ db, client, log }, { resume: true });
    expect(resumed.map((s) => s.status)).toEqual(['ok', 'ok']);
  });
});
