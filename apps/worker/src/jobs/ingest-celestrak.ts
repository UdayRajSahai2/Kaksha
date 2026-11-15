/**
 * Ingests CelesTrak GP groups into element_sets (spec ING-01 to ING-04, ING-06).
 *
 * Each group is one run, recorded in ingestion_runs whatever happens. Inserts are
 * idempotent on (norad_id, source, epoch), so a re-run adds nothing (ING-02).
 *
 * History (ING-06): members of the history groups become tracked_objects and keep every
 * element set; every other object keeps only its latest element set from this source.
 * The history groups are CelesTrak's own lists, about 200 objects in November 2026:
 * - stations: crewed stations and visiting vehicles; ISS reboosts are the manoeuvre detector's
 *   labelled cases (spec HIST-03)
 * - visual: the 100 brightest objects, mostly rocket bodies and old payloads that do not
 *   manoeuvre, the detector's quiet objects for false positives
 * - gps-ops: operational GPS satellites, which make occasional station-keeping burns
 * They are fetched before `active`, so objects are marked tracked before `active` prunes.
 *
 * Halt: when a run is stopped (the source answered 403, 404, 5xx, ...), later runs for the
 * source are skipped until a human runs `pnpm ingest --resume` (CelesTrak usage policy).
 */
import type { Db } from '../db/connection.ts';
import type { Logger } from '../env.ts';
import { CELESTRAK, fetchGroup, groupRequest, parseGroupBody } from '../sources/celestrak.ts';
import { type PoliteClient, SourceStopError } from '../sources/http.ts';
import { insertElementSets, insertRejects, pruneUntracked } from './store-elements.ts';
import { type Rejected, type ValidElementSet, validateOmm } from './validate-omm.ts';

export type CelestrakGroup = { readonly group: string; readonly keepHistory: boolean };

export const CELESTRAK_GROUPS: readonly CelestrakGroup[] = [
  { group: 'stations', keepHistory: true },
  { group: 'visual', keepHistory: true },
  { group: 'gps-ops', keepHistory: true },
  { group: 'active', keepHistory: false },
];

export type IngestDeps = { readonly db: Db; readonly client: PoliteClient; readonly log: Logger };

export type RunSummary = {
  readonly runId: string;
  readonly request: string;
  readonly status: 'ok' | 'skipped' | 'stopped' | 'error';
  readonly fetched: number;
  readonly inserted: number;
  readonly rejected: number;
  readonly pruned: number;
};

export async function ingestCelestrak(
  deps: IngestDeps,
  options: { readonly resume: boolean; readonly groups?: readonly CelestrakGroup[] },
): Promise<RunSummary[]> {
  const summaries: RunSummary[] = [];
  let resume = options.resume;
  for (const group of options.groups ?? CELESTRAK_GROUPS) {
    const summary = await ingestGroup(deps, group, resume);
    summaries.push(summary);
    // A resume bypasses the halt for the first group only: if that run stops again, the
    // remaining groups are skipped.
    resume = false;
  }
  return summaries;
}

async function ingestGroup(deps: IngestDeps, g: CelestrakGroup, resume: boolean): Promise<RunSummary> {
  const { db, client, log } = deps;
  const request = groupRequest(g.group);
  const empty = { request, fetched: 0, inserted: 0, rejected: 0, pruned: 0 };

  const halt = resume ? null : await activeHalt(db, CELESTRAK);
  if (halt !== null) {
    const error = `Skipped: run ${halt.id} was stopped (${halt.error ?? 'no detail'}). Check, then run pnpm ingest --resume.`;
    const { id } = await db
      .insertInto('ingestion_runs')
      .values({ source: CELESTRAK, request, status: 'skipped', finished_at: nowIso(), error })
      .returning('id')
      .executeTakeFirstOrThrow();
    log.warn({ runId: id, request }, error);
    return { runId: id, status: 'skipped', ...empty };
  }

  const { id: runId } = await db
    .insertInto('ingestion_runs')
    .values({ source: CELESTRAK, request, status: 'running' })
    .returning('id')
    .executeTakeFirstOrThrow();

  try {
    const response = await fetchGroup(client, g.group);
    const records = parseGroupBody(response.body);
    const valid: { value: ValidElementSet; raw: unknown }[] = [];
    const rejects: { reject: Rejected; raw: unknown }[] = [];
    for (const raw of records) {
      const result = validateOmm(raw, response.fetchedAtMs);
      if (result.ok) valid.push({ value: result.value, raw });
      else rejects.push({ reject: result.reject, raw });
    }

    const counts = await db.transaction().execute(async (tx) => {
      const inserted = await insertElementSets(tx, CELESTRAK, runId, valid);
      await insertRejects(tx, CELESTRAK, runId, rejects);
      const noradIds = [...new Set(valid.map((v) => v.value.noradId))];
      if (g.keepHistory && noradIds.length > 0) {
        await tx
          .insertInto('tracked_objects')
          .values(noradIds.map((norad_id) => ({ norad_id, reason: `${CELESTRAK} ${request}` })))
          .onConflict((oc) => oc.column('norad_id').doNothing())
          .execute();
      }
      const pruned = await pruneUntracked(tx, CELESTRAK, noradIds);
      const final = {
        fetched: records.length,
        inserted,
        rejected: rejects.length,
        pruned,
      };
      await tx
        .updateTable('ingestion_runs')
        .set({
          ...final,
          status: 'ok',
          finished_at: nowIso(),
          fetched_at: new Date(response.fetchedAtMs).toISOString(),
          from_cache: response.fromCache,
          http_status: response.httpStatus,
        })
        .where('id', '=', runId)
        .execute();
      return final;
    });

    log.info({ runId, request, fromCache: response.fromCache, ...counts }, 'Ingestion run finished');
    return { runId, request, status: 'ok', ...counts };
  } catch (error) {
    const stopped = error instanceof SourceStopError;
    const message = error instanceof Error ? error.message : String(error);
    await db
      .updateTable('ingestion_runs')
      .set({
        status: stopped ? 'stopped' : 'error',
        finished_at: nowIso(),
        http_status: stopped ? error.httpStatus : null,
        error: message,
      })
      .where('id', '=', runId)
      .execute();
    log.error({ runId, request, err: error }, stopped ? 'Source asked us to stop' : 'Ingestion run failed');
    return { runId, status: stopped ? 'stopped' : 'error', ...empty };
  }
}

/** A source is halted when its latest run that was attempted (not skipped) was stopped. */
export async function activeHalt(
  db: Db,
  source: string,
): Promise<{ id: string; error: string | null } | null> {
  const latest = await db
    .selectFrom('ingestion_runs')
    .select(['id', 'status', 'error'])
    .where('source', '=', source)
    .where('status', '!=', 'skipped')
    .orderBy('id', 'desc')
    .limit(1)
    .executeTakeFirst();
  return latest?.status === 'stopped' ? { id: latest.id, error: latest.error } : null;
}

function nowIso(): string {
  return new Date().toISOString();
}
