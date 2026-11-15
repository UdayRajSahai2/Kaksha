/**
 * Space-Track backfill against a fake Space-Track (no network) and a real Postgres schema.
 * Records are synthetic; no Space-Track data is in the repo (docs/data-sources.md).
 */
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { sql } from 'kysely';
import { pino } from 'pino';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { omm } from '../__fixtures__/omm.ts';
import type { Db } from '../db/connection.ts';
import { freshTestSchema } from '../db/test-database.ts';
import { normaliseRecord, OBJECTS_PER_QUERY, spacetrackClient } from '../sources/spacetrack.ts';
import { backfillSpacetrack } from './backfill-spacetrack.ts';

const log = pino({ level: 'silent' });
const credentials = { identity: 'user@example.test', password: 'not-a-real-password' };
const SINCE = '2026-11-01';

/** Space-Track's JSON as community clients describe it: every value a string. */
function asStrings(record: Record<string, unknown>): Record<string, string> {
  return Object.fromEntries(Object.entries(record).map(([k, v]) => [k, String(v)]));
}

type Call = { url: string; method: string; cookie: string | null; body: string };

function fakeSpacetrack(options: { loginOk?: boolean; historyStatus?: number } = {}) {
  const calls: Call[] = [];
  const fetch = async (url: string, init: RequestInit) => {
    const headers = new Headers(init.headers);
    calls.push({
      url,
      method: init.method ?? 'GET',
      cookie: headers.get('cookie'),
      body: String(init.body ?? ''),
    });
    if (url.endsWith('/ajaxauth/login')) {
      return options.loginOk === false
        ? new Response('{"Login":"Failed"}', { status: 200 })
        : new Response('""', {
            status: 200,
            headers: { 'Set-Cookie': 'chocolatechip=abc123; path=/; HttpOnly' },
          });
    }
    if (url.endsWith('/ajaxauth/logout')) return new Response('"Successfully logged out"', { status: 200 });
    if (options.historyStatus !== undefined)
      return new Response('Too many', { status: options.historyStatus });
    const ids = (url.match(/NORAD_CAT_ID\/([\d,]+)/)?.[1] ?? '').split(',').map(Number);
    const records = ids.flatMap((id) => [
      asStrings(omm({ NORAD_CAT_ID: id, EPOCH: '2026-11-05T01:00:00.000000' })),
      asStrings(omm({ NORAD_CAT_ID: id, EPOCH: '2026-11-06T01:00:00.000000' })),
    ]);
    return new Response(JSON.stringify(records), { status: 200 });
  };
  return { calls, fetch };
}

let db: Db;
let cacheDir: string;
beforeAll(async () => {
  db = await freshTestSchema('spacetrack_test');
});
afterAll(async () => {
  await db.destroy();
});
beforeEach(async () => {
  cacheDir = await mkdtemp(join(tmpdir(), 'kaksha-st-'));
  await sql`TRUNCATE ingestion_runs, element_sets, element_set_rejects, tracked_objects, spacetrack_backfills RESTART IDENTITY CASCADE`.execute(
    db,
  );
  const tracked = Array.from({ length: OBJECTS_PER_QUERY + 3 }, (_, i) => ({
    norad_id: 90001 + i,
    reason: 'test',
  }));
  await db.insertInto('tracked_objects').values(tracked).execute();
});
afterEach(async () => {
  await rm(cacheDir, { recursive: true, force: true });
});

const client = (fetch: ReturnType<typeof fakeSpacetrack>['fetch']) =>
  spacetrackClient({
    cacheDir,
    contact: undefined,
    fetch,
    sleep: async () => {},
    nowMs: () => Date.parse('2026-11-12T08:00:00Z'),
  });

