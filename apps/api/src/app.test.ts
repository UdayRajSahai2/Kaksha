/**
 * Contract tests (docs/QC.md "API"): every endpoint against its schema and the shared error
 * shape, provenance on element data, input bounds, and Space-Track rows absent in the public
 * configuration. Runs against a real Postgres in schema api_test.
 */
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { gunzipSync } from 'node:zlib';
import {
  ApiError,
  Conjunctions,
  DecayResponse,
  DerivedHistory,
  ElementHistory,
  Health,
  LatestElements,
  OrbitEvents,
  SatelliteDetail,
  SatelliteSearchResult,
  SpacecraftList,
  SpaceWeather,
} from '@kaksha/shared';
import { sql } from 'kysely';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { buildApp } from './app.ts';
import type { Db } from './db/queries.ts';
import { freshTestSchema } from './db/test-database.ts';
import { REPO_ROOT } from './env.ts';
import { buildOpenApi } from './openapi-document.ts';

let db: Db;
let runId: string;

beforeAll(async () => {
  db = await freshTestSchema('api_test');
});
afterAll(async () => {
  await db.destroy();
});

type Seed = { noradId: number; epoch: string; source?: 'celestrak' | 'spacetrack'; name?: string };

async function seed(rows: Seed[]) {
  for (const r of rows) {
    await db
      .insertInto('element_sets')
      .values({
        norad_id: r.noradId,
        source: r.source ?? 'celestrak',
        epoch: r.epoch,
        object_name: r.name ?? `OBJECT ${r.noradId}`,
        object_id: '2000-001A',
        mean_motion_rev_day: 15.5,
        eccentricity: 0.0007,
        inclination_deg: 51.6,
        raan_deg: 10,
        arg_perigee_deg: 20,
        mean_anomaly_deg: 30,
        bstar_per_earth_radii: 0.0001,
        mean_motion_dot_rev_day2: 0.00001,
        mean_motion_ddot_rev_day3: 0,
        element_set_no: 999,
        rev_at_epoch: 1000,
        tle_line1: null,
        tle_line2: null,
        raw_omm: '{}',
        ingestion_run_id: runId,
      })
      .execute();
  }
}

beforeEach(async () => {
  await sql`TRUNCATE ingestion_runs, element_sets, element_set_rejects, tracked_objects, orbit_events, decay_estimates, space_weather, conjunctions, cdms, spacecraft_ephemerides RESTART IDENTITY CASCADE`.execute(
    db,
  );
  const run = await db
    .insertInto('ingestion_runs')
    .values({
      source: 'celestrak',
      request: 'GROUP=active',
      status: 'ok',
      finished_at: new Date().toISOString(),
      inserted: 4,
    })
    .returning('id')
    .executeTakeFirstOrThrow();
  runId = run.id;
  await seed([
    { noradId: 25544, epoch: '2026-11-10T04:11:25.732896Z', name: 'ISS (ZARYA)' },
    { noradId: 25544, epoch: '2026-11-12T04:11:25.732896Z', name: 'ISS (ZARYA)' },
    { noradId: 25544, epoch: '2026-11-12T04:11:25.732896Z', source: 'spacetrack', name: 'ISS (ZARYA)' },
    { noradId: 25544, epoch: '2026-11-13T00:00:00.000001Z', source: 'spacetrack', name: 'ISS (ZARYA)' },
    { noradId: 43013, epoch: '2026-11-12T01:00:00Z', name: 'NOAA 20' },
    { noradId: 100123, epoch: '2026-11-12T02:00:00Z', name: '100% TEST_SAT' },
  ]);
  await db.insertInto('tracked_objects').values({ norad_id: 25544, reason: 'test' }).execute();
});

const publicApp = () => buildApp({ db, localFeatures: false, logger: false });
const localApp = () => buildApp({ db, localFeatures: true, logger: false });

