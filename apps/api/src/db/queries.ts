/**
 * Read queries for the API. The API only reads ingestion tables (one writer per table:
 * apps/worker). Every query takes the sources it may read, so Space-Track rows cannot leak
 * into a public instance through a forgotten filter.
 */
import type { Database, ElementSet } from '@kaksha/shared';
import { sameElementSet } from '@kaksha/shared/sql';
import { Kysely, PostgresDialect, sql } from 'kysely';
import pg from 'pg';

export type Db = Kysely<Database>;
export type Source = ElementSet['source'];

export function createDb(connectionString: string): Db {
  return new Kysely<Database>({
    dialect: new PostgresDialect({ pool: new pg.Pool({ connectionString, max: 8 }) }),
  });
}

/** Epoch as ISO 8601 UTC text, keeping the microseconds a JavaScript Date would drop. */
const epochText = sql<string>`to_char(epoch AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"')`;

const ELEMENT_COLUMNS = [
  'norad_id',
  'source',
  'object_name',
  'object_id',
  'mean_motion_rev_day',
  'eccentricity',
  'inclination_deg',
  'raan_deg',
  'arg_perigee_deg',
  'mean_anomaly_deg',
  'bstar_per_earth_radii',
  'mean_motion_dot_rev_day2',
  'mean_motion_ddot_rev_day3',
  'element_set_no',
  'rev_at_epoch',
] as const;

type ElementRow = {
  norad_id: number;
  source: string;
  epoch_text: string;
  object_name: string | null;
  object_id: string | null;
  mean_motion_rev_day: number;
  eccentricity: number;
  inclination_deg: number;
  raan_deg: number;
  arg_perigee_deg: number;
  mean_anomaly_deg: number;
  bstar_per_earth_radii: number;
  mean_motion_dot_rev_day2: number;
  mean_motion_ddot_rev_day3: number;
  element_set_no: number | null;
  rev_at_epoch: number | null;
};

function toElementSet(r: ElementRow): ElementSet {
  return {
    noradId: r.norad_id,
    source: r.source as Source,
    epoch: r.epoch_text,
    objectName: r.object_name,
    objectId: r.object_id,
    meanMotionRevDay: r.mean_motion_rev_day,
    eccentricity: r.eccentricity,
    inclinationDeg: r.inclination_deg,
    raanDeg: r.raan_deg,
    argPerigeeDeg: r.arg_perigee_deg,
    meanAnomalyDeg: r.mean_anomaly_deg,
    bstarPerEarthRadii: r.bstar_per_earth_radii,
    meanMotionDotRevDay2: r.mean_motion_dot_rev_day2,
    meanMotionDdotRevDay3: r.mean_motion_ddot_rev_day3,
    elementSetNo: r.element_set_no,
    revAtEpoch: r.rev_at_epoch,
  };
}

/** The newest element set of every object (one row per norad_id). */
function latestPerObject(db: Db, sources: readonly Source[]) {
  return db
    .selectFrom('element_sets')
    .select(ELEMENT_COLUMNS)
    .select(epochText.as('epoch_text'))
    .where('source', 'in', sources)
    .distinctOn('norad_id')
    .orderBy('norad_id')
    .orderBy('epoch', 'desc')
    .orderBy('source');
}

export async function latestElements(db: Db, sources: readonly Source[]): Promise<ElementSet[]> {
  const rows = await latestPerObject(db, sources).execute();
  return rows.map(toElementSet);
}

/** Changes whenever an ingestion run adds rows; used as the bulk endpoint's ETag. */
export async function dataVersion(db: Db): Promise<string> {
  const row = await db
    .selectFrom('ingestion_runs')
    .select((eb) => eb.fn.max('id').as('id'))
    .where('status', '=', 'ok')
    .where('inserted', '>', 0)
    .executeTakeFirst();
  return String(row?.id ?? 0);
}

function escapeLike(text: string): string {
  return text.replace(/[\\%_]/g, (c) => `\\${c}`);
}

export async function searchSatellites(
  db: Db,
  sources: readonly Source[],
  query: { q?: string | undefined; limit: number; cursor?: number | undefined },
) {
  let rows = db
    .selectFrom(latestPerObject(db, sources).as('l'))
    .leftJoin('tracked_objects as t', 't.norad_id', 'l.norad_id')
    .select(['l.norad_id', 'l.object_name', 'l.object_id', 'l.epoch_text', 'l.source'])
    .select((eb) => eb('t.norad_id', 'is not', null).as('tracked'))
    .orderBy('l.norad_id')
    .limit(query.limit + 1);
  if (query.cursor !== undefined) rows = rows.where('l.norad_id', '>', query.cursor);
  const q = query.q;
  if (q !== undefined && q !== '') {
    const pattern = `%${escapeLike(q)}%`;
    rows = /^\d+$/.test(q)
      ? rows.where((eb) => eb.or([eb('l.norad_id', '=', Number(q)), eb('l.object_name', 'ilike', pattern)]))
      : rows.where('l.object_name', 'ilike', pattern);
  }
  const found = await rows.execute();
  const page = found.slice(0, query.limit);
  return {
    items: page.map((r) => ({
      noradId: r.norad_id,
      objectName: r.object_name,
      objectId: r.object_id,
      epoch: r.epoch_text,
      source: r.source as Source,
      tracked: Boolean(r.tracked),
    })),
    nextCursor: found.length > query.limit ? (page.at(-1)?.norad_id ?? null) : null,
  };
}

