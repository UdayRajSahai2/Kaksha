/**
 * Derived elements for every object with history (the tracked objects and the Space-Track
 * reentry validation cases) and manoeuvre detection for the tracked objects (spec HIST-01,
 * HIST-02), then decay estimates for the tracked objects (spec HIST-04, estimate-decay.ts).
 * Runs after every ingestion. Idempotent: derived rows are keyed by (element set, model
 * version); each object's events for this detector version are replaced as a whole.
 *
 * One sample per epoch: CelesTrak and Space-Track publish the same element sets, and the
 * CelesTrak row is preferred so an event is marked Space-Track-only only when it must be.
 */
import {
  DECAY_MODEL_VERSION,
  DETECTOR_VERSION,
  derivedElements,
  detectManoeuvres,
  type ElementSample,
  satelliteFromOmm,
} from '@kaksha/astro';
import { sameElementSet } from '@kaksha/shared/sql';
import { sql } from 'kysely';
import type { Db } from '../db/connection.ts';
import type { Logger } from '../env.ts';
import { estimateDecays } from './estimate-decay.ts';

export const MODEL_VERSION = 'derived-v1';
const INSERT_BATCH = 1000;
const epochText = sql<string>`to_char(epoch AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"')`;

export type DeriveSummary = {
  readonly derived: number;
  readonly unloadable: number;
  readonly events: number;
  readonly decayEstimates: number;
};

/** nowMs: the as-of time for decay estimates; the clock is read here, at the job boundary. */
export async function deriveAndDetect(db: Db, log: Logger, nowMs = Date.now()): Promise<DeriveSummary> {
  const derived = await deriveMissing(db);
  const tracked = await db.selectFrom('tracked_objects').select('norad_id').orderBy('norad_id').execute();
  let events = 0;
  for (const { norad_id } of tracked) events += await detectFor(db, norad_id);
  const decayEstimates = await estimateDecays(db, nowMs);
  log.info(
    {
      ...derived,
      events,
      decayEstimates,
      detector: DETECTOR_VERSION,
      model: MODEL_VERSION,
      decayModel: DECAY_MODEL_VERSION,
    },
    'Derived elements, events and decay estimates updated',
  );
  return { ...derived, events, decayEstimates };
}

async function deriveMissing(db: Db): Promise<{ derived: number; unloadable: number }> {
  const rows = await db
    .selectFrom('element_sets as e')
    .where((eb) =>
      eb.or([
        eb('e.norad_id', 'in', eb.selectFrom('tracked_objects').select('norad_id')),
        eb('e.norad_id', 'in', eb.selectFrom('spacetrack_backfills').select('norad_id')),
      ]),
    )
    .leftJoin('derived_elements as d', (join) =>
      join.onRef('d.element_set_id', '=', 'e.id').on('d.model_version', '=', MODEL_VERSION),
    )
    .where('d.element_set_id', 'is', null)
    .select([
      'e.id',
      'e.norad_id',
      'e.source',
      'e.object_name',
      'e.object_id',
      'e.mean_motion_rev_day',
      'e.eccentricity',
      'e.inclination_deg',
      'e.raan_deg',
      'e.arg_perigee_deg',
      'e.mean_anomaly_deg',
      'e.bstar_per_earth_radii',
      'e.mean_motion_dot_rev_day2',
      'e.mean_motion_ddot_rev_day3',
      'e.element_set_no',
      'e.rev_at_epoch',
    ])
    .select(
      sql<string>`to_char(e.epoch AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"')`.as('epoch_text'),
    )
    .execute();

  let unloadable = 0;
  const out = [];
  for (const r of rows) {
    try {
      const d = derivedElements(
        satelliteFromOmm({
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
      );
      out.push({
        element_set_id: r.id,
        model_version: MODEL_VERSION,
        norad_id: r.norad_id,
        source: r.source,
        epoch: r.epoch_text,
        semi_major_axis_km: d.semiMajorAxisKm,
        perigee_alt_km: d.perigeeAltKm,
        apogee_alt_km: d.apogeeAltKm,
        period_min: d.periodMin,
        eccentricity: d.eccentricity,
        inclination_deg: d.inclinationDeg,
        raan_deg: d.raanDeg,
        arg_perigee_deg: d.argPerigeeDeg,
      });
    } catch (error) {
      if (!(error instanceof RangeError)) throw error;
      unloadable++;
    }
  }
  for (let i = 0; i < out.length; i += INSERT_BATCH) {
    await db
      .insertInto('derived_elements')
      .values(out.slice(i, i + INSERT_BATCH))
      .onConflict((oc) => oc.columns(['element_set_id', 'model_version']).doNothing())
      .execute();
  }
  return { derived: out.length, unloadable };
}

async function detectFor(db: Db, noradId: number): Promise<number> {
  const rows = await db
    .selectFrom('derived_elements')
    .select(['source', 'semi_major_axis_km', 'inclination_deg'])
    .select(epochText.as('epoch_text'))
    .where('norad_id', '=', noradId)
    .where('model_version', '=', MODEL_VERSION)
    .distinctOn(sameElementSet)
    .orderBy(sameElementSet)
    // 'celestrak' sorts before 'spacetrack': prefer the public row at a shared epoch.
    .orderBy('source')
    .execute();
  const sourceAt = new Map(rows.map((r) => [Date.parse(r.epoch_text), r.source]));
  const textAt = new Map(rows.map((r) => [Date.parse(r.epoch_text), r.epoch_text]));
  const samples: ElementSample[] = rows.map((r) => ({
    epochMs: Date.parse(r.epoch_text),
    semiMajorAxisKm: r.semi_major_axis_km,
    inclinationDeg: r.inclination_deg,
  }));
  const events = detectManoeuvres(samples);

  await db.transaction().execute(async (tx) => {
    await tx
      .deleteFrom('orbit_events')
      .where('norad_id', '=', noradId)
      .where('detector_version', '=', DETECTOR_VERSION)
      .execute();
    if (events.length === 0) return;
    await tx
      .insertInto('orbit_events')
      .values(
        events.map((e) => ({
          norad_id: noradId,
          kind: e.kind,
          // Epoch text keeps the microseconds that a millisecond Date would drop.
          before_epoch: textAt.get(e.beforeEpochMs) ?? new Date(e.beforeEpochMs).toISOString(),
          after_epoch: textAt.get(e.afterEpochMs) ?? new Date(e.afterEpochMs).toISOString(),
          step: e.step,
          robust_z: e.robustZ,
          confidence: e.confidence,
          detector_version: DETECTOR_VERSION,
          model_version: MODEL_VERSION,
          uses_spacetrack:
            sourceAt.get(e.beforeEpochMs) === 'spacetrack' || sourceAt.get(e.afterEpochMs) === 'spacetrack',
        })),
      )
      .execute();
  });
  return events.length;
}
