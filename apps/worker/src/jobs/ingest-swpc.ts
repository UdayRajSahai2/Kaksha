/**
 * Ingests NOAA SWPC Kp and F10.7 into space_weather (spec ING-07). One run per product,
 * recorded in ingestion_runs. Idempotent on (index, time_tag); a re-published value replaces
 * the stored one, since SWPC revises recent Kp.
 *
 * Halt: as for CelesTrak, a stopped run (403, 404, 5xx, ...) skips later SWPC runs until a
 * human runs `pnpm ingest --resume`.
 */

import type { Db } from '../db/connection.ts';
import type { Logger } from '../env.ts';
import { type PoliteClient, SourceStopError } from '../sources/http.ts';
import { fetchProduct, parseProduct, SWPC, SWPC_PRODUCTS, type SwpcProduct } from '../sources/swpc.ts';
import { activeHalt } from './ingest-celestrak.ts';

export type SwpcSummary = {
  readonly request: string;
  readonly status: 'ok' | 'skipped' | 'stopped' | 'error';
  readonly fetched: number;
};

export async function ingestSwpc(
  deps: { readonly db: Db; readonly client: PoliteClient; readonly log: Logger },
  options: { readonly resume: boolean },
): Promise<SwpcSummary[]> {
  const out: SwpcSummary[] = [];
  let resume = options.resume;
  for (const product of SWPC_PRODUCTS) {
    out.push(await ingestProduct(deps, product, resume));
    resume = false;
  }
  return out;
}

async function ingestProduct(
  { db, client, log }: { readonly db: Db; readonly client: PoliteClient; readonly log: Logger },
  product: SwpcProduct,
  resume: boolean,
): Promise<SwpcSummary> {
  const { request } = product;
  const halt = resume ? null : await activeHalt(db, SWPC);
  if (halt !== null) {
    const error = `Skipped: run ${halt.id} was stopped (${halt.error ?? 'no detail'}). Check, then run pnpm ingest --resume.`;
    await db
      .insertInto('ingestion_runs')
      .values({ source: SWPC, request, status: 'skipped', finished_at: new Date().toISOString(), error })
      .execute();
    log.warn({ request }, error);
    return { request, status: 'skipped', fetched: 0 };
  }

  const { id: runId } = await db
    .insertInto('ingestion_runs')
    .values({ source: SWPC, request, status: 'running' })
    .returning('id')
    .executeTakeFirstOrThrow();
  try {
    const response = await fetchProduct(client, product);
    const values = parseProduct(request, response.body);
    await db.transaction().execute(async (tx) => {
      if (values.length > 0) {
        await tx
          .insertInto('space_weather')
          .values(
            values.map((v) => ({
              index_name: request,
              time_tag: v.timeTag,
              value: v.value,
              ingestion_run_id: runId,
            })),
          )
          .onConflict((oc) =>
            oc.columns(['index_name', 'time_tag']).doUpdateSet((eb) => ({
              value: eb.ref('excluded.value'),
              ingestion_run_id: eb.ref('excluded.ingestion_run_id'),
            })),
          )
          .execute();
      }
      await tx
        .updateTable('ingestion_runs')
        .set({
          status: 'ok',
          finished_at: new Date().toISOString(),
          fetched_at: new Date(response.fetchedAtMs).toISOString(),
          from_cache: response.fromCache,
          http_status: response.httpStatus,
          fetched: values.length,
          inserted: values.length,
        })
        .where('id', '=', runId)
        .execute();
    });
    log.info({ runId, request, fromCache: response.fromCache, fetched: values.length }, 'SWPC run finished');
    return { request, status: 'ok', fetched: values.length };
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
    log.error({ runId, request, err: error }, stopped ? 'SWPC asked us to stop' : 'SWPC run failed');
    return { request, status: stopped ? 'stopped' : 'error', fetched: 0 };
  }
}
