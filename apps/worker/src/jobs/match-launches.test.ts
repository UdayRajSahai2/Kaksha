/**
 * Launch-to-object matching (spec MAP-04). The rules on synthetic cases, each shaped like a
 * case seen in the validation (docs/validation/launch-matching.md), then the stored job
 * against a real Postgres schema.
 */
import { sql } from 'kysely';
import { pino } from 'pino';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Db } from '../db/connection.ts';
import { freshTestSchema } from '../db/test-database.ts';
import {
  type LaunchGroup,
  MATCHER_VERSION,
  type MatchInput,
  matchLaunches,
  matchStoredLaunches,
  utcDate,
} from './match-launches.ts';

const at = (iso: string) => Date.parse(iso);
const launch = (id: string, iso: string, siteCode: string | null, failed = false): MatchInput => ({
  id,
  netMs: at(iso),
  siteCode,
  failed,
});
const group = (designator: string, launchDate: string, site: string | null): LaunchGroup => ({
  designator,
  launchDate,
  site,
});
const outcome = (r: ReturnType<typeof matchLaunches>[number]) => [
  r.launchId,
  r.outcome,
  r.designator,
  r.confidence,
  r.method,
];

describe('matchLaunches', () => {
  it('pairs one launch with one group on the same site and UTC day: high', () => {
    // Ceres-2, 2026-11-06T23:37Z: 7 November in Beijing, 6 November in SATCAT.
    const results = matchLaunches(
      [launch('ceres', '2026-11-06T23:37:00Z', 'JSC')],
      [group('2026-250', '2026-11-06', 'JSC'), group('2026-248', '2026-11-03', 'JSC')],
    );
    expect(results.map(outcome)).toEqual([['ceres', 'matched', '2026-250', 'high', 'site-date']]);
    expect(results[0]?.candidates).toBe(1);
  });

  it('pairs two launches from one site on one day in launch order: medium', () => {
    const results = matchLaunches(
      [launch('atlas', '2026-05-29T23:53:00Z', 'AFETR'), launch('falcon', '2026-05-29T12:57:00Z', 'AFETR')],
      [group('2026-118', '2026-05-29', 'AFETR'), group('2026-117', '2026-05-29', 'AFETR')],
    );
    expect(results.map(outcome)).toEqual([
      ['atlas', 'matched', '2026-118', 'medium', 'site-date-order'],
      ['falcon', 'matched', '2026-117', 'medium', 'site-date-order'],
    ]);
  });

  it('leaves out a failed launch before pairing, and reports it not found', () => {
    const results = matchLaunches(
      [launch('lost', '2026-08-10T02:00:00Z', 'WSC', true), launch('flew', '2026-08-10T12:00:00Z', 'WSC')],
      [group('2026-182', '2026-08-10', 'WSC')],
    );
    expect(results.map(outcome)).toEqual([
      ['lost', 'not_found', null, null, null],
      ['flew', 'matched', '2026-182', 'high', 'site-date'],
    ]);
  });

  it('is ambiguous, not wrong, when counts differ (SATCAT dates Crew-13 a day late)', () => {
    const results = matchLaunches(
      [
        launch('crew-13', '2026-10-01T15:10:06Z', 'AFETR'),
        launch('nrol-97', '2026-10-02T03:54:00Z', 'AFETR'),
      ],
      [group('2026-226', '2026-10-02', 'AFETR'), group('2026-228', '2026-10-02', 'AFETR')],
    );
    expect(results.map((r) => [r.launchId, r.outcome, r.candidates])).toEqual([
      ['crew-13', 'ambiguous', 2],
      ['nrol-97', 'ambiguous', 2],
    ]);
  });

  it('takes the one unclaimed group a day either side: low', () => {
    // USSF-481, 2026-10-16T00:01Z: SATCAT dates it 15 October.
    const results = matchLaunches(
      [launch('ussf', '2026-10-16T00:01:05Z', 'AFWTR')],
      [group('2026-235', '2026-10-15', 'AFWTR'), group('2026-234', '2026-10-14', 'JSC')],
    );
    expect(results.map(outcome)).toEqual([['ussf', 'matched', '2026-235', 'low', 'site-adjacent-day']]);
  });

  it('never gives an adjacent-day group already claimed, or wanted by two launches', () => {
    const claimed = matchLaunches(
      [launch('a', '2026-03-02T10:00:00Z', 'AFETR'), launch('b', '2026-03-01T10:00:00Z', 'AFETR')],
      [group('2026-050', '2026-03-02', 'AFETR')],
    );
    expect(claimed.map((r) => [r.launchId, r.outcome])).toEqual([
      ['a', 'matched'],
      ['b', 'not_found'],
    ]);
    const contested = matchLaunches(
      [launch('a', '2026-03-01T10:00:00Z', 'AFETR'), launch('b', '2026-03-03T10:00:00Z', 'AFETR')],
      [group('2026-050', '2026-03-02', 'AFETR')],
    );
    expect(contested.map((r) => [r.launchId, r.outcome])).toEqual([
      ['a', 'ambiguous'],
      ['b', 'ambiguous'],
    ]);
  });

  it('matches a launch with no site code only to the one unclaimed group of its day: low', () => {
    // Pegasus XL, air launched: LL2 location "Air launch" has no SATCAT site.
    const results = matchLaunches(
      [launch('pegasus', '2026-07-03T08:36:00Z', null), launch('cz', '2026-07-03T12:00:00Z', 'XICLF')],
      [group('2026-152', '2026-07-03', 'AFETR'), group('2026-153', '2026-07-03', 'XICLF')],
    );
    expect(results.map(outcome)).toEqual([
      ['pegasus', 'matched', '2026-152', 'low', 'date-only'],
      ['cz', 'matched', '2026-153', 'high', 'site-date'],
    ]);
    const two = matchLaunches(
      [launch('pegasus', '2026-07-03T08:36:00Z', null)],
      [group('2026-152', '2026-07-03', 'AFETR'), group('2026-153', '2026-07-03', 'XICLF')],
    );
    expect(two.map((r) => [r.outcome, r.candidates])).toEqual([['ambiguous', 2]]);
  });

  it('reports a launch not yet catalogued as not found, with no candidates', () => {
    expect(matchLaunches([launch('new', '2026-11-21T04:20:35Z', 'AFETR')], []).map(outcome)).toEqual([
      ['new', 'not_found', null, null, null],
    ]);
  });

  it('uses the UTC date, whatever the hour', () => {
    expect(utcDate(at('2026-12-31T23:59:59.999Z'))).toBe('2026-12-31');
    expect(utcDate(at('2027-01-01T00:00:00Z'))).toBe('2027-01-01');
  });
});

