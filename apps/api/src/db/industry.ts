/**
 * Read queries for the Industry detail panels (spec MAP-04, MAP-05): flown launches with
 * their SATCAT matches, and one satellite, launch, site, vehicle or owner. Each result
 * carries its source and the download time it ends with on screen.
 */
import {
  FLOWN_STATUS_IDS,
  LAUNCH_STATUS,
  type LaunchesTable,
  type LaunchMatch,
  type LaunchMatchesTable,
  type LaunchRef,
  LL2_RUNS,
  type SatcatObjectRef,
} from '@kaksha/shared';
import { type Selectable, sql } from 'kysely';
import { type Db, iso, latestLl2Run, satcatFetchedAt, toLaunch } from './queries.ts';

const LL2_SOURCE = 'The Space Devs Launch Library 2' as const;
const SATCAT_SOURCE = 'CelesTrak SATCAT' as const;
const LIST_LIMIT = 10;
const flown = [...FLOWN_STATUS_IDS];
const day = (column: string) => sql<string | null>`to_char(${sql.ref(column)}, 'YYYY-MM-DD')`;
/** The launch group of a SATCAT object: the first 8 characters of its designator. */
const group = sql<string>`substring(object_id, 1, 8)`;

type MatchRow = Pick<
  Selectable<LaunchMatchesTable>,
  'outcome' | 'launch_designator' | 'confidence' | 'method' | 'candidates' | 'matcher_version' | 'matched_at'
>;

function toMatch(m: MatchRow): LaunchMatch {
  return {
    outcome: m.outcome,
    designator: m.launch_designator,
    confidence: m.confidence,
    method: m.method,
    candidates: m.candidates,
    matcherVersion: m.matcher_version,
    matchedAt: m.matched_at.toISOString(),
  };
}

type RefRow = Pick<
  Selectable<LaunchesTable>,
  | 'id'
  | 'name'
  | 'net'
  | 'net_precision_id'
  | 'net_precision_abbrev'
  | 'net_precision_name'
  | 'status_id'
  | 'status_abbrev'
  | 'status_name'
> & { designator: string | null };

function toRef(r: RefRow): LaunchRef {
  return {
    id: r.id,
    name: r.name,
    net: r.net.toISOString(),
    netPrecision:
      r.net_precision_id === null || r.net_precision_abbrev === null || r.net_precision_name === null
        ? null
        : { id: r.net_precision_id, abbrev: r.net_precision_abbrev, name: r.net_precision_name },
    status: { id: r.status_id, abbrev: r.status_abbrev, name: r.status_name },
    designator: r.designator,
  };
}

/** Launches as LaunchRefs, with Kaksha's matched designator. */
function refs(db: Db) {
  return db
    .selectFrom('launches as l')
    .leftJoin('launch_matches as m', 'm.launch_id', 'l.id')
    .select([
      'l.id',
      'l.name',
      'l.net',
      'l.net_precision_id',
      'l.net_precision_abbrev',
      'l.net_precision_name',
      'l.status_id',
      'l.status_abbrev',
      'l.status_name',
      'm.launch_designator as designator',
    ]);
}

/** The latest upcoming-list run: its launches are the current list. */
async function upcomingRunId(db: Db): Promise<string | null> {
  return (await latestLl2Run(db, LL2_RUNS.launches))?.id ?? null;
}

/** An LL2 location with a SATCAT site code, for links from SATCAT to a site panel. */
async function locationsByCode(db: Db): Promise<Map<string, number>> {
  const rows = await db
    .selectFrom('launch_sites')
    .select(['satcat_code', 'll2_location_id'])
    .where('satcat_code', 'is not', null)
    .orderBy('ll2_location_id')
    .execute();
  const byCode = new Map<string, number>();
  for (const r of rows)
    if (r.satcat_code !== null && !byCode.has(r.satcat_code)) byCode.set(r.satcat_code, r.ll2_location_id);
  return byCode;
}

