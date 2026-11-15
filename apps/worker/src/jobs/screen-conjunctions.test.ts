/** Screening job and CDM parsing against a real Postgres schema (docs/QC.md). */
import { sql } from 'kysely';
import { pino } from 'pino';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { FETCHED_AT_MS, omm } from '../__fixtures__/omm.ts';
import type { Db } from '../db/connection.ts';
import { freshTestSchema } from '../db/test-database.ts';
import { parseCdms } from './ingest-spacetrack-snapshot.ts';
import { loadCatalogue, screenPrimary } from './screen-conjunctions.ts';
import { insertElementSets } from './store-elements.ts';
import { validateOmm } from './validate-omm.ts';

const log = pino({ level: 'silent' });
let db: Db;
let runId: string;
const EPOCH_MS = Date.parse('2026-11-12T04:11:25.732896Z');

beforeAll(async () => {
  db = await freshTestSchema('screen_test');
});
afterAll(async () => {
  await db.destroy();
});
beforeEach(async () => {
  await sql`TRUNCATE ingestion_runs, element_sets, conjunctions, cdms RESTART IDENTITY CASCADE`.execute(db);
  runId = (
    await db
      .insertInto('ingestion_runs')
      .values({ source: 'test', request: 'test', status: 'ok' })
      .returning('id')
      .executeTakeFirstOrThrow()
  ).id;
});

async function store(source: string, records: Record<string, unknown>[]) {
  const valid = records.map((raw) => {
    const r = validateOmm(raw, FETCHED_AT_MS);
    if (!r.ok) throw new Error(r.reject.detail);
    return { value: r.value, raw };
  });
  await insertElementSets(db, source, runId, valid);
}

describe('loadCatalogue', () => {
  it('takes the newest element set of each object across sources', async () => {
    await store('celestrak', [omm({ NORAD_CAT_ID: 90001 })]);
    await store('spacetrack', [
      omm({ NORAD_CAT_ID: 90001, EPOCH: '2026-11-12T06:00:00.000000' }),
      omm({ NORAD_CAT_ID: 90002, MEAN_ANOMALY: 10 }),
    ]);
    const catalogue = await loadCatalogue(db);
    expect(catalogue.map((c) => [c.noradId, c.source, c.epochIso])).toEqual([
      [90001, 'spacetrack', '2026-11-12T06:00:00.000000Z'],
      [90002, 'spacetrack', '2026-11-12T04:11:25.732896Z'],
    ]);
  });
});

describe('screenPrimary', () => {
  it('drops co-located objects, keeps real approaches, and replaces rows on a re-run', async () => {
    await store('celestrak', [
      omm({ NORAD_CAT_ID: 90001 }),
      // Docked: the same elements under another number.
      omm({ NORAD_CAT_ID: 90002 }),
      // A plane tilted slightly (node +0.05 deg, inclination +0.1 deg): crosses the primary's track.
      omm({ NORAD_CAT_ID: 90003, INCLINATION: 51.7, RA_OF_ASC_NODE: 287.85 }),
    ]);
    const catalogue = await loadCatalogue(db);
    const first = await screenPrimary(db, log, 90001, catalogue, EPOCH_MS - 600_000, {
      days: 0.02,
      thresholdKm: 10,
    });
    expect(first?.coLocated).toBe(1);
    const rows = await db.selectFrom('conjunctions').selectAll().execute();
    expect(rows.map((r) => r.secondary_id)).toContain(90003);
    expect(rows.every((r) => r.secondary_id !== 90002)).toBe(true);
    expect(rows.every((r) => r.uses_spacetrack === false && r.model_version === 'screen-v1')).toBe(true);
    await screenPrimary(db, log, 90001, catalogue, EPOCH_MS - 600_000, { days: 0.02, thresholdKm: 10 });
    expect(await db.selectFrom('conjunctions').selectAll().execute()).toHaveLength(rows.length);
  });

  it('returns null when the primary has no element set', async () => {
    expect(await screenPrimary(db, log, 12345, [], EPOCH_MS)).toBeNull();
  });
});

describe('parseCdms', () => {
  // Field names and types as in Space-Track's modeldef for cdm_public (15 November 2026);
  // values made up.
  const record = {
    CDM_ID: '1234567',
    CREATED: '2026-11-15 06:12:00.000000',
    EMERGENCY_REPORTABLE: 'Y',
    TCA: '2026-11-16 10:00:20.123000',
    MIN_RNG: '231',
    PC: '0.00012',
    SAT_1_ID: '25544',
    SAT_1_NAME: 'ISS (ZARYA)',
    SAT1_OBJECT_TYPE: 'PAYLOAD',
    SAT1_RCS: 'LARGE',
    SAT_1_EXCL_VOL: '5.00',
    SAT_2_ID: '43013',
    SAT_2_NAME: 'OBJECT',
    SAT2_OBJECT_TYPE: 'DEBRIS',
    SAT2_RCS: 'SMALL',
    SAT_2_EXCL_VOL: '5.00',
  };

  it('reads numbers given as strings and Space-Track datetimes as UTC', () => {
    const [parsed] = parseCdms(JSON.stringify([record]));
    expect(parsed?.r).toMatchObject({
      CDM_ID: 1234567,
      TCA: '2026-11-16T10:00:20.123000Z',
      MIN_RNG: 231,
      PC: 0.00012,
      SAT_1_ID: 25544,
      EMERGENCY_REPORTABLE: 'Y',
    });
  });

  it('rejects a record without a TCA', () => {
    expect(() => parseCdms(JSON.stringify([{ ...record, TCA: null }]))).toThrow();
  });
});
