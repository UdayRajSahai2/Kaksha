/**
 * Decay estimates for the tracked objects (spec HIST-04). Runs after manoeuvre detection:
 * each object's fit uses only the history after its latest detected manoeuvre, because a
 * burn changes the orbit in a way drag does not. Idempotent: one row per object and model
 * version, replaced each run.
 */
import {
  DECAY_BANDS,
  DECAY_MODEL_VERSION,
  DETECTOR_VERSION,
  type DecaySample,
  estimateDecay,
  FIT_WINDOWS_DAYS,
} from '@kaksha/astro';
import type { DecayEstimatesTable } from '@kaksha/shared';
import { sameElementSet } from '@kaksha/shared/sql';
import { type Insertable, sql } from 'kysely';
import type { Db } from '../db/connection.ts';
import { MODEL_VERSION } from './derive-and-detect.ts';

const MS_PER_DAY = 86_400_000;
const epochText = (column: string) =>
  sql<string>`to_char(${sql.ref(column)} AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"')`;
const LONGEST_WINDOW_DAYS = Math.max(...FIT_WINDOWS_DAYS);

export async function estimateDecays(db: Db, nowMs: number): Promise<number> {
  const tracked = await db.selectFrom('tracked_objects').select('norad_id').orderBy('norad_id').execute();
  for (const { norad_id } of tracked) await estimateFor(db, norad_id, nowMs);
  return tracked.length;
}

async function estimateFor(db: Db, noradId: number, nowMs: number): Promise<void> {
  const manoeuvre = await db
    .selectFrom('orbit_events')
    .select(epochText('after_epoch').as('after_text'))
    .where('norad_id', '=', noradId)
    .where('detector_version', '=', DETECTOR_VERSION)
    .orderBy('after_epoch', 'desc')
    .limit(1)
    .executeTakeFirst();
  const sinceMs = manoeuvre === undefined ? Number.NEGATIVE_INFINITY : Date.parse(manoeuvre.after_text);

  let query = db
    .selectFrom('derived_elements')
    .select(['source', 'semi_major_axis_km', 'eccentricity'])
    .select(epochText('epoch').as('epoch_text'))
    .where('norad_id', '=', noradId)
    .where('model_version', '=', MODEL_VERSION);
  if (manoeuvre !== undefined)
    query = query.where('epoch', '>=', sql<Date>`${manoeuvre.after_text}::timestamptz`);
  const rows = await query
    .distinctOn(sameElementSet)
    .orderBy(sameElementSet)
    // 'celestrak' sorts before 'spacetrack': prefer the public row at a shared epoch.
    .orderBy('source')
    .execute();

  const samples: (DecaySample & { source: string })[] = rows.map((r) => ({
    epochMs: Date.parse(r.epoch_text),
    semiMajorAxisKm: r.semi_major_axis_km,
    eccentricity: r.eccentricity,
    source: r.source,
  }));
  const estimate = estimateDecay(samples, nowMs, DECAY_BANDS);

  const base = {
    norad_id: noradId,
    model_version: DECAY_MODEL_VERSION,
    since_manoeuvre: manoeuvre?.after_text ?? null,
    computed_at: new Date(nowMs).toISOString(),
  };
  let row: Insertable<DecayEstimatesTable>;
  if (estimate.status === 'out-of-scope') {
    row = {
      ...base,
      status: estimate.status,
      reason: estimate.reason,
      element_epoch: samples.at(-1) ? new Date(samples.at(-1)?.epochMs ?? 0).toISOString() : null,
      mean_alt_km: null,
      decay_rate_km_day: null,
      fit_window_days: null,
      fit_samples: null,
      earliest: null,
      latest: null,
      uses_spacetrack: samples.some((s) => s.source !== 'celestrak'),
    };
  } else {
    const windowDays = estimate.status === 'estimated' ? estimate.fitWindowDays : LONGEST_WINDOW_DAYS;
    const fromMs = Math.max(sinceMs, estimate.elementEpochMs - windowDays * MS_PER_DAY);
    row = {
      ...base,
      status: estimate.status,
      reason: null,
      element_epoch: new Date(estimate.elementEpochMs).toISOString(),
      mean_alt_km: estimate.meanAltKm,
      decay_rate_km_day: estimate.status === 'estimated' ? estimate.decayRateKmPerDay : null,
      fit_window_days: estimate.status === 'estimated' ? estimate.fitWindowDays : null,
      fit_samples: estimate.status === 'estimated' ? estimate.fitSamples : null,
      earliest: new Date(estimate.earliestMs).toISOString(),
      latest: estimate.status === 'estimated' ? new Date(estimate.latestMs).toISOString() : null,
      uses_spacetrack: samples.some(
        (s) => s.source !== 'celestrak' && s.epochMs >= fromMs && s.epochMs <= estimate.elementEpochMs,
      ),
    };
  }
  await db
    .insertInto('decay_estimates')
    .values(row)
    .onConflict((oc) =>
      oc.columns(['norad_id', 'model_version']).doUpdateSet((eb) => ({
        status: eb.ref('excluded.status'),
        reason: eb.ref('excluded.reason'),
        element_epoch: eb.ref('excluded.element_epoch'),
        mean_alt_km: eb.ref('excluded.mean_alt_km'),
        decay_rate_km_day: eb.ref('excluded.decay_rate_km_day'),
        fit_window_days: eb.ref('excluded.fit_window_days'),
        fit_samples: eb.ref('excluded.fit_samples'),
        earliest: eb.ref('excluded.earliest'),
        latest: eb.ref('excluded.latest'),
        since_manoeuvre: eb.ref('excluded.since_manoeuvre'),
        uses_spacetrack: eb.ref('excluded.uses_spacetrack'),
        computed_at: eb.ref('excluded.computed_at'),
      })),
    )
    .execute();
}