export async function recentLaunches(db: Db) {
  const [run, satcatAt, rows] = await Promise.all([
    latestLl2Run(db, LL2_RUNS.previous),
    satcatFetchedAt(db),
    db
      .selectFrom('launches as l')
      .leftJoin('launch_matches as m', 'm.launch_id', 'l.id')
      .selectAll('l')
      .select([
        'm.outcome',
        'm.launch_designator',
        'm.confidence',
        'm.method',
        'm.candidates',
        'm.matcher_version',
        'm.matched_at',
        (eb) =>
          eb
            .selectFrom('satcat')
            .select((s) => s.fn.countAll<string>().as('n'))
            .where(group, '=', eb.ref('m.launch_designator'))
            .as('objects'),
      ])
      .where('l.status_id', 'in', flown)
      .where('l.net', '<=', sql<Date>`now()`)
      .orderBy('l.net', 'desc')
      .limit(100)
      .execute(),
  ]);
  return {
    source: LL2_SOURCE,
    fetchedAt: iso(run?.fetched_at ?? null),
    satcatFetchedAt: satcatAt,
    items: rows.map((r) => ({
      ...toLaunch(r),
      ll2Designator: r.ll2_designator,
      match:
        r.outcome === null || r.candidates === null || r.matcher_version === null || r.matched_at === null
          ? null
          : toMatch({
              outcome: r.outcome,
              launch_designator: r.launch_designator,
              confidence: r.confidence,
              method: r.method,
              candidates: r.candidates,
              matcher_version: r.matcher_version,
              matched_at: r.matched_at,
            }),
      objects: Number(r.objects ?? 0),
    })),
  };
}

const OBJECT_REF_COLUMNS = [
  'norad_id',
  'object_name',
  'object_id',
  'object_type',
  'ops_status_code',
  day('decay_date').as('decay'),
] as const;

type ObjectRefRow = {
  norad_id: number;
  object_name: string;
  object_id: string | null;
  object_type: SatcatObjectRef['type'];
  ops_status_code: SatcatObjectRef['status'];
  decay: string | null;
};

const toObjectRef = (r: ObjectRefRow): SatcatObjectRef => ({
  noradId: r.norad_id,
  name: r.object_name,
  objectId: r.object_id,
  type: r.object_type,
  status: r.ops_status_code,
  decayDate: r.decay,
});

export async function launchDetail(db: Db, id: string) {
  const row = await db
    .selectFrom('launches as l')
    .leftJoin('launch_sites as s', 's.ll2_location_id', 'l.ll2_location_id')
    .selectAll('l')
    .select('s.name as site_name')
    .where('l.id', '=', id)
    .executeTakeFirst();
  if (row === undefined) return null;
  const [match, satcatAt] = await Promise.all([
    db.selectFrom('launch_matches').selectAll().where('launch_id', '=', id).executeTakeFirst(),
    satcatFetchedAt(db),
  ]);
  const designator = match?.launch_designator ?? null;
  const objects =
    designator === null
      ? []
      : await db
          .selectFrom('satcat')
          .select(OBJECT_REF_COLUMNS)
          .where(group, '=', designator)
          .orderBy(sql`length(object_id)`)
          .orderBy('object_id')
          .execute();
  return {
    source: LL2_SOURCE,
    fetchedAt: iso(row.fetched_at),
    satcatFetchedAt: satcatAt,
    launch: {
      ...toLaunch(row),
      ll2Designator: row.ll2_designator,
      siteName: row.site_name,
    },
    match: match === undefined ? null : toMatch(match),
    objects: objects.map(toObjectRef),
  };
}