describe('errors', () => {
  it('unknown routes return the shared error shape', async () => {
    const res = await (await publicApp()).inject('/v1/nope');
    expect(res.statusCode).toBe(404);
    expect(ApiError.parse(res.json()).error.code).toBe('not-found');
  });

  it.each([
    '/v1/satellites?limit=0',
    '/v1/satellites?limit=201',
    '/v1/satellites?limit=abc',
    `/v1/satellites?q=${'x'.repeat(65)}`,
    '/v1/satellites/0',
    '/v1/satellites/abc',
    '/v1/satellites/25544/elements?limit=5001',
    '/v1/satellites/25544/elements?from=yesterday',
  ])('%s is a 400, not a 500', async (url) => {
    const res = await (await publicApp()).inject(url);
    expect(res.statusCode).toBe(400);
    expect(ApiError.parse(res.json()).error.code).toBe('invalid-request');
  });

  it('rate limits per client with the shared error shape (API-05)', async () => {
    const app = await buildApp({ db, localFeatures: false, logger: false, rateLimitPerMinute: 2 });
    await app.inject('/v1/health');
    await app.inject('/v1/health');
    const res = await app.inject('/v1/health');
    expect(res.statusCode).toBe(429);
    expect(ApiError.parse(res.json()).error.code).toBe('rate-limited');
  });

  it('behind a trusted proxy, limits each visitor, not the proxy', async () => {
    const app = await buildApp({
      db,
      localFeatures: false,
      logger: false,
      rateLimitPerMinute: 1,
      trustProxy: true,
    });
    const from = (ip: string) => app.inject({ url: '/v1/health', headers: { 'x-forwarded-for': ip } });
    expect((await from('203.0.113.1')).statusCode).not.toBe(429);
    expect((await from('203.0.113.2')).statusCode).not.toBe(429);
    expect((await from('203.0.113.1')).statusCode).toBe(429);
  });
});

describe('GET /v1/health', () => {
  it('reports the database and the last ingestion', async () => {
    const res = await (await publicApp()).inject('/v1/health');
    expect(res.statusCode).toBe(200);
    const body = Health.parse(res.json());
    expect(body).toMatchObject({ status: 'ok', database: 'ok', lastIngestion: { request: 'GROUP=active' } });
  });
});

describe('GET /v1/satellites', () => {
  it('finds by catalogue number', async () => {
    const res = await (await publicApp()).inject('/v1/satellites?q=43013');
    const body = SatelliteSearchResult.parse(res.json());
    expect(body.items.map((i) => i.noradId)).toEqual([43013]);
  });

  it('finds by part of the name, case-insensitively, and treats % and _ literally', async () => {
    const app = await publicApp();
    const byName = SatelliteSearchResult.parse((await app.inject('/v1/satellites?q=zarya')).json());
    expect(byName.items).toMatchObject([{ noradId: 25544, tracked: true }]);
    const literal = SatelliteSearchResult.parse((await app.inject('/v1/satellites?q=100%25%20T')).json());
    expect(literal.items.map((i) => i.noradId)).toEqual([100123]);
    const underscore = SatelliteSearchResult.parse((await app.inject('/v1/satellites?q=T_S')).json());
    expect(underscore.items.map((i) => i.noradId)).toEqual([100123]);
  });

  it('pages with a cursor', async () => {
    const app = await publicApp();
    const first = SatelliteSearchResult.parse((await app.inject('/v1/satellites?limit=2')).json());
    expect(first.items.map((i) => i.noradId)).toEqual([25544, 43013]);
    expect(first.nextCursor).toBe(43013);
    const second = SatelliteSearchResult.parse(
      (await app.inject('/v1/satellites?limit=2&cursor=43013')).json(),
    );
    expect(second.items.map((i) => i.noradId)).toEqual([100123]);
    expect(second.nextCursor).toBeNull();
  });
});

describe('GET /v1/satellites/:noradId', () => {
  it('returns the latest element set with its epoch and source (API-03)', async () => {
    const res = await (await publicApp()).inject('/v1/satellites/25544');
    const body = SatelliteDetail.parse(res.json());
    expect(body.latest).toMatchObject({ epoch: '2026-11-12T04:11:25.732896Z', source: 'celestrak' });
    expect(body).toMatchObject({ tracked: true, historyCount: 2, firstEpoch: '2026-11-10T04:11:25.732896Z' });
  });

  it('is a 404 in the shared shape for an unknown object', async () => {
    const res = await (await publicApp()).inject('/v1/satellites/99999');
    expect(res.statusCode).toBe(404);
    expect(ApiError.parse(res.json()).error.code).toBe('not-found');
  });
});

