/**
 * One-time history backfill from Space-Track for the tracked objects (spec ING-06, ING-08,
 * week 9). LOCAL ONLY. Each object's gp_history is downloaded once, recorded in
 * spacetrack_backfills, and never requested again (Space-Track's "1 / lifetime" rule).
 *
 * Space-Track and CelesTrak publish the same 18th SDS element sets, so the same epoch may be
 * stored under both sources; readers take one per epoch (the API and the analysis do).
 */
import type { Db } from '../db/connection.ts';
import type { Logger } from '../env.ts';
import type { PoliteClient } from '../sources/http.ts';
import { SourceStopError } from '../sources/http.ts';
import {
  fetchHistory,
  login,
  logout,
  normaliseRecord,
  OBJECTS_PER_QUERY,
  SPACETRACK,
  type SpacetrackCredentials,
} from '../sources/spacetrack.ts';
import { insertElementSets, insertRejects } from './store-elements.ts';
import { type Rejected, type ValidElementSet, validateOmm } from './validate-omm.ts';

export type BackfillDeps = {
  readonly db: Db;
  readonly client: PoliteClient;
  readonly log: Logger;
  readonly credentials: SpacetrackCredentials;
};

export type BackfillSummary = {
  readonly objects: number;
  readonly batches: number;
  readonly inserted: number;
  readonly rejected: number;
  readonly stopped: boolean;
};

/**
 * Objects whose history has not been downloaded yet, ascending: the tracked objects, or the
 * given catalogue numbers (the reentry validation cases, which are no longer tracked).
 */
async function pendingObjects(db: Db, noradIds: readonly number[] | undefined): Promise<number[]> {
  const done = new Set(
    (await db.selectFrom('spacetrack_backfills').select('norad_id').execute()).map((r) => r.norad_id),
  );
  const candidates =
    noradIds ?? (await db.selectFrom('tracked_objects').select('norad_id').execute()).map((r) => r.norad_id);
  return [...new Set(candidates)].filter((id) => !done.has(id)).sort((a, b) => a - b);
}

export async function backfillSpacetrack(
  deps: BackfillDeps,
  options: { readonly sinceIsoDate: string; readonly noradIds?: readonly number[] },
): Promise<BackfillSummary> {
  const { db, client, log } = deps;
  const pending = await pendingObjects(db, options.noradIds);
  const summary = { objects: pending.length, batches: 0, inserted: 0, rejected: 0, stopped: false };
  if (pending.length === 0) {
    log.info('Every tracked object already has its Space-Track history; nothing to download');
    return summary;
  }

  const cookie = await login(client, deps.credentials);
  try {
    for (let i = 0; i < pending.length; i += OBJECTS_PER_QUERY) {
      const batch = pending.slice(i, i + OBJECTS_PER_QUERY);
      const result = await backfillBatch(deps, cookie, batch, options.sinceIsoDate);
      summary.batches++;
      summary.inserted += result.inserted;
      summary.rejected += result.rejected;
      if (result.stopped) {
        summary.stopped = true;
        break;
      }
    }
  } finally {
    await logout(client, cookie).catch((err: unknown) => log.warn({ err }, 'Space-Track logout failed'));
  }
  return summary;
}

async function backfillBatch(deps: BackfillDeps, cookie: string, batch: readonly number[], since: string) {
  const { db, client, log } = deps;
  const request = `gp_history NORAD_CAT_ID=${batch.join(',')} EPOCH>${since}`;
  const { id: runId } = await db
    .insertInto('ingestion_runs')
    .values({ source: SPACETRACK, request, status: 'running' })
    .returning('id')
    .executeTakeFirstOrThrow();
  try {
    const response = await fetchHistory(client, cookie, batch, since);
    const json: unknown = JSON.parse(response.body);
    if (!Array.isArray(json)) throw new Error('Response JSON is not an array of OMM records');
    const valid: { value: ValidElementSet; raw: unknown }[] = [];
    const rejects: { reject: Rejected; raw: unknown }[] = [];
    for (const raw of json) {
      const result = validateOmm(normaliseRecord(raw), response.fetchedAtMs);
      if (result.ok) valid.push({ value: result.value, raw });
      else rejects.push({ reject: result.reject, raw });
    }
    const perObject = new Map<number, number>(batch.map((id) => [id, 0]));
    for (const v of valid) perObject.set(v.value.noradId, (perObject.get(v.value.noradId) ?? 0) + 1);

    const inserted = await db.transaction().execute(async (tx) => {
      const n = await insertElementSets(tx, SPACETRACK, runId, valid);
      await insertRejects(tx, SPACETRACK, runId, rejects);
      await tx
        .insertInto('spacetrack_backfills')
        .values(
          batch.map((norad_id) => ({
            norad_id,
            since_epoch: `${since}T00:00:00Z`,
            element_sets: perObject.get(norad_id) ?? 0,
            ingestion_run_id: runId,
          })),
        )
        .onConflict((oc) => oc.column('norad_id').doNothing())
        .execute();
      await tx
        .updateTable('ingestion_runs')
        .set({
          status: 'ok',
          finished_at: new Date().toISOString(),
          fetched_at: new Date(response.fetchedAtMs).toISOString(),
          from_cache: response.fromCache,
          http_status: response.httpStatus,
          fetched: json.length,
          inserted: n,
          rejected: rejects.length,
        })
        .where('id', '=', runId)
        .execute();
      return n;
    });
    log.info({ runId, objects: batch.length, fetched: json.length, inserted }, 'Space-Track batch stored');
    return { inserted, rejected: rejects.length, stopped: false };
  } catch (error) {
    const stopped = error instanceof SourceStopError;
    await db
      .updateTable('ingestion_runs')
      .set({
        status: stopped ? 'stopped' : 'error',
        finished_at: new Date().toISOString(),
        http_status: stopped ? error.httpStatus : null,
        error: error instanceof Error ? error.message : String(error),
      })
      .where('id', '=', runId)
      .execute();
    log.error({ runId, err: error }, stopped ? 'Space-Track asked us to stop' : 'Space-Track batch failed');
    // Stop on any failure: a broken response for one batch will not be better for the next.
    return { inserted: 0, rejected: 0, stopped: true };
  }
}