export async function siteDetail(db: Db, locationId: number) {
  const site = await db
    .selectFrom('launch_sites')
    .selectAll()
    .where('ll2_location_id', '=', locationId)
    .executeTakeFirst();
  if (site === undefined) return null;
  const runId = await upcomingRunId(db);
  const [upcoming, recent, satcatAt, catalogue] = await Promise.all([
    runId === null
      ? []
      : refs(db)
          .where('l.ll2_location_id', '=', locationId)
          .where('l.last_seen_run_id', '=', runId)
          .where('l.status_id', 'not in', flown)
          .orderBy('l.net')
          .limit(LIST_LIMIT)
          .execute(),
    refs(db)
      .where('l.ll2_location_id', '=', locationId)
      .where('l.status_id', 'in', flown)
      .where('l.net', '<=', sql<Date>`now()`)
      .orderBy('l.net', 'desc')
      .limit(LIST_LIMIT)
      .execute(),
    satcatFetchedAt(db),
    site.satcat_code === null
      ? undefined
      : db
          .selectFrom('satcat')
          .select([
            sql<string>`count(DISTINCT substring(object_id, 1, 8))`.as('launches'),
            (eb) => eb.fn.countAll<string>().as('objects'),
            sql<string>`count(*) FILTER (WHERE decay_date IS NULL)`.as('on_orbit'),
            sql<string | null>`to_char(min(launch_date), 'YYYY-MM-DD')`.as('first'),
            sql<string | null>`to_char(max(launch_date), 'YYYY-MM-DD')`.as('latest'),
          ])
          .where('launch_site', '=', site.satcat_code)
          .executeTakeFirstOrThrow(),
  ]);
  return {
    source: 'The Space Devs Launch Library 2, and CelesTrak SATCAT for catalogue counts' as const,
    fetchedAt: site.updated_at.toISOString(),
    satcatFetchedAt: satcatAt,
    site: {
      id: site.ll2_location_id,
      name: site.name,
      countryCode: site.country_code,
      latDeg: site.lat_deg,
      lonDeg: site.lon_deg,
      active: site.active,
      satcatCode: site.satcat_code,
      from: site.source,
      timezone: site.timezone_name,
    },
    upcoming: upcoming.map(toRef),
    recent: recent.map(toRef),
    catalogue:
      catalogue === undefined
        ? null
        : {
            launches: Number(catalogue.launches),
            objects: Number(catalogue.objects),
            onOrbit: Number(catalogue.on_orbit),
            firstLaunch: catalogue.first,
            latestLaunch: catalogue.latest,
          },
  };
}

export async function vehicleDetail(db: Db, configId: number) {
  const rows = await db
    .selectFrom('launches')
    .select(['rocket_name', 'provider_name', 'status_id', 'net', 'fetched_at'])
    .where('rocket_config_id', '=', configId)
    .orderBy('net', 'desc')
    .execute();
  const latest = rows[0];
  if (latest === undefined) return null;
  const nowMs = Date.now();
  const flownRows = rows.filter((r) => (flown as number[]).includes(r.status_id) && r.net.getTime() <= nowMs);
  const count = (statusId: number) => flownRows.filter((r) => r.status_id === statusId).length;
  const runId = await upcomingRunId(db);
  const [upcoming, recent] = await Promise.all([
    runId === null
      ? []
      : refs(db)
          .where('l.rocket_config_id', '=', configId)
          .where('l.last_seen_run_id', '=', runId)
          .where('l.status_id', 'not in', flown)
          .orderBy('l.net')
          .limit(LIST_LIMIT)
          .execute(),
    refs(db)
      .where('l.rocket_config_id', '=', configId)
      .where('l.status_id', 'in', flown)
      .where('l.net', '<=', sql<Date>`now()`)
      .orderBy('l.net', 'desc')
      .limit(LIST_LIMIT)
      .execute(),
  ]);
  const fetched = rows.map((r) => r.fetched_at?.getTime() ?? 0);
  const oldest = flownRows.at(-1);
  return {
    source: LL2_SOURCE,
    fetchedAt: Math.max(...fetched) > 0 ? new Date(Math.max(...fetched)).toISOString() : null,
    id: configId,
    name: latest.rocket_name ?? `LL2 vehicle ${configId}`,
    providers: [...new Set(rows.map((r) => r.provider_name).filter((p): p is string => p !== null))],
    heldSince: oldest === undefined ? null : oldest.net.toISOString(),
    flown: {
      total: flownRows.length,
      success: count(LAUNCH_STATUS.success),
      failure: count(LAUNCH_STATUS.failure),
      partialFailure: count(LAUNCH_STATUS.partialFailure),
    },
    upcoming: upcoming.map(toRef),
    recent: recent.map(toRef),
  };
}