describe('GET /v1/satellites/:noradId/elements', () => {
  it('returns one element set per epoch, ascending', async () => {
    const res = await (await localApp()).inject('/v1/satellites/25544/elements');
    const body = ElementHistory.parse(res.json());
    expect(body.items.map((i) => [i.epoch, i.source])).toEqual([
      ['2026-11-10T04:11:25.732896Z', 'celestrak'],
      ['2026-11-12T04:11:25.732896Z', 'celestrak'],
      ['2026-11-13T00:00:00.000001Z', 'spacetrack'],
    ]);
  });

  it('pages with nextFrom and filters by time', async () => {
    const app = await publicApp();
    const page = ElementHistory.parse((await app.inject('/v1/satellites/25544/elements?limit=1')).json());
    expect(page.nextFrom).toBe('2026-11-12T04:11:25.732896Z');
    const next = ElementHistory.parse(
      (await app.inject(`/v1/satellites/25544/elements?limit=1&from=${page.nextFrom}`)).json(),
    );
    expect(next.items.map((i) => i.epoch)).toEqual(['2026-11-12T04:11:25.732896Z']);
    expect(next.nextFrom).toBeNull();
  });
});

describe('GET /v1/elements/latest', () => {
  it('returns the newest element set of every object', async () => {
    const res = await (await publicApp()).inject('/v1/elements/latest');
    const body = LatestElements.parse(res.json());
    expect(body.count).toBe(3);
    expect(body.items.find((i) => i.noradId === 25544)?.epoch).toBe('2026-11-12T04:11:25.732896Z');
  });

  it('answers 304 to a matching If-None-Match, and a new ETag after ingestion adds rows', async () => {
    const app = await publicApp();
    const first = await app.inject('/v1/elements/latest');
    const etag = String(first.headers.etag);
    const again = await app.inject({ url: '/v1/elements/latest', headers: { 'if-none-match': etag } });
    expect(again.statusCode).toBe(304);
    expect(again.body).toBe('');

    await db
      .insertInto('ingestion_runs')
      .values({ source: 'celestrak', request: 'GROUP=active', status: 'ok', inserted: 1 })
      .execute();
    const after = await app.inject({ url: '/v1/elements/latest', headers: { 'if-none-match': etag } });
    expect(after.statusCode).toBe(200);
    expect(after.headers.etag).not.toBe(etag);
  });

  it('is gzip-compressed when the client accepts it', async () => {
    const res = await (await publicApp()).inject({
      url: '/v1/elements/latest',
      headers: { 'accept-encoding': 'gzip' },
    });
    expect(res.headers['content-encoding']).toBe('gzip');
    expect(LatestElements.parse(JSON.parse(gunzipSync(res.rawPayload).toString())).count).toBe(3);
  });
});

describe('Space-Track data stays local (spec ING-08)', () => {
  it.each([
    '/v1/elements/latest',
    '/v1/satellites/25544',
    '/v1/satellites/25544/elements',
    '/v1/satellites?q=25544',
  ])('%s has no Space-Track rows in the public configuration', async (url) => {
    const res = await (await publicApp()).inject(url);
    expect(res.statusCode).toBe(200);
    expect(res.body).not.toContain('spacetrack');
    expect(res.body).not.toContain('2026-11-13T00:00:00.000001Z');
  });

  it('a local instance serves them', async () => {
    const res = await (await localApp()).inject('/v1/satellites/25544');
    expect(SatelliteDetail.parse(res.json()).latest).toMatchObject({
      source: 'spacetrack',
      epoch: '2026-11-13T00:00:00.000001Z',
    });
  });
});

