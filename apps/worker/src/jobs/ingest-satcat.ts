/**
 * Ingests CelesTrak SATCAT into `satcat` (spec MAP-01). One run, recorded in ingestion_runs
 * as source 'celestrak', request 'SATCAT'. The table always matches the latest download:
 * rows are upserted and objects no longer in the file are removed, in one transaction.
 *
 * Halt: SATCAT shares CelesTrak's halt. A stopped run (any non-200 answer, usage policy)
 * skips later CelesTrak runs, GP data included, until a human runs `pnpm ingest --resume`.
 */
import type { Db } from '../db/connection.ts';
import type { Logger } from '../env.ts';
import { CELESTRAK } from '../sources/celestrak.ts';
import { type PoliteClient, SourceStopError } from '../sources/http.ts';
import { fetchSatcat, parseSatcat, SATCAT_REQUEST } from '../sources/satcat.ts';
import { activeHalt } from './ingest-celestrak.ts';

/** 17 columns a row: 2,000 rows stay well inside Postgres's 65,535 bind parameters. */
const CHUNK_ROWS = 2000;

export type SatcatSummary = {
  readonly status: 'ok' | 'skipped' | 'stopped' | 'error';
  readonly fetched: number;
  readonly rejected: number;
};

export async function ingestSatcat(
  { db, client, log }: { readonly db: Db; readonly client: PoliteClient; readonly log: Logger },
  options: { readonly resume: boolean },
): Promise<SatcatSummary> {
  const halt = options.resume ? null : await activeHalt(db, CELESTRAK);
  if (halt !== null) {
    const error = `Skipped: run ${halt.id} was stopped (${halt.error ?? 'no detail'}). Check, then run pnpm ingest --resume.`;
    await db
      .insertInto('ingestion_runs')
      .values({
        source: CELESTRAK,
        request: SATCAT_REQUEST,
        status: 'skipped',
        finished_at: new Date().toISOString(),
        error,
      })
      .execute();
    log.warn({ request: SATCAT_REQUEST }, error);
    return { status: 'skipped', fetched: 0, rejected: 0 };
  }

  const { id: runId } = await db
    .insertInto('ingestion_runs')
    .values({ source: CELESTRAK, request: SATCAT_REQUEST, status: 'running' })
    .returning('id')
    .executeTakeFirstOrThrow();
  try {
    const response = await fetchSatcat(client);
    const { rows, rejected } = parseSatcat(response.body);
    await db.transaction().execute(async (tx) => {
      for (let i = 0; i < rows.length; i += CHUNK_ROWS) {
        await tx
          .insertInto('satcat')
          .values(rows.slice(i, i + CHUNK_ROWS).map((r) => ({ ...r, ingestion_run_id: runId })))
          .onConflict((oc) =>
            oc.column('norad_id').doUpdateSet((eb) => ({
              object_name: eb.ref('excluded.object_name'),
              object_id: eb.ref('excluded.object_id'),
              object_type: eb.ref('excluded.object_type'),
              ops_status_code: eb.ref('excluded.ops_status_code'),
              owner: eb.ref('excluded.owner'),
              launch_date: eb.ref('excluded.launch_date'),
              launch_site: eb.ref('excluded.launch_site'),
              decay_date: eb.ref('excluded.decay_date'),
              period_min: eb.ref('excluded.period_min'),
              inclination_deg: eb.ref('excluded.inclination_deg'),
              apogee_km: eb.ref('excluded.apogee_km'),
              perigee_km: eb.ref('excluded.perigee_km'),
              rcs_m2: eb.ref('excluded.rcs_m2'),
              data_status_code: eb.ref('excluded.data_status_code'),
              orbit_center: eb.ref('excluded.orbit_center'),
              orbit_type: eb.ref('excluded.orbit_type'),
              ingestion_run_id: eb.ref('excluded.ingestion_run_id'),
            })),
          )
          .execute();
      }
      await tx.deleteFrom('satcat').where('ingestion_run_id', '<>', runId).execute();
      await tx
        .updateTable('ingestion_runs')
        .set({
          status: 'ok',
          finished_at: new Date().toISOString(),
          fetched_at: new Date(response.fetchedAtMs).toISOString(),
          from_cache: response.fromCache,
          http_status: response.httpStatus,
          fetched: rows.length + rejected.length,
          inserted: rows.length,
          rejected: rejected.length,
        })
        .where('id', '=', runId)
        .execute();
    });
    if (rejected.length > 0) log.warn({ runId, rejected: rejected.slice(0, 5) }, 'SATCAT rows rejected');
    log.info(
      { runId, fromCache: response.fromCache, stored: rows.length, rejected: rejected.length },
      'SATCAT run finished',
    );
    return { status: 'ok', fetched: rows.length, rejected: rejected.length };
  } catch (error) {
    const stopped = error instanceof SourceStopError;
    await db
      .updateTable('ingestion_runs')
      .set({
        status: stopped ? 'stopped' : 'error',
        finished_at: new Date().toISOString(),
        http_status: stopped ? error.httpStatus : null,
        error: error instanceof Error ? error.message.slice(0, 500) : String(error),
      })
      .where('id', '=', runId)
      .execute();
    log.error({ runId, err: error }, stopped ? 'CelesTrak asked us to stop (SATCAT)' : 'SATCAT run failed');
    return { status: stopped ? 'stopped' : 'error', fetched: 0, rejected: 0 };
  }
}
