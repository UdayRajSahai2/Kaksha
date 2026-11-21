/**
 * Launch-to-object matching (spec MAP-04): which SATCAT objects came from which LL2 launch.
 *
 * A COSPAR designator YYYY-NNNP names piece P of launch NNN of year YYYY, so every object of
 * one launch shares its first 8 characters, the launch group. LL2 and SATCAT share no key, so
 * a launch is paired with a group by the two things both record: the launch site (LL2
 * location to SATCAT site code through Kaksha's crosswalk, packages/shared/src/launches.ts)
 * and the UTC launch date (SATCAT's LAUNCH_DATE is the UTC date: Ceres-2, 2026-11-06T23:37Z,
 * is listed on 6 November, already 7 November in Beijing).
 *
 * The rules, in order, and the confidence each states:
 * 1. Same site, same UTC date, one launch and one group: high ('site-date').
 *    n launches and n groups on one site and day: medium, paired in launch order, since
 *    designator numbers are given in launch order ('site-date-order'). A failed launch is
 *    left out first, since it usually puts nothing in orbit. Unequal counts: ambiguous.
 * 2. Same site, a day either side, exactly one group nobody else claimed: low
 *    ('site-adjacent-day').
 * 3. No crosswalk for the site: exactly one unclaimed group on that UTC date anywhere: low
 *    ('date-only').
 * Otherwise not found: usually not catalogued yet, or a launch that left nothing in orbit.
 *
 * Confidence is a rule, not a probability. Its precision was measured against LL2's own
 * designators on past launches (docs/validation/launch-matching.md); LL2's designator is
 * never an input, so that check is independent.
 */
import { FLOWN_STATUS_IDS, LAUNCH_STATUS, PAD_SITE_OVERRIDES, satcatSiteCode } from '@kaksha/shared';
import { sql } from 'kysely';
import type { Db } from '../db/connection.ts';
import type { Logger } from '../env.ts';

/** Bump when a rule changes, so stored matches can be told apart and regenerated. */
export const MATCHER_VERSION = 'launch-match-1';

const DAY_MS = 86_400_000;

export type MatchInput = {
  readonly id: string;
  readonly netMs: number;
  /** SATCAT site code from the crosswalk; null when the LL2 location has none. */
  readonly siteCode: string | null;
  readonly failed: boolean;
};

export type LaunchGroup = {
  /** YYYY-NNN */
  readonly designator: string;
  /** UTC date, YYYY-MM-DD */
  readonly launchDate: string;
  readonly site: string | null;
};

export type Confidence = 'high' | 'medium' | 'low';
export type Method = 'site-date' | 'site-date-order' | 'site-adjacent-day' | 'date-only';

export type MatchResult =
  | {
      readonly launchId: string;
      readonly outcome: 'matched';
      readonly designator: string;
      readonly confidence: Confidence;
      readonly method: Method;
      readonly candidates: number;
    }
  | {
      readonly launchId: string;
      readonly outcome: 'ambiguous' | 'not_found';
      readonly designator: null;
      readonly confidence: null;
      readonly method: null;
      readonly candidates: number;
    };

export function utcDate(ms: number): string {
  return new Date(ms).toISOString().slice(0, 10);
}

const key = (site: string, date: string) => `${site}|${date}`;

function push<K, V>(map: Map<K, V[]>, k: K, v: V) {
  const list = map.get(k);
  if (list === undefined) map.set(k, [v]);
  else list.push(v);
}

function unmatched(launchId: string, outcome: 'ambiguous' | 'not_found', candidates: number): MatchResult {
  return { launchId, outcome, designator: null, confidence: null, method: null, candidates };
}

/** One result per launch, in input order. Pure; a group is given to at most one launch. */
export function matchLaunches(
  launches: readonly MatchInput[],
  groups: readonly LaunchGroup[],
): MatchResult[] {
  const bySiteDate = new Map<string, LaunchGroup[]>();
  const byDate = new Map<string, LaunchGroup[]>();
  for (const g of groups) {
    if (g.site !== null) push(bySiteDate, key(g.site, g.launchDate), g);
    push(byDate, g.launchDate, g);
  }
  for (const list of bySiteDate.values()) list.sort((a, b) => a.designator.localeCompare(b.designator));

  const results = new Map<string, MatchResult>();
  const claimed = new Set<string>();
  const claim = (l: MatchInput, g: LaunchGroup, confidence: Confidence, method: Method, n: number) => {
    claimed.add(g.designator);
    results.set(l.id, {
      launchId: l.id,
      outcome: 'matched',
      designator: g.designator,
      confidence,
      method,
      candidates: n,
    });
  };

  // Rule 1: buckets of one site and one UTC day.
  const buckets = new Map<string, MatchInput[]>();
  for (const l of launches) {
    if (l.siteCode !== null) push(buckets, key(l.siteCode, utcDate(l.netMs)), l);
  }
  const deferred: MatchInput[] = [];
  for (const [k, inBucket] of buckets) {
    const found = bySiteDate.get(k) ?? [];
    if (found.length === 0) {
      deferred.push(...inBucket);
      continue;
    }
    const ordered = [...inBucket].sort((a, b) => a.netMs - b.netMs);
    const flew = ordered.filter((l) => !l.failed);
    const paired = flew.length === found.length ? flew : ordered.length === found.length ? ordered : null;
    if (paired === null) {
      for (const l of ordered) results.set(l.id, unmatched(l.id, 'ambiguous', found.length));
      continue;
    }
    paired.forEach((l, i) => {
      const g = found[i];
      if (g !== undefined)
        claim(
          l,
          g,
          found.length === 1 ? 'high' : 'medium',
          found.length === 1 ? 'site-date' : 'site-date-order',
          found.length,
        );
    });
    for (const l of ordered)
      if (!results.has(l.id)) results.set(l.id, unmatched(l.id, 'not_found', found.length));
  }

  // Rules 2 and 3: a single unclaimed candidate, which no other launch also wants.
  const candidatesOf = new Map<string, LaunchGroup[]>();
  const late = [...deferred, ...launches.filter((l) => l.siteCode === null)];
  for (const l of late) {
    const pool =
      l.siteCode === null
        ? (byDate.get(utcDate(l.netMs)) ?? [])
        : [utcDate(l.netMs - DAY_MS), utcDate(l.netMs + DAY_MS)].flatMap(
            (d) => bySiteDate.get(key(l.siteCode ?? '', d)) ?? [],
          );
    candidatesOf.set(
      l.id,
      pool.filter((g) => !claimed.has(g.designator)),
    );
  }
  const wanted = new Map<string, number>();
  for (const list of candidatesOf.values()) {
    if (list.length === 1 && list[0] !== undefined)
      wanted.set(list[0].designator, (wanted.get(list[0].designator) ?? 0) + 1);
  }
  for (const l of late) {
    const list = candidatesOf.get(l.id) ?? [];
    const only = list.length === 1 ? list[0] : undefined;
    if (only !== undefined && wanted.get(only.designator) === 1) {
      claim(l, only, 'low', l.siteCode === null ? 'date-only' : 'site-adjacent-day', 1);
    } else {
      results.set(l.id, unmatched(l.id, list.length > 0 ? 'ambiguous' : 'not_found', list.length));
    }
  }

  return launches.map((l) => results.get(l.id) ?? unmatched(l.id, 'not_found', 0));
}

