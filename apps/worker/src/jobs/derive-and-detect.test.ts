/** Derived elements and stored events, against a real Postgres schema (docs/QC.md). */
import { DECAY_MODEL_VERSION, DETECTOR_VERSION } from '@kaksha/astro';
import { sql } from 'kysely';
import { pino } from 'pino';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { omm } from '../__fixtures__/omm.ts';
import type { Db } from '../db/connection.ts';
import { freshTestSchema } from '../db/test-database.ts';
import { deriveAndDetect, MODEL_VERSION } from './derive-and-detect.ts';
import { insertElementSets } from './store-elements.ts';
import { validateOmm } from './validate-omm.ts';

const log = pino({ level: 'silent' });
const DAY_MS = 86_400_000;
const T0 = Date.parse('2026-08-01T00:00:00Z');
let db: Db;
let runId: string;

beforeAll(async () => {
  db = await freshTestSchema('derive_test');
});
afterAll(async () => {
  await db.destroy();
});
beforeEach(async () => {
  await sql`TRUNCATE ingestion_runs, element_sets, element_set_rejects, tracked_objects, spacetrack_backfills, derived_elements, orbit_events, decay_estimates RESTART IDENTITY CASCADE`.execute(
    db,
  );
  const run = await db
    .insertInto('ingestion_runs')
    .values({ source: 'test', request: 'test', status: 'ok' })
    .returning('id')
    .executeTakeFirstOrThrow();
  runId = run.id;
  await db.insertInto('tracked_objects').values({ norad_id: 90001, reason: 'test' }).execute();
});

/**
 * Sixty days, two element sets a day, mean motion decaying slowly; a reboost on day 40 lowers
 * the mean motion by 0.0035 rev/day (about +1.0 km in a at 6,795 km). Deterministic jitter.
 */
async function seedHistory(source: string, from = 0, to = 120, epochOffsetMs = 0) {
  const valid = [];
  for (let n = from; n < to; n++) {
    const day = n / 2;
    const jitter = Math.sin(n * 12.9898) * 0.000004;
    const meanMotion = 15.5 + 0.00002 * day + jitter - (day >= 40 ? 0.0035 : 0);
    const epoch = new Date(T0 + day * DAY_MS + epochOffsetMs).toISOString().replace('Z', '');
    const raw = omm({ EPOCH: epoch, MEAN_MOTION: meanMotion });
    const result = validateOmm(raw, T0 + 200 * DAY_MS);
    if (!result.ok) throw new Error(result.reject.detail);
    valid.push({ value: result.value, raw });
  }
  await insertElementSets(db, source, runId, valid);
}

describe('deriveAndDetect', () => {
  it('stores one decay estimate per object, fitted only after the latest manoeuvre', async () => {
    await seedHistory('celestrak');
    const nowMs = T0 + 61 * DAY_MS;
    await deriveAndDetect(db, log, nowMs);
    await deriveAndDetect(db, log, nowMs);
    const rows = await db.selectFrom('decay_estimates').selectAll().execute();
    expect(rows).toHaveLength(1);
    const [d] = rows;
    expect(d).toMatchObject({
      model_version: DECAY_MODEL_VERSION,
      status: 'estimated',
      uses_spacetrack: false,
    });
    expect(d?.since_manoeuvre?.getTime()).toBe(T0 + 40 * DAY_MS);
    expect(d?.element_epoch?.getTime()).toBe(T0 + 59.5 * DAY_MS);
    // The fit window must not reach back across the reboost on day 40.
    expect(d?.fit_window_days).toBeLessThanOrEqual(14);
    expect(d?.earliest?.getTime()).toBeLessThan(d?.latest?.getTime() ?? 0);
    expect(d?.earliest?.getTime()).toBeGreaterThan(nowMs);
  });

  it('derives each element set once, with the model version', async () => {
    await seedHistory('celestrak');
    const first = await deriveAndDetect(db, log);
    const second = await deriveAndDetect(db, log);
    expect(first.derived).toBe(120);
    expect(second.derived).toBe(0);
    const row = await db.selectFrom('derived_elements').selectAll().limit(1).executeTakeFirstOrThrow();
    expect(row.model_version).toBe(MODEL_VERSION);
    expect(row.semi_major_axis_km).toBeGreaterThan(6700);
  });

  it('stores the reboost once, bracketed by the element sets either side, and re-runs without duplicates', async () => {
    await seedHistory('celestrak');
    await deriveAndDetect(db, log);
    await deriveAndDetect(db, log);
    const events = await db.selectFrom('orbit_events').selectAll().execute();
    expect(events).toHaveLength(1);
    const [e] = events;
    expect(e).toMatchObject({ kind: 'raise', detector_version: DETECTOR_VERSION, uses_spacetrack: false });
    expect(e?.before_epoch.getTime()).toBe(T0 + 39.5 * DAY_MS);
    expect(e?.after_epoch.getTime()).toBe(T0 + 40 * DAY_MS);
    expect(e?.step).toBeGreaterThan(0.8);
    expect(e?.step).toBeLessThan(1.2);
  });

  it('counts an element set published by both sources once, even with epochs 1 ms apart', async () => {
    await seedHistory('celestrak');
    await seedHistory('spacetrack', 0, 120, 1);
    await deriveAndDetect(db, log);
    const events = await db.selectFrom('orbit_events').selectAll().execute();
    expect(events).toHaveLength(1);
    expect(events[0]?.uses_spacetrack).toBe(false);
  });

  it('marks an event that rests on Space-Track-only epochs, so public instances can hide it', async () => {
    await seedHistory('spacetrack', 0, 120);
    await seedHistory('celestrak', 100, 120);
    await deriveAndDetect(db, log);
    const [e] = await db.selectFrom('orbit_events').selectAll().execute();
    expect(e?.uses_spacetrack).toBe(true);
  });
});
