/**
 * Deep-space spacecraft from JPL Horizons (spec BEY-02): a year either side of today at one-day
 * steps, one request per spacecraft, one at a time. Stored in 30-day chunks that replace the
 * previous fetch. A spacecraft Horizons cannot give for the whole window (an error) is
 * recorded and skipped; a 403, 404 or 5xx stops the run, as for every source.
 */
import { type JulianDateTdb, utcMsFromTdbJulianDate } from '@kaksha/astro';
import type { Db } from '../db/connection.ts';
import type { Logger } from '../env.ts';
import {
  fetchVectors,
  HORIZONS,
  HORIZONS_SPACECRAFT,
  lastEphemerisDay,
  type ParsedVectors,
  parseVectors,
} from '../sources/horizons.ts';
import { type PoliteClient, SourceStopError } from '../sources/http.ts';

const DAY_MS = 86_400_000;
export const HORIZONS_WINDOW_DAYS = 365;
export const CHUNK_DAYS = 30;

export type HorizonsSummary = { readonly stored: number; readonly failed: number; readonly stopped: boolean };

export async function ingestHorizons(
  deps: { readonly db: Db; readonly client: PoliteClient; readonly log: Logger },
  nowMs: number,
  spacecraft = HORIZONS_SPACECRAFT,
): Promise<HorizonsSummary> {
  const { db, client, log } = deps;
  const today = Math.floor(nowMs / DAY_MS) * DAY_MS;
  const date = (ms: number) => new Date(ms).toISOString().slice(0, 10);
  const start = date(today - HORIZONS_WINDOW_DAYS * DAY_MS);
  const stop = date(today + HORIZONS_WINDOW_DAYS * DAY_MS);
  let stored = 0;
  let failed = 0;
  for (const craft of spacecraft) {
    const request = `vectors ${craft.id} ${start}..${stop}`;
    const { id: runId } = await db
      .insertInto('ingestion_runs')
      .values({ source: HORIZONS, request, status: 'running' })
      .returning('id')
      .executeTakeFirstOrThrow();
    try {
      let response = await fetchVectors(client, craft.id, start, stop);
      let parsed: ParsedVectors;
      try {
        parsed = parseVectors(response.body);
      } catch (error) {
        // A prediction that ends inside the window: ask once more, up to where it ends.
        const end = error instanceof Error ? lastEphemerisDay(error.message) : null;
        if (end === null || end <= start || end >= stop) throw error;
        log.warn(
          { runId, spacecraft: craft.name, end },
          'Horizons prediction ends early; asking up to its end',
        );
        await db
          .updateTable('ingestion_runs')
          .set({ request: `vectors ${craft.id} ${start}..${end}` })
          .where('id', '=', runId)
          .execute();
        response = await fetchVectors(client, craft.id, start, end);
        parsed = parseVectors(response.body);
      }
      if (!parsed.targetName.includes(craft.expect)) {
        throw new Error(`Horizons ID ${craft.id} is "${parsed.targetName}", expected ${craft.expect}`);
      }
      const samples = parsed.rows.map((r) => ({
        ...r,
        tMs: utcMsFromTdbJulianDate(r.jdTdb as JulianDateTdb),
      }));
      const fetchedAt = new Date(response.fetchedAtMs).toISOString();
      const chunks: (typeof samples)[] = [];
      for (const s of samples) {
        const k = Math.floor((s.tMs - today) / (CHUNK_DAYS * DAY_MS));
        const last = chunks.at(-1);
        if (last !== undefined && Math.floor(((last[0]?.tMs ?? 0) - today) / (CHUNK_DAYS * DAY_MS)) === k)
          last.push(s);
        else chunks.push([s]);
      }
      await db.transaction().execute(async (tx) => {
        await tx.deleteFrom('spacecraft_ephemerides').where('spacecraft_id', '=', craft.id).execute();
        for (const c of chunks) {
          await tx
            .insertInto('spacecraft_ephemerides')
            .values({
              spacecraft_id: craft.id,
              name: craft.name,
              chunk_start: new Date(c[0]?.tMs ?? 0).toISOString(),
              chunk_end: new Date(c.at(-1)?.tMs ?? 0).toISOString(),
              epochs_ms: c.map((s) => s.tMs),
              pos_km: c.flatMap((s) => [...s.posKm]),
              vel_km_s: c.flatMap((s) => [...s.velKmS]),
              fetched_at: fetchedAt,
              target_name: parsed.targetName,
              api_version: parsed.apiVersion,
              ingestion_run_id: runId,
            })
            .execute();
        }
        await tx
          .updateTable('ingestion_runs')
          .set({
            status: 'ok',
            finished_at: new Date().toISOString(),
            fetched_at: fetchedAt,
            from_cache: response.fromCache,
            http_status: response.httpStatus,
            fetched: samples.length,
            inserted: samples.length,
          })
          .where('id', '=', runId)
          .execute();
      });
      stored++;
      log.info(
        { runId, spacecraft: craft.name, samples: samples.length, fromCache: response.fromCache },
        'Horizons run finished',
      );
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
      log.error(
        { runId, spacecraft: craft.name, err: error },
        stopped ? 'Horizons asked us to stop' : 'Horizons run failed',
      );
      if (stopped) return { stored, failed: failed + 1, stopped: true };
      failed++;
    }
  }
  return { stored, failed, stopped: false };
}