describe('history analytics (HIST-01, HIST-02)', () => {
  async function seedAnalytics() {
    const sets = await db
      .selectFrom('element_sets')
      .select(['id', 'source'])
      .select(
        sql<string>`to_char(epoch AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"')`.as('epoch_text'),
      )
      .where('norad_id', '=', 25544)
      .execute();
    for (const s of sets) {
      await db
        .insertInto('derived_elements')
        .values({
          element_set_id: s.id,
          model_version: 'derived-v1',
          norad_id: 25544,
          source: s.source,
          epoch: s.epoch_text,
          semi_major_axis_km: 6795,
          perigee_alt_km: 410,
          apogee_alt_km: 420,
          period_min: 92.9,
          eccentricity: 0.0007,
          inclination_deg: 51.64,
          raan_deg: 10,
          arg_perigee_deg: 20,
        })
        .execute();
    }
    const event = (after: string, usesSpacetrack: boolean) => ({
      norad_id: 25544,
      kind: 'raise' as const,
      before_epoch: '2026-11-10T04:11:25.732896Z',
      after_epoch: after,
      step: 1.2,
      robust_z: 40,
      confidence: 'high' as const,
      detector_version: 'manoeuvre-v1',
      model_version: 'derived-v1',
      uses_spacetrack: usesSpacetrack,
    });
    await db
      .insertInto('orbit_events')
      .values([event('2026-11-12T04:11:25.732896Z', false), event('2026-11-13T00:00:00.000001Z', true)])
      .execute();
  }

  it('serves derived elements one per epoch, with the model version', async () => {
    await seedAnalytics();
    const body = DerivedHistory.parse(
      (await (await localApp()).inject('/v1/satellites/25544/derived')).json(),
    );
    expect(body.modelVersion).toBe('derived-v1');
    expect(body.items.map((i) => i.epoch)).toEqual([
      '2026-11-10T04:11:25.732896Z',
      '2026-11-12T04:11:25.732896Z',
      '2026-11-13T00:00:00.000001Z',
    ]);
    const publicBody = DerivedHistory.parse(
      (await (await publicApp()).inject('/v1/satellites/25544/derived')).json(),
    );
    expect(publicBody.items.every((i) => i.source === 'celestrak')).toBe(true);
  });

  it('serves events with units, and hides Space-Track-only events from public instances', async () => {
    await seedAnalytics();
    const local = OrbitEvents.parse((await (await localApp()).inject('/v1/satellites/25544/events')).json());
    expect(local.items).toHaveLength(2);
    expect(local.items[0]).toMatchObject({ kind: 'raise', stepUnit: 'km', confidence: 'high' });
    const shown = OrbitEvents.parse((await (await publicApp()).inject('/v1/satellites/25544/events')).json());
    expect(shown.items.map((i) => i.afterEpoch)).toEqual(['2026-11-12T04:11:25.732896Z']);
  });

  it('an object with no history yet gets empty lists, not errors', async () => {
    const app = await publicApp();
    expect(DerivedHistory.parse((await app.inject('/v1/satellites/43013/derived')).json()).items).toEqual([]);
    expect(OrbitEvents.parse((await app.inject('/v1/satellites/43013/events')).json()).items).toEqual([]);
  });
});

describe('decay estimates (HIST-04)', () => {
  const row = (norad_id: number, uses_spacetrack: boolean) => ({
    norad_id,
    model_version: 'decay-v1',
    status: 'estimated' as const,
    reason: null,
    element_epoch: '2026-11-12T04:11:25.732896Z',
    mean_alt_km: 241.1,
    decay_rate_km_day: 3.0,
    fit_window_days: 3,
    fit_samples: 9,
    earliest: '2026-11-23T00:00:00Z',
    latest: '2026-11-29T00:00:00Z',
    since_manoeuvre: null,
    uses_spacetrack,
  });

  it('serves the range with the element epoch and sources (API-03)', async () => {
    await db.insertInto('decay_estimates').values(row(25544, false)).execute();
    const body = DecayResponse.parse((await (await publicApp()).inject('/v1/satellites/25544/decay')).json());
    expect(body.modelVersion).toBe('decay-v1');
    expect(body.estimate).toMatchObject({
      status: 'estimated',
      elementEpoch: '2026-11-12T04:11:25.732896Z',
      sources: ['celestrak'],
      earliest: '2026-11-23T00:00:00.000000Z',
      latest: '2026-11-29T00:00:00.000000Z',
    });
  });

  it('hides an estimate fitted on Space-Track data from public instances', async () => {
    await db.insertInto('decay_estimates').values(row(25544, true)).execute();
    const shown = DecayResponse.parse(
      (await (await publicApp()).inject('/v1/satellites/25544/decay')).json(),
    );
    expect(shown.estimate).toBeNull();
    const local = DecayResponse.parse((await (await localApp()).inject('/v1/satellites/25544/decay')).json());
    expect(local.estimate).toMatchObject({ status: 'estimated', sources: ['celestrak', 'spacetrack'] });
  });

  it('reports out-of-scope with its reason, and null for an object with no estimate', async () => {
    await db
      .insertInto('decay_estimates')
      .values({
        ...row(43013, false),
        status: 'out-of-scope',
        reason: 'above-model',
        earliest: null,
        latest: null,
      })
      .execute();
    const app = await publicApp();
    const out = DecayResponse.parse((await app.inject('/v1/satellites/43013/decay')).json());
    expect(out.estimate).toEqual({ status: 'out-of-scope', reason: 'above-model' });
    expect(DecayResponse.parse((await app.inject('/v1/satellites/100123/decay')).json()).estimate).toBeNull();
  });
});

