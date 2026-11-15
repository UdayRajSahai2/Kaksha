/**
 * Conjunction screening job (spec CONJ-05): one chosen primary against every object with a
 * latest element set, over the next few days. Minutes of CPU, so it runs in the worker, never
 * in a request. Each run replaces the primary's rows for this model version.
 *
 * The catalogue is the newest element set of each object across sources. A public instance
 * has only CelesTrak's groups (payloads, mostly), so it misses debris; a local instance adds
 * Space-Track's full catalogue (ingest-spacetrack-snapshot.ts).
 *
 * Co-located objects (docked vehicles, which share the station's orbit in the catalogue) stay
 * within the threshold for the whole window; they are dropped, and counted in the log.
 */
import {
  type Conjunction,
  DEFAULT_SCREEN_STEP_S,
  propagateTeme,
  SCREENING_MODEL_VERSION,
  type Sgp4Satellite,
  satelliteFromOmm,
  screen,
  utcMs,
} from '@kaksha/astro';
import { SCREENED_PRIMARIES } from '@kaksha/shared';
import { sql } from 'kysely';
import type { Db } from '../db/connection.ts';
import type { Logger } from '../env.ts';

/** Default primaries, shared with the web view (packages/shared). */
export const SCREENING_PRIMARIES: readonly number[] = SCREENED_PRIMARIES.map((p) => p.noradId);
export const SCREENING_DAYS = 3;
/** Element sets are accurate to about a kilometre at best; 10 km keeps a margin for that. */
export const SCREENING_THRESHOLD_KM = 10;

export type CatalogueEntry = {
  readonly noradId: number;
  readonly satellite: Sgp4Satellite;
  readonly epochIso: string;
  readonly source: string;
};

/** The newest loadable element set of every object, from any source. */
export async function loadCatalogue(db: Db): Promise<CatalogueEntry[]> {
  const rows = await db
    .selectFrom('element_sets')
    .select([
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
    ])
    .select(sql<string>`to_char(epoch AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"')`.as('epoch_text'))
    .distinctOn('norad_id')
    .orderBy('norad_id')
    .orderBy('epoch', 'desc')
    // 'celestrak' first when both sources hold the same newest element set.
    .orderBy('source')
    .execute();
  const out: CatalogueEntry[] = [];
  for (const r of rows) {
    try {
      out.push({
        noradId: r.norad_id,
        epochIso: r.epoch_text,
        source: r.source,
        satellite: satelliteFromOmm({
          OBJECT_NAME: r.object_name ?? '',
          OBJECT_ID: r.object_id ?? '',
          EPOCH: r.epoch_text,
          MEAN_MOTION: r.mean_motion_rev_day,
          ECCENTRICITY: r.eccentricity,
          INCLINATION: r.inclination_deg,
          RA_OF_ASC_NODE: r.raan_deg,
          ARG_OF_PERICENTER: r.arg_perigee_deg,
          MEAN_ANOMALY: r.mean_anomaly_deg,
          NORAD_CAT_ID: r.norad_id,
          ELEMENT_SET_NO: r.element_set_no ?? 0,
          REV_AT_EPOCH: r.rev_at_epoch ?? 0,
          BSTAR: r.bstar_per_earth_radii,
          MEAN_MOTION_DOT: r.mean_motion_dot_rev_day2,
          MEAN_MOTION_DDOT: r.mean_motion_ddot_rev_day3,
        }),
      });
    } catch (error) {
      if (!(error instanceof RangeError)) throw error;
    }
  }
  return out;
}

/** Whether two objects stay within thresholdKm at the start, middle and end of the window. */
export function coLocated(
  a: Sgp4Satellite,
  b: Sgp4Satellite,
  fromMs: number,
  toMs: number,
  thresholdKm: number,
) {
  return [fromMs, (fromMs + toMs) / 2, toMs].every((t) => {
    const p = propagateTeme(a, utcMs(t));
    const s = propagateTeme(b, utcMs(t));
    if (!p.ok || !s.ok) return false;
    return (
      Math.hypot(
        s.state.posTemeKm.x - p.state.posTemeKm.x,
        s.state.posTemeKm.y - p.state.posTemeKm.y,
        s.state.posTemeKm.z - p.state.posTemeKm.z,
      ) < thresholdKm
    );
  });
}

export type ScreeningSummary = {
  readonly primaryId: number;
  readonly candidates: number;
  readonly conjunctions: number;
  readonly coLocated: number;
  readonly elapsedMs: number;
};

export async function screenPrimary(
  db: Db,
  log: Logger,
  primaryId: number,
  catalogue: readonly CatalogueEntry[],
  fromMs: number,
  options: { readonly days?: number; readonly thresholdKm?: number } = {},
): Promise<ScreeningSummary | null> {
  const days = options.days ?? SCREENING_DAYS;
  const thresholdKm = options.thresholdKm ?? SCREENING_THRESHOLD_KM;
  const primary = catalogue.find((c) => c.noradId === primaryId);
  if (primary === undefined) {
    log.warn({ primaryId }, 'No element set for the screening primary');
    return null;
  }
  const toMs = fromMs + days * 86_400_000;
  const candidates = catalogue.filter((c) => c.noradId !== primaryId);
  const started = performance.now();
  const found = screen(
    primary.satellite,
    candidates.map((c) => c.satellite),
    { fromMs, toMs, thresholdKm, stepS: DEFAULT_SCREEN_STEP_S },
  );
  const stuck = new Set<number>();
  const kept: Conjunction[] = [];
  for (const c of found) {
    const secondary = candidates[c.candidateIndex] as CatalogueEntry;
    if (stuck.has(c.candidateIndex)) continue;
    if (coLocated(primary.satellite, secondary.satellite, fromMs, toMs, thresholdKm)) {
      stuck.add(c.candidateIndex);
      continue;
    }
    kept.push(c);
  }

  await db.transaction().execute(async (tx) => {
    await tx
      .deleteFrom('conjunctions')
      .where('primary_id', '=', primaryId)
      .where('model_version', '=', SCREENING_MODEL_VERSION)
      .execute();
    if (kept.length === 0) return;
    await tx
      .insertInto('conjunctions')
      .values(
        kept.map((c) => {
          const s = candidates[c.candidateIndex] as CatalogueEntry;
          return {
            primary_id: primaryId,
            secondary_id: s.noradId,
            tca: new Date(c.tcaMs).toISOString(),
            miss_km: c.missKm,
            rel_speed_km_s: c.relSpeedKmS,
            r_km: c.rtnKm.rKm,
            t_km: c.rtnKm.tKm,
            n_km: c.rtnKm.nKm,
            primary_epoch: primary.epochIso,
            primary_source: primary.source,
            secondary_epoch: s.epochIso,
            secondary_source: s.source,
            screened_from: new Date(fromMs).toISOString(),
            screened_to: new Date(toMs).toISOString(),
            threshold_km: thresholdKm,
            model_version: SCREENING_MODEL_VERSION,
            uses_spacetrack: primary.source !== 'celestrak' || s.source !== 'celestrak',
          };
        }),
      )
      .execute();
  });
  const summary = {
    primaryId,
    candidates: candidates.length,
    conjunctions: kept.length,
    coLocated: stuck.size,
    elapsedMs: Math.round(performance.now() - started),
  };
  log.info(summary, 'Conjunction screening finished');
  return summary;
}