export async function satelliteDetail(db: Db, sources: readonly Source[], noradId: number) {
  const latest = await latestPerObject(db, sources).where('norad_id', '=', noradId).executeTakeFirst();
  if (latest === undefined) return null;
  const stats = await db
    .selectFrom('element_sets')
    .select((eb) => [
      sql<string>`count(DISTINCT epoch)`.as('history_count'),
      sql<string>`to_char(min(epoch) AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"')`.as('first_epoch'),
      eb
        .exists(eb.selectFrom('tracked_objects').select('norad_id').where('norad_id', '=', noradId))
        .as('tracked'),
    ])
    .where('norad_id', '=', noradId)
    .where('source', 'in', sources)
    .executeTakeFirstOrThrow();
  return {
    noradId,
    objectName: latest.object_name,
    objectId: latest.object_id,
    tracked: Boolean(stats.tracked),
    historyCount: Number(stats.history_count),
    firstEpoch: stats.first_epoch,
    latest: toElementSet(latest),
  };
}

/** One element set per epoch, ascending; Space-Track and CelesTrak publish the same sets. */
export async function elementHistory(
  db: Db,
  sources: readonly Source[],
  noradId: number,
  query: { from?: string | undefined; to?: string | undefined; limit: number },
) {
  let rows = db
    .selectFrom('element_sets')
    .select(ELEMENT_COLUMNS)
    .select(epochText.as('epoch_text'))
    .where('norad_id', '=', noradId)
    .where('source', 'in', sources)
    .distinctOn(sameElementSet)
    .orderBy(sameElementSet)
    .orderBy('source')
    .limit(query.limit + 1);
  if (query.from !== undefined) rows = rows.where('epoch', '>=', new Date(query.from));
  if (query.to !== undefined) rows = rows.where('epoch', '<=', new Date(query.to));
  const found = await rows.execute();
  return {
    noradId,
    items: found.slice(0, query.limit).map(toElementSet),
    nextFrom: found.length > query.limit ? (found[query.limit]?.epoch_text ?? null) : null,
  };
}

/** The latest successful element-set ingestion (CelesTrak); space weather runs do not count. */
export async function lastIngestion(db: Db) {
  return db
    .selectFrom('ingestion_runs')
    .select(['source', 'request', 'status', 'finished_at'])
    .where('source', '=', 'celestrak')
    .where('status', '=', 'ok')
    .orderBy('id', 'desc')
    .limit(1)
    .executeTakeFirst();
}

/** The derived-element and detector versions the API serves. */
export const MODEL_VERSION = 'derived-v1';

export async function derivedHistory(db: Db, sources: readonly Source[], noradId: number) {
  const rows = await db
    .selectFrom('derived_elements')
    .select([
      'source',
      'semi_major_axis_km',
      'perigee_alt_km',
      'apogee_alt_km',
      'period_min',
      'eccentricity',
      'inclination_deg',
      'raan_deg',
    ])
    .select(epochText.as('epoch_text'))
    .where('norad_id', '=', noradId)
    .where('model_version', '=', MODEL_VERSION)
    .where('source', 'in', sources)
    .distinctOn(sameElementSet)
    .orderBy(sameElementSet)
    .orderBy('source')
    .execute();
  return {
    noradId,
    modelVersion: MODEL_VERSION,
    items: rows.map((r) => ({
      epoch: r.epoch_text,
      source: r.source as Source,
      semiMajorAxisKm: r.semi_major_axis_km,
      perigeeAltKm: r.perigee_alt_km,
      apogeeAltKm: r.apogee_alt_km,
      periodMin: r.period_min,
      eccentricity: r.eccentricity,
      inclinationDeg: r.inclination_deg,
      raanDeg: r.raan_deg,
    })),
  };
}