describe('matchStoredLaunches', () => {
  let db: Db;
  const log = pino({ level: 'silent' });

  beforeAll(async () => {
    db = await freshTestSchema('launch_match_test');
  });
  afterAll(async () => {
    await db.destroy();
  });

  it('matches flown launches only, replaces earlier rows and records the version and SATCAT run', async () => {
    expect(await matchStoredLaunches(db, log)).toMatchObject({ status: 'skipped' });

    const { id: runId } = await db
      .insertInto('ingestion_runs')
      .values({ source: 'celestrak', request: 'SATCAT', status: 'ok' })
      .returning('id')
      .executeTakeFirstOrThrow();
    const object = (noradId: number, objectId: string, launchDate: string, site: string) => ({
      norad_id: noradId,
      object_name: `OBJECT ${objectId}`,
      object_id: objectId,
      object_type: 'PAY' as const,
      owner: 'US',
      launch_date: launchDate,
      launch_site: site,
      ingestion_run_id: runId,
    });
    await db
      .insertInto('satcat')
      .values([
        object(90001, '2026-247A', '2026-11-02', 'RLLB'),
        object(90002, '2026-247B', '2026-11-02', 'RLLB'),
        object(90003, '2026-249A', '2026-11-05', 'XICLF'),
      ])
      .execute();
    await db
      .insertInto('launch_sites')
      .values([
        {
          ll2_location_id: 10,
          name: 'Rocket Lab LC-1',
          lat_deg: -39.26,
          lon_deg: 177.86,
          active: true,
          satcat_code: 'RLLB',
          source: 'seed',
        },
      ])
      .execute();
    const row = (id: string, net: string, statusId: number, locationId: number) => ({
      id,
      name: id,
      status_id: statusId,
      status_abbrev: statusId === 3 ? 'Success' : 'Go',
      status_name: '',
      net,
      ll2_location_id: locationId,
      ll2_last_updated: net,
      first_seen_run_id: runId,
      last_seen_run_id: runId,
    });
    const FLOWN = '00000000-0000-4000-8000-000000000001';
    const XICHANG = '00000000-0000-4000-8000-000000000002';
    const UPCOMING = '00000000-0000-4000-8000-000000000003';
    await db
      .insertInto('launches')
      .values([
        row(FLOWN, '2026-11-02T16:41:00Z', 3, 10),
        // Location 16 is not in launch_sites here: the seed crosswalk gives XICLF.
        row(XICHANG, '2026-11-05T15:58:00Z', 3, 16),
        row(UPCOMING, '2030-01-01T00:00:00Z', 1, 10),
      ])
      .execute();

    expect(await matchStoredLaunches(db, log)).toEqual({
      status: 'ok',
      launches: 2,
      matched: 2,
      ambiguous: 0,
    });
    await matchStoredLaunches(db, log);
    const stored = await db
      .selectFrom('launch_matches')
      .select(['launch_id', 'launch_designator', 'confidence', 'matcher_version', 'satcat_run_id'])
      .orderBy('launch_id')
      .execute();
    expect(stored).toEqual([
      {
        launch_id: FLOWN,
        launch_designator: '2026-247',
        confidence: 'high',
        matcher_version: MATCHER_VERSION,
        satcat_run_id: runId,
      },
      {
        launch_id: XICHANG,
        launch_designator: '2026-249',
        confidence: 'high',
        matcher_version: MATCHER_VERSION,
        satcat_run_id: runId,
      },
    ]);
    await sql`TRUNCATE ingestion_runs CASCADE`.execute(db);
  });
});