export async function satcatObjectDetail(db: Db, noradId: number) {
  const row = await db
    .selectFrom('satcat')
    .selectAll()
    .select([day('launch_date').as('launch_day'), day('decay_date').as('decay_day')])
    .where('norad_id', '=', noradId)
    .executeTakeFirst();
  if (row === undefined) return null;
  const designator = row.object_id?.slice(0, 8) ?? null;
  const [satcatAt, launch, sites] = await Promise.all([
    satcatFetchedAt(db),
    designator === null
      ? undefined
      : refs(db)
          .select('m.confidence')
          .where('m.launch_designator', '=', designator)
          .where('m.outcome', '=', 'matched')
          .executeTakeFirst(),
    locationsByCode(db),
  ]);
  return {
    source: SATCAT_SOURCE,
    fetchedAt: satcatAt,
    noradId: row.norad_id,
    name: row.object_name,
    objectId: row.object_id,
    type: row.object_type,
    status: row.ops_status_code,
    owner: row.owner,
    launchDate: row.launch_day,
    launchSite: row.launch_site,
    launchSiteId: row.launch_site === null ? null : (sites.get(row.launch_site) ?? null),
    decayDate: row.decay_day,
    periodMin: row.period_min,
    inclinationDeg: row.inclination_deg,
    apogeeKm: row.apogee_km,
    perigeeKm: row.perigee_km,
    rcsM2: row.rcs_m2,
    orbitCenter: row.orbit_center,
    launch:
      launch === undefined || launch.confidence === null
        ? null
        : { ...toRef(launch), confidence: launch.confidence },
  };
}

export async function ownerDetail(db: Db, code: string) {
  const [satcatAt, totals, byType, bySite, sites] = await Promise.all([
    satcatFetchedAt(db),
    db
      .selectFrom('satcat')
      .select([
        (eb) => eb.fn.countAll<string>().as('total'),
        sql<string>`count(*) FILTER (WHERE decay_date IS NULL)`.as('on_orbit'),
        sql<string>`count(*) FILTER (WHERE ops_status_code IN ('+', 'P', 'B', 'S', 'X'))`.as('active'),
        sql<string | null>`to_char(min(launch_date), 'YYYY-MM-DD')`.as('first'),
        sql<string | null>`to_char(max(launch_date), 'YYYY-MM-DD')`.as('latest'),
      ])
      .where('owner', '=', code)
      .executeTakeFirstOrThrow(),
    db
      .selectFrom('satcat')
      .select(['object_type as type', (eb) => eb.fn.countAll<string>().as('n')])
      .where('owner', '=', code)
      .where('decay_date', 'is', null)
      .groupBy('object_type')
      .orderBy('n', 'desc')
      .execute(),
    db
      .selectFrom('satcat')
      .select(['launch_site', (eb) => eb.fn.countAll<string>().as('n')])
      .where('owner', '=', code)
      .where('launch_site', 'is not', null)
      .groupBy('launch_site')
      .orderBy('n', 'desc')
      .orderBy('launch_site')
      .execute(),
    locationsByCode(db),
  ]);
  if (Number(totals.total) === 0) return null;
  return {
    source: SATCAT_SOURCE,
    fetchedAt: satcatAt,
    code,
    total: Number(totals.total),
    onOrbit: Number(totals.on_orbit),
    active: Number(totals.active),
    byType: byType.map((r) => ({ type: r.type, count: Number(r.n) })),
    firstLaunch: totals.first,
    latestLaunch: totals.latest,
    sites: bySite.flatMap((r) =>
      r.launch_site === null
        ? []
        : [{ code: r.launch_site, launchSiteId: sites.get(r.launch_site) ?? null, objects: Number(r.n) }],
    ),
  };
}
