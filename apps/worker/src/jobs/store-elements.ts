/**
 * Writes validated element sets and rejects for any source (spec ING-02, ING-03).
 * Inserts are idempotent: an element set already stored under (norad_id, source, epoch), or a
 * reject already stored for the same raw record and reason, is skipped.
 */
import { createHash } from 'node:crypto';
import { sql } from 'kysely';
import type { Db } from '../db/connection.ts';
import type { Rejected, ValidElementSet } from './validate-omm.ts';

/** Rows per INSERT: 20 columns each keeps well under Postgres's 65,535 parameter limit. */
const INSERT_BATCH = 1000;

export async function insertElementSets(
  tx: Db,
  source: string,
  runId: string,
  valid: readonly { value: ValidElementSet; raw: unknown }[],
): Promise<number> {
  let inserted = 0;
  for (let i = 0; i < valid.length; i += INSERT_BATCH) {
    const rows = valid.slice(i, i + INSERT_BATCH).map(({ value: v, raw }) => ({
      norad_id: v.noradId,
      source,
      epoch: v.epochIso,
      object_name: v.objectName,
      object_id: v.objectId,
      mean_motion_rev_day: v.meanMotionRevDay,
      eccentricity: v.eccentricity,
      inclination_deg: v.inclinationDeg,
      raan_deg: v.raanDeg,
      arg_perigee_deg: v.argPerigeeDeg,
      mean_anomaly_deg: v.meanAnomalyDeg,
      bstar_per_earth_radii: v.bstarPerEarthRadii,
      mean_motion_dot_rev_day2: v.meanMotionDotRevDay2,
      mean_motion_ddot_rev_day3: v.meanMotionDdotRevDay3,
      element_set_no: v.elementSetNo,
      rev_at_epoch: v.revAtEpoch,
      tle_line1: v.tleLine1,
      tle_line2: v.tleLine2,
      raw_omm: JSON.stringify(raw),
      ingestion_run_id: runId,
    }));
    const result = await tx
      .insertInto('element_sets')
      .values(rows)
      .onConflict((oc) => oc.constraint('element_sets_natural_key').doNothing())
      .returning('id')
      .execute();
    inserted += result.length;
  }
  return inserted;
}

export async function insertRejects(
  tx: Db,
  source: string,
  runId: string,
  rejects: readonly { reject: Rejected; raw: unknown }[],
): Promise<void> {
  for (let i = 0; i < rejects.length; i += INSERT_BATCH) {
    const rows = rejects.slice(i, i + INSERT_BATCH).map(({ reject, raw }) => {
      const json = JSON.stringify(raw) ?? 'null';
      return {
        source,
        norad_id: reject.noradId !== null && Number.isSafeInteger(reject.noradId) ? reject.noradId : null,
        epoch_text: reject.epochText,
        reason: reject.reason,
        detail: reject.detail,
        raw: json,
        raw_sha256: createHash('sha256').update(json).digest('hex'),
        ingestion_run_id: runId,
      };
    });
    await tx
      .insertInto('element_set_rejects')
      .values(rows)
      .onConflict((oc) => oc.constraint('element_set_rejects_once').doNothing())
      .execute();
  }
}

/**
 * Deletes all but the newest element set from `source` of each object in `noradIds` that keeps
 * no history: not tracked, and not a Space-Track backfill (whose history is kept for good).
 */
export async function pruneUntracked(tx: Db, source: string, noradIds: readonly number[]): Promise<number> {
  if (noradIds.length === 0) return 0;
  const result = await sql`
    DELETE FROM element_sets e
    WHERE e.source = ${source}
      AND e.norad_id = ANY(${noradIds}::integer[])
      AND NOT EXISTS (SELECT 1 FROM tracked_objects t WHERE t.norad_id = e.norad_id)
      AND NOT EXISTS (SELECT 1 FROM spacetrack_backfills b WHERE b.norad_id = e.norad_id)
      AND e.epoch < (
        SELECT max(l.epoch) FROM element_sets l WHERE l.norad_id = e.norad_id AND l.source = e.source
      )
  `.execute(tx);
  return Number(result.numAffectedRows ?? 0n);
}