export async function orbitEvents(
  db: Db,
  sources: readonly Source[],
  noradId: number,
  detectorVersion: string,
) {
  let query = db
    .selectFrom('orbit_events')
    .select(['kind', 'step', 'robust_z', 'confidence'])
    .select(
      sql<string>`to_char(before_epoch AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"')`.as(
        'before_text',
      ),
    )
    .select(
      sql<string>`to_char(after_epoch AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"')`.as('after_text'),
    )
    .where('norad_id', '=', noradId)
    .where('detector_version', '=', detectorVersion)
    .orderBy('after_epoch');
  if (!sources.includes('spacetrack')) query = query.where('uses_spacetrack', '=', false);
  const rows = await query.execute();
  return {
    noradId,
    detectorVersion,
    items: rows.map((r) => ({
      kind: r.kind,
      beforeEpoch: r.before_text,
      afterEpoch: r.after_text,
      step: r.step,
      stepUnit: r.kind === 'plane-change' ? ('deg' as const) : ('km' as const),
      robustZ: r.robust_z,
      confidence: r.confidence,
    })),
  };
}

const utcText = (column: string) =>
  sql<string | null>`to_char(${sql.ref(column)} AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"')`;

/** The latest decay estimate; null when none, or when it rests on Space-Track data on a public instance. */
export async function decayEstimate(
  db: Db,
  sources: readonly Source[],
  noradId: number,
  modelVersion: string,
) {
  const row = await db
    .selectFrom('decay_estimates')
    .select([
      'status',
      'reason',
      'mean_alt_km',
      'decay_rate_km_day',
      'fit_window_days',
      'fit_samples',
      'uses_spacetrack',
    ])
    .select([
      utcText('element_epoch').as('element_epoch_text'),
      utcText('earliest').as('earliest_text'),
      utcText('latest').as('latest_text'),
      utcText('since_manoeuvre').as('since_text'),
      utcText('computed_at').as('computed_text'),
    ])
    .where('norad_id', '=', noradId)
    .where('model_version', '=', modelVersion)
    .executeTakeFirst();
  const empty = { noradId, modelVersion, computedAt: null, estimate: null };
  if (row === undefined || (row.uses_spacetrack && !sources.includes('spacetrack'))) return empty;
  const computedAt = row.computed_text;
  if (row.status === 'out-of-scope') {
    if (row.reason === null) throw new Error(`decay_estimates ${noradId}: out-of-scope without a reason`);
    return {
      noradId,
      modelVersion,
      computedAt,
      estimate: { status: 'out-of-scope' as const, reason: row.reason },
    };
  }
  if (row.element_epoch_text === null || row.mean_alt_km === null || row.earliest_text === null) {
    throw new Error(`decay_estimates ${noradId}: ${row.status} row is missing values`);
  }
  const common = {
    elementEpoch: row.element_epoch_text,
    sources: row.uses_spacetrack ? (['celestrak', 'spacetrack'] as Source[]) : (['celestrak'] as Source[]),
    meanAltKm: row.mean_alt_km,
    sinceManoeuvre: row.since_text,
  };
  if (row.status === 'not-before') {
    return {
      noradId,
      modelVersion,
      computedAt,
      estimate: { status: 'not-before' as const, ...common, earliest: row.earliest_text },
    };
  }
  if (
    row.latest_text === null ||
    row.decay_rate_km_day === null ||
    row.fit_window_days === null ||
    row.fit_samples === null
  ) {
    throw new Error(`decay_estimates ${noradId}: estimated row is missing values`);
  }
  return {
    noradId,
    modelVersion,
    computedAt,
    estimate: {
      status: 'estimated' as const,
      ...common,
      decayRateKmPerDay: row.decay_rate_km_day,
      fitWindowDays: row.fit_window_days,
      fitSamples: row.fit_samples,
      earliest: row.earliest_text,
      latest: row.latest_text,
    },
  };
}

/** Observed Kp and F10.7 over the last `days` before `nowMs`, ascending. */
export async function spaceWeather(db: Db, days: number, nowMs: number) {
  const rows = await db
    .selectFrom('space_weather')
    .select(['index_name', 'value'])
    .select(utcText('time_tag').as('time_text'))
    .where('time_tag', '>=', new Date(nowMs - days * 86_400_000))
    .orderBy('time_tag')
    .execute();
  const series = (name: 'kp' | 'f107') => rows.filter((r) => r.index_name === name && r.time_text !== null);
  return {
    source: 'NOAA SWPC' as const,
    kp: series('kp').map((r) => ({ time: r.time_text ?? '', kp: r.value })),
    f107: series('f107').map((r) => ({ time: r.time_text ?? '', fluxSfu: r.value })),
  };
}