export type MatchSummary = {
  readonly status: 'ok' | 'skipped';
  readonly launches: number;
  readonly matched: number;
  readonly ambiguous: number;
};

/** SATCAT launch groups with a UTC launch date in [fromDate, toDate]. */
export async function loadLaunchGroups(db: Db, fromDate: string, toDate: string): Promise<LaunchGroup[]> {
  const rows = await db
    .selectFrom('satcat')
    .select([
      sql<string>`substring(object_id, 1, 8)`.as('designator'),
      sql<string>`to_char(min(launch_date), 'YYYY-MM-DD')`.as('launch_date'),
      (eb) => eb.fn.min('launch_site').as('site'),
    ])
    .where('launch_date', '>=', sql<Date>`${fromDate}::date`)
    .where('launch_date', '<=', sql<Date>`${toDate}::date`)
    .where('object_id', '~', '^\\d{4}-\\d{3}[A-Z]+$')
    .groupBy(sql`substring(object_id, 1, 8)`)
    .execute();
  return rows.map((r) => ({ designator: r.designator, launchDate: r.launch_date, site: r.site }));
}

/** The SATCAT code for an LL2 pad and location: a pad override, the stored site's, else the seed's. */
export async function siteCodes(
  db: Db,
): Promise<(locationId: number | null, padId: number | null) => string | null> {
  const rows = await db.selectFrom('launch_sites').select(['ll2_location_id', 'satcat_code']).execute();
  const stored = new Map(rows.map((r) => [r.ll2_location_id, r.satcat_code]));
  return (locationId, padId) => {
    if (locationId === null) return null;
    const pad = padId === null ? undefined : PAD_SITE_OVERRIDES[padId];
    return pad ?? stored.get(locationId) ?? satcatSiteCode(locationId) ?? null;
  };
}

/** Matches every stored flown launch against the current SATCAT and replaces launch_matches. */
export async function matchStoredLaunches(db: Db, log: Logger): Promise<MatchSummary> {
  const satcat = await db.selectFrom('satcat').select('ingestion_run_id').limit(1).executeTakeFirst();
  if (satcat === undefined) {
    log.warn('Launch matching skipped: no SATCAT downloaded yet');
    return { status: 'skipped', launches: 0, matched: 0, ambiguous: 0 };
  }
  const rows = await db
    .selectFrom('launches')
    .select(['id', 'net', 'll2_location_id', 'll2_pad_id', 'status_id'])
    .where('status_id', 'in', [...FLOWN_STATUS_IDS])
    .where('net', '<=', sql<Date>`now()`)
    .execute();
  if (rows.length === 0) return { status: 'ok', launches: 0, matched: 0, ambiguous: 0 };

  const code = await siteCodes(db);
  const inputs: MatchInput[] = rows.map((r) => ({
    id: r.id,
    netMs: r.net.getTime(),
    siteCode: code(r.ll2_location_id, r.ll2_pad_id),
    failed: r.status_id === LAUNCH_STATUS.failure,
  }));
  const netMs = inputs.map((l) => l.netMs);
  const groups = await loadLaunchGroups(
    db,
    utcDate(Math.min(...netMs) - 2 * DAY_MS),
    utcDate(Math.max(...netMs) + 2 * DAY_MS),
  );
  const results = matchLaunches(inputs, groups);

  await db.transaction().execute(async (tx) => {
    await tx.deleteFrom('launch_matches').execute();
    await tx
      .insertInto('launch_matches')
      .values(
        results.map((r) => ({
          launch_id: r.launchId,
          outcome: r.outcome,
          launch_designator: r.designator,
          confidence: r.confidence,
          method: r.method,
          candidates: r.candidates,
          matcher_version: MATCHER_VERSION,
          satcat_run_id: satcat.ingestion_run_id,
        })),
      )
      .execute();
  });
  const matched = results.filter((r) => r.outcome === 'matched').length;
  const ambiguous = results.filter((r) => r.outcome === 'ambiguous').length;
  log.info(
    { launches: results.length, matched, ambiguous, version: MATCHER_VERSION },
    'Launches matched to SATCAT',
  );
  return { status: 'ok', launches: results.length, matched, ambiguous };
}