describe('Space-Track backfill', () => {
  it('logs in once, batches objects, sends the session cookie and logs out', async () => {
    const fake = fakeSpacetrack();
    const summary = await backfillSpacetrack(
      { db, client: client(fake.fetch), log, credentials },
      { sinceIsoDate: SINCE },
    );

    expect(summary).toMatchObject({ objects: 28, batches: 2, inserted: 56, rejected: 0, stopped: false });
    expect(fake.calls.map((c) => c.method)).toEqual(['POST', 'GET', 'GET', 'GET']);
    expect(fake.calls[0]?.body).toBe('identity=user%40example.test&password=not-a-real-password');
    const query = fake.calls[1];
    expect(query?.cookie).toBe('chocolatechip=abc123');
    expect(query?.url).toContain('/basicspacedata/query/class/gp_history/NORAD_CAT_ID/90001,90002,');
    expect(query?.url).toContain(`/EPOCH/%3E${SINCE}/`);
    expect(query?.url).toMatch(/\/format\/json$/);
    expect(fake.calls[3]?.url).toMatch(/\/ajaxauth\/logout$/);
  });

  it('stores the history under source spacetrack and records each object as downloaded', async () => {
    await backfillSpacetrack(
      { db, client: client(fakeSpacetrack().fetch), log, credentials },
      { sinceIsoDate: SINCE },
    );
    const rows = await db.selectFrom('element_sets').select(['source']).distinct().execute();
    expect(rows).toEqual([{ source: 'spacetrack' }]);
    const done = await db
      .selectFrom('spacetrack_backfills')
      .selectAll()
      .where('norad_id', '=', 90001)
      .executeTakeFirstOrThrow();
    expect(done.element_sets).toBe(2);
  });

  it('never downloads an object twice (Space-Track: gp_history "1 / lifetime")', async () => {
    await backfillSpacetrack(
      { db, client: client(fakeSpacetrack().fetch), log, credentials },
      { sinceIsoDate: SINCE },
    );
    const second = fakeSpacetrack();
    const summary = await backfillSpacetrack(
      { db, client: client(second.fetch), log, credentials },
      { sinceIsoDate: SINCE },
    );
    expect(summary).toMatchObject({ objects: 0, batches: 0 });
    expect(second.calls).toEqual([]);
  });

  it('downloads a given list of untracked objects once, skipping ones already downloaded', async () => {
    await backfillSpacetrack(
      { db, client: client(fakeSpacetrack().fetch), log, credentials },
      { sinceIsoDate: SINCE },
    );
    const fake = fakeSpacetrack();
    const summary = await backfillSpacetrack(
      { db, client: client(fake.fetch), log, credentials },
      { sinceIsoDate: SINCE, noradIds: [95002, 90001, 95001, 95002] },
    );
    expect(summary).toMatchObject({ objects: 2, batches: 1, stopped: false });
    expect(fake.calls[1]?.url).toContain('/NORAD_CAT_ID/95001,95002/');
  });

  it('a failed login stops before any query', async () => {
    const fake = fakeSpacetrack({ loginOk: false });
    await expect(
      backfillSpacetrack({ db, client: client(fake.fetch), log, credentials }, { sinceIsoDate: SINCE }),
    ).rejects.toThrow(/login failed/);
    expect(fake.calls).toHaveLength(1);
  });

  it('a 403 stops the backfill, records the run and still logs out', async () => {
    const fake = fakeSpacetrack({ historyStatus: 403 });
    const summary = await backfillSpacetrack(
      { db, client: client(fake.fetch), log, credentials },
      { sinceIsoDate: SINCE },
    );
    expect(summary).toMatchObject({ batches: 1, stopped: true });
    const run = await db.selectFrom('ingestion_runs').selectAll().executeTakeFirstOrThrow();
    expect(run).toMatchObject({ source: 'spacetrack', status: 'stopped', http_status: 403 });
    expect(await db.selectFrom('spacetrack_backfills').selectAll().execute()).toEqual([]);
    expect(fake.calls.at(-1)?.url).toMatch(/logout$/);
  });
});

describe('normaliseRecord', () => {
  it('turns numeric strings into numbers and leaves the rest', () => {
    expect(
      normaliseRecord({ MEAN_MOTION: '15.49', BSTAR: '-1.2e-5', OBJECT_NAME: '123', ECCENTRICITY: 'n/a' }),
    ).toEqual({
      MEAN_MOTION: 15.49,
      BSTAR: -1.2e-5,
      OBJECT_NAME: '123',
      ECCENTRICITY: 'n/a',
    });
  });
});