/** The latest screening of a primary; CDM matches only when Space-Track data may be served. */
export async function conjunctions(
  db: Db,
  sources: readonly Source[],
  primaryId: number,
  modelVersion: string,
) {
  const local = sources.includes('spacetrack');
  let query = db
    .selectFrom('conjunctions as c')
    .select([
      'c.secondary_id',
      'c.miss_km',
      'c.rel_speed_km_s',
      'c.r_km',
      'c.t_km',
      'c.n_km',
      'c.primary_source',
      'c.secondary_source',
      'c.threshold_km',
    ])
    .select([
      utcText('c.tca').as('tca_text'),
      utcText('c.primary_epoch').as('primary_epoch_text'),
      utcText('c.secondary_epoch').as('secondary_epoch_text'),
      utcText('c.screened_from').as('from_text'),
      utcText('c.screened_to').as('to_text'),
      utcText('c.computed_at').as('computed_text'),
    ])
    .select((eb) =>
      eb
        .selectFrom('element_sets as e')
        .select('e.object_name')
        .whereRef('e.norad_id', '=', 'c.secondary_id')
        .orderBy('e.epoch', 'desc')
        .limit(1)
        .as('secondary_name'),
    )
    .where('c.primary_id', '=', primaryId)
    .where('c.model_version', '=', modelVersion)
    .orderBy('c.tca');
  if (!local) query = query.where('c.uses_spacetrack', '=', false);
  const rows = await query.execute();

  const cdms = local
    ? await db
        .selectFrom('cdms')
        .select(['cdm_id', 'sat_1_id', 'sat_2_id', 'min_rng_m', 'pc'])
        .select([utcText('tca').as('tca_text'), utcText('created').as('created_text')])
        .where((eb) => eb.or([eb('sat_1_id', '=', primaryId), eb('sat_2_id', '=', primaryId)]))
        .orderBy('created', 'desc')
        .execute()
    : [];
  const first = rows[0];
  return {
    primaryId,
    modelVersion,
    screenedFrom: first?.from_text ?? null,
    screenedTo: first?.to_text ?? null,
    thresholdKm: first?.threshold_km ?? null,
    computedAt: first?.computed_text ?? null,
    items: rows.map((r) => {
      const tcaMs = Date.parse(r.tca_text ?? '');
      // The newest CDM for the same pair within 60 s of Kaksha's TCA.
      const cdm = cdms.find(
        (c) =>
          ((c.sat_1_id === primaryId && c.sat_2_id === r.secondary_id) ||
            (c.sat_2_id === primaryId && c.sat_1_id === r.secondary_id)) &&
          Math.abs(Date.parse(c.tca_text ?? '') - tcaMs) <= 60_000,
      );
      return {
        secondaryId: r.secondary_id,
        secondaryName: r.secondary_name ?? null,
        tca: r.tca_text ?? '',
        missKm: r.miss_km,
        relSpeedKmS: r.rel_speed_km_s,
        rtnKm: { rKm: r.r_km, tKm: r.t_km, nKm: r.n_km },
        primaryEpoch: r.primary_epoch_text ?? '',
        primarySource: r.primary_source as Source,
        secondaryEpoch: r.secondary_epoch_text ?? '',
        secondarySource: r.secondary_source as Source,
        cdm:
          cdm === undefined
            ? null
            : {
                cdmId: cdm.cdm_id,
                created: cdm.created_text,
                tca: cdm.tca_text ?? '',
                minRangeKm: cdm.min_rng_m === null ? null : cdm.min_rng_m / 1000,
                pc: cdm.pc,
              },
      };
    }),
  };
}

type Triple = [number, number, number];
type SpacecraftItem = {
  id: number;
  name: string;
  targetName: string;
  fetchedAt: string;
  samples: { t: string; posKm: Triple; velKmS: Triple }[];
};

/** Spacecraft states between fromMs and toMs, from the stored Horizons chunks. */
export async function spacecraftStates(db: Db, fromMs: number, toMs: number): Promise<SpacecraftItem[]> {
  const rows = await db
    .selectFrom('spacecraft_ephemerides')
    .select(['spacecraft_id', 'name', 'target_name', 'epochs_ms', 'pos_km', 'vel_km_s'])
    .select(utcText('fetched_at').as('fetched_text'))
    .where('chunk_end', '>=', new Date(fromMs))
    .where('chunk_start', '<=', new Date(toMs))
    .orderBy('spacecraft_id', 'desc')
    .orderBy('chunk_start')
    .execute();
  const items = new Map<number, SpacecraftItem>();
  for (const r of rows) {
    const item = items.get(r.spacecraft_id) ?? {
      id: r.spacecraft_id,
      name: r.name,
      targetName: r.target_name,
      fetchedAt: r.fetched_text ?? '',
      samples: [],
    };
    r.epochs_ms.forEach((t, i) => {
      if (t < fromMs || t > toMs) return;
      const at = (a: number[]): Triple => [a[3 * i] ?? 0, a[3 * i + 1] ?? 0, a[3 * i + 2] ?? 0];
      item.samples.push({ t: new Date(t).toISOString(), posKm: at(r.pos_km), velKmS: at(r.vel_km_s) });
    });
    items.set(r.spacecraft_id, item);
  }
  return [...items.values()];
}
