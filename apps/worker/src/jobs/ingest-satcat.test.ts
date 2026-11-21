/** SATCAT ingestion against a real Postgres schema, with scripted source answers (docs/QC.md). */
import { sql } from 'kysely';
import { pino } from 'pino';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { Db } from '../db/connection.ts';
import { freshTestSchema } from '../db/test-database.ts';
import { type PoliteClient, type SourceResponse, SourceStopError } from '../sources/http.ts';
import { parseSatcat, SATCAT_REQUEST } from '../sources/satcat.ts';
import { ingestSatcat } from './ingest-satcat.ts';

const log = pino({ level: 'silent' });
let db: Db;

// Synthetic rows in the published column order (sources/satcat.ts); not copied from the file.
const HEADER =
  'OBJECT_NAME,OBJECT_ID,NORAD_CAT_ID,OBJECT_TYPE,OPS_STATUS_CODE,OWNER,LAUNCH_DATE,LAUNCH_SITE,DECAY_DATE,PERIOD,INCLINATION,APOGEE,PERIGEE,RCS,DATA_STATUS_CODE,ORBIT_CENTER,ORBIT_TYPE';
const STATION = 'TEST STATION,1998-067A,90001,PAY,+,ISS,1998-11-20,TYMSC,,92.9,51.63,422,415,399.05,,EA,ORB';
const BODY = '"TEST R/B, STAGE 2",2001-001B,90002,R/B,,CIS,2001-01-01,PLMSC,2001-03-04,,,,,,NCE,EA,IMP';
const DEBRIS = 'TEST DEB,2007-001C,100123,DEB,-,PRC,2007-01-11,TAISC,,98.1,98.6,800,700,0.02,,EA,ORB';
const csv = (...rows: string[]) => [HEADER, ...rows].join('\r\n');

const ok = (body: string): SourceResponse => ({
  body,
  fetchedAtMs: Date.parse('2026-11-16T05:35:00Z'),
  fromCache: false,
  httpStatus: 200,
});

function scripted(answers: (SourceResponse | Error)[]): PoliteClient {
  return {
    get: async ({ cacheKey }) => {
      expect(cacheKey).toBe(SATCAT_REQUEST);
      const next = answers.shift();
      if (next === undefined) throw new Error('No scripted answer');
      if (next instanceof Error) throw next;
      return next;
    },
  };
}

beforeAll(async () => {
  db = await freshTestSchema('satcat_test');
});
afterAll(async () => {
  await db.destroy();
});
beforeEach(async () => {
  await sql`TRUNCATE ingestion_runs, satcat RESTART IDENTITY CASCADE`.execute(db);
});

describe('parseSatcat', () => {
  it('reads blanks as null, numbers as numbers and a quoted name with a comma', () => {
    const { rows, rejected } = parseSatcat(csv(STATION, BODY, DEBRIS));
    expect(rejected).toEqual([]);
    expect(rows[0]).toMatchObject({
      norad_id: 90001,
      ops_status_code: '+',
      apogee_km: 422,
      decay_date: null,
    });
    expect(rows[1]).toMatchObject({
      object_name: 'TEST R/B, STAGE 2',
      ops_status_code: null,
      period_min: null,
      decay_date: '2001-03-04',
      data_status_code: 'NCE',
    });
    expect(rows[2]?.norad_id).toBe(100123);
  });

  it('counts a bad row without storing it', () => {
    const bad = STATION.replace('90001,PAY', '90003,SAT');
    const { rows, rejected } = parseSatcat(csv(STATION, BODY, bad));
    expect(rows).toHaveLength(2);
    expect(rejected).toEqual([{ line: 4, reason: expect.any(String) }]);
  });

  it('fails the whole file when a required column is missing', () => {
    expect(() => parseSatcat('OBJECT_NAME,NORAD_CAT_ID\nX,1\n')).toThrow(/header lacks/);
  });
});

describe('ingestSatcat', () => {
  it('stores the catalogue and replaces it on the next download', async () => {
    const client = scripted([ok(csv(STATION, BODY, DEBRIS)), ok(csv(STATION.replace(',+,', ',-,'), DEBRIS))]);
    expect(await ingestSatcat({ db, client, log }, { resume: false })).toMatchObject({
      status: 'ok',
      fetched: 3,
    });
    expect(await ingestSatcat({ db, client, log }, { resume: false })).toMatchObject({
      status: 'ok',
      fetched: 2,
    });

    const rows = await db
      .selectFrom('satcat')
      .select(['norad_id', 'ops_status_code'])
      .orderBy('norad_id')
      .execute();
    expect(rows).toEqual([
      { norad_id: 90001, ops_status_code: '-' },
      { norad_id: 100123, ops_status_code: '-' },
    ]);
    const runs = await db.selectFrom('ingestion_runs').select(['request', 'status', 'inserted']).execute();
    expect(runs).toEqual([
      { request: 'SATCAT', status: 'ok', inserted: 3 },
      { request: 'SATCAT', status: 'ok', inserted: 2 },
    ]);
  });

  it('stops on a refusal and skips the next run until resumed', async () => {
    const client = scripted([new SourceStopError('celestrak', 403, 'Forbidden'), ok(csv(STATION))]);
    expect((await ingestSatcat({ db, client, log }, { resume: false })).status).toBe('stopped');
    expect((await ingestSatcat({ db, client, log }, { resume: false })).status).toBe('skipped');
    expect((await ingestSatcat({ db, client, log }, { resume: true })).status).toBe('ok');
  });

  it('keeps the previous catalogue when a download fails to parse', async () => {
    const client = scripted([ok(csv(STATION)), ok('not,a,satcat\n1,2,3\n')]);
    await ingestSatcat({ db, client, log }, { resume: false });
    expect((await ingestSatcat({ db, client, log }, { resume: false })).status).toBe('error');
    expect(await db.selectFrom('satcat').select('norad_id').execute()).toEqual([{ norad_id: 90001 }]);
  });
});