describe('GET /v1/satellites/:noradId/czml (API-04)', () => {
  it('returns a CZML document as a download, and a 404 for an unknown object', async () => {
    const app = await publicApp();
    const res = await app.inject('/v1/satellites/25544/czml?hours=1');
    expect(res.statusCode).toBe(200);
    expect(res.headers['content-disposition']).toBe('attachment; filename="kaksha-25544.czml"');
    const doc = res.json() as Record<string, unknown>[];
    expect(doc[0]).toMatchObject({ id: 'document', version: '1.0' });
    expect(doc[1]).toMatchObject({ id: 'satellite/25544', name: 'ISS (ZARYA)' });
    expect((await app.inject('/v1/satellites/99999/czml')).statusCode).toBe(404);
    expect((await app.inject('/v1/satellites/25544/czml?hours=100')).statusCode).toBe(400);
  });
});

describe('conjunctions (CONJ-01 to CONJ-06)', () => {
  const row = (secondary_id: number, uses_spacetrack: boolean, tca: string) => ({
    primary_id: 25544,
    secondary_id,
    tca,
    miss_km: 2.5,
    rel_speed_km_s: 11.2,
    r_km: 0.1,
    t_km: -2.4,
    n_km: 0.6,
    primary_epoch: '2026-11-12T04:11:25.732896Z',
    primary_source: 'celestrak',
    secondary_epoch: '2026-11-12T01:00:00Z',
    secondary_source: uses_spacetrack ? 'spacetrack' : 'celestrak',
    screened_from: '2026-11-15T00:00:00Z',
    screened_to: '2026-11-18T00:00:00Z',
    threshold_km: 10,
    model_version: 'screen-v1',
    uses_spacetrack,
  });

  async function seedConjunctions() {
    await db
      .insertInto('conjunctions')
      .values([row(43013, false, '2026-11-16T10:00:00Z'), row(99999, true, '2026-11-16T12:00:00Z')])
      .execute();
    await db
      .insertInto('cdms')
      .values({
        cdm_id: '1001',
        created: '2026-11-15T08:00:00Z',
        tca: '2026-11-16T10:00:20Z',
        min_rng_m: 2300,
        pc: 1.2e-5,
        emergency_reportable: false,
        sat_1_id: 43013,
        sat_1_name: 'NOAA 20',
        sat_1_object_type: 'PAYLOAD',
        sat_2_id: 25544,
        sat_2_name: 'ISS (ZARYA)',
        sat_2_object_type: 'PAYLOAD',
        raw: '{}',
        ingestion_run_id: runId,
      })
      .execute();
  }

  it('serves miss distance, RTN and both element epochs and sources (API-03)', async () => {
    await seedConjunctions();
    const body = Conjunctions.parse(
      (await (await publicApp()).inject('/v1/satellites/25544/conjunctions')).json(),
    );
    expect(body).toMatchObject({ primaryId: 25544, modelVersion: 'screen-v1', thresholdKm: 10 });
    expect(body.items).toHaveLength(1);
    expect(body.items[0]).toMatchObject({
      secondaryId: 43013,
      secondaryName: 'NOAA 20',
      missKm: 2.5,
      rtnKm: { rKm: 0.1, tKm: -2.4, nKm: 0.6 },
      primarySource: 'celestrak',
      secondaryEpoch: '2026-11-12T01:00:00.000000Z',
    });
  });

  it('never shows CDMs or Space-Track-based rows on a public instance, and matches CDMs locally', async () => {
    await seedConjunctions();
    const shown = Conjunctions.parse(
      (await (await publicApp()).inject('/v1/satellites/25544/conjunctions')).json(),
    );
    expect(shown.items.every((i) => i.cdm === null)).toBe(true);
    const local = Conjunctions.parse(
      (await (await localApp()).inject('/v1/satellites/25544/conjunctions')).json(),
    );
    expect(local.items).toHaveLength(2);
    expect(local.items[0]?.cdm).toMatchObject({ cdmId: '1001', minRangeKm: 2.3, pc: 1.2e-5 });
    expect(local.items[1]?.cdm).toBeNull();
  });
});

describe('GET /v1/spacecraft (BEY-02)', () => {
  it('returns the samples inside the window with source, citation and fetch time', async () => {
    const day = 86_400_000;
    const t0 = Date.now() - 2 * day;
    await db
      .insertInto('spacecraft_ephemerides')
      .values({
        spacecraft_id: -31,
        name: 'Voyager 1',
        chunk_start: new Date(t0).toISOString(),
        chunk_end: new Date(t0 + 4 * day).toISOString(),
        epochs_ms: [0, 1, 2, 3, 4].map((i) => t0 + i * day),
        pos_km: [0, 1, 2, 3, 4].flatMap((i) => [2.5e10 + i, -1e10, 1e10]),
        vel_km_s: [0, 1, 2, 3, 4].flatMap(() => [16.9, 0, 0]),
        fetched_at: new Date().toISOString(),
        target_name: 'Voyager 1 (spacecraft) (-31)',
        api_version: '1.3',
        ingestion_run_id: runId,
      })
      .execute();
    const app = await publicApp();
    const body = SpacecraftList.parse((await app.inject('/v1/spacecraft')).json());
    expect(body.source).toBe('JPL Horizons');
    expect(body.items[0]).toMatchObject({ id: -31, name: 'Voyager 1' });
    expect(body.items[0]?.samples).toHaveLength(5);
    const from = new Date(t0 + day / 2).toISOString();
    const to = new Date(t0 + 2.5 * day).toISOString();
    const narrow = SpacecraftList.parse((await app.inject(`/v1/spacecraft?from=${from}&to=${to}`)).json());
    expect(narrow.items[0]?.samples.map((s) => s.posKm[0])).toEqual([2.5e10 + 1, 2.5e10 + 2]);
    const tooLong = await app.inject('/v1/spacecraft?from=2026-01-01T00:00:00Z&to=2030-01-01T00:00:00Z');
    expect(tooLong.statusCode).toBe(400);
  });
});

describe('GET /v1/space-weather (ING-07)', () => {
  it('returns recent Kp and F10.7 ascending, with the source, and bounds days', async () => {
    const now = Date.now();
    const iso = (hoursAgo: number) => new Date(now - hoursAgo * 3_600_000).toISOString();
    await db
      .insertInto('space_weather')
      .values([
        { index_name: 'kp', time_tag: iso(6), value: 2.33, ingestion_run_id: runId },
        { index_name: 'kp', time_tag: iso(3), value: 1, ingestion_run_id: runId },
        { index_name: 'f107', time_tag: iso(12), value: 124, ingestion_run_id: runId },
        { index_name: 'kp', time_tag: iso(24 * 10), value: 5, ingestion_run_id: runId },
      ])
      .execute();
    const app = await publicApp();
    const body = SpaceWeather.parse((await app.inject('/v1/space-weather')).json());
    expect(body.source).toBe('NOAA SWPC');
    expect(body.kp.map((k) => k.kp)).toEqual([2.33, 1]);
    expect(body.f107.map((f) => f.fluxSfu)).toEqual([124]);
    expect((await app.inject('/v1/space-weather?days=61')).statusCode).toBe(400);
  });
});

describe('OpenAPI', () => {
  it('the committed packages/shared/openapi.json matches the routes (run pnpm api:generate)', async () => {
    const committed = JSON.parse(
      await readFile(join(REPO_ROOT, 'packages', 'shared', 'openapi.json'), 'utf8'),
    );
    expect(await buildOpenApi()).toEqual(committed);
  });
});
