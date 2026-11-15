/**
 * LOCAL ONLY (spec ING-08): the latest Space-Track GP catalogue, so screening sees debris and
 * rocket bodies that CelesTrak's groups leave out, and the public CDMs that screening is
 * compared with (spec CONJ-06). One login, two requests, at most every 8 hours.
 *
 * Catalogue rows go into element_sets under source 'spacetrack'; for objects that keep no
 * history only the newest is kept. CDMs go into the local-only cdms table.
 */
import { z } from 'zod';
import type { Db } from '../db/connection.ts';
import type { Logger } from '../env.ts';
import { type PoliteClient, type SourceResponse, SourceStopError } from '../sources/http.ts';
import {
  fetchLatestCatalogue,
  fetchPublicCdms,
  login,
  logout,
  normaliseRecord,
  SPACETRACK,
  type SpacetrackCredentials,
} from '../sources/spacetrack.ts';
import { insertElementSets, insertRejects, pruneUntracked } from './store-elements.ts';
import { type Rejected, type ValidElementSet, validateOmm } from './validate-omm.ts';

/** "YYYY-MM-DD HH:MM:SS[.ffffff]" in UTC, as Space-Track prints datetimes. */
const SpaceTrackTime = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}[ T]\d{2}:\d{2}:\d{2}(\.\d+)?$/)
  .transform((t) => `${t.replace(' ', 'T')}Z`);
const NumberLike = z.union([
  z.number(),
  z
    .string()
    .regex(/^[-+]?\d+(\.\d+)?([eE][-+]?\d+)?$/)
    .transform(Number),
]);

export const CdmRecord = z.object({
  CDM_ID: NumberLike,
  CREATED: SpaceTrackTime.nullable(),
  EMERGENCY_REPORTABLE: z.enum(['Y', 'N']).nullable(),
  TCA: SpaceTrackTime,
  MIN_RNG: NumberLike.nullable(),
  PC: NumberLike.nullable(),
  SAT_1_ID: NumberLike,
  SAT_1_NAME: z.string().nullable(),
  SAT1_OBJECT_TYPE: z.string().nullable(),
  SAT_2_ID: NumberLike,
  SAT_2_NAME: z.string().nullable(),
  SAT2_OBJECT_TYPE: z.string().nullable(),
});

export type SnapshotSummary = {
  readonly catalogue: number;
  readonly catalogueInserted: number;
  readonly cdms: number;
  readonly stopped: boolean;
};

type Deps = {
  readonly db: Db;
  readonly client: PoliteClient;
  readonly log: Logger;
  readonly credentials: SpacetrackCredentials;
};

export async function ingestSpacetrackSnapshot(deps: Deps): Promise<SnapshotSummary> {
  const { db, client, log } = deps;
  const cookie = await login(client, deps.credentials);
  try {
    const catalogue = await run(db, log, 'gp latest catalogue', async (runId) => {
      const response = await fetchLatestCatalogue(client, cookie);
      const json: unknown = JSON.parse(response.body);
      if (!Array.isArray(json)) throw new Error('Response JSON is not an array of OMM records');
      const valid: { value: ValidElementSet; raw: unknown }[] = [];
      const rejects: { reject: Rejected; raw: unknown }[] = [];
      for (const raw of json) {
        const result = validateOmm(normaliseRecord(raw), response.fetchedAtMs);
        if (result.ok) valid.push({ value: result.value, raw });
        else rejects.push({ reject: result.reject, raw });
      }
      const inserted = await db.transaction().execute(async (tx) => {
        const n = await insertElementSets(tx, SPACETRACK, runId, valid);
        await insertRejects(tx, SPACETRACK, runId, rejects);
        await pruneUntracked(tx, SPACETRACK, [...new Set(valid.map((v) => v.value.noradId))]);
        return n;
      });
      return { response, fetched: json.length, inserted, rejected: rejects.length };
    });
    if (catalogue === null) return { catalogue: 0, catalogueInserted: 0, cdms: 0, stopped: true };

    const cdms = await run(db, log, 'cdm_public', async (runId) => {
      const response = await fetchPublicCdms(client, cookie);
      const rows = parseCdms(response.body).map(({ r, raw }) => ({
        cdm_id: String(r.CDM_ID),
        created: r.CREATED,
        tca: r.TCA,
        min_rng_m: r.MIN_RNG,
        pc: r.PC,
        emergency_reportable: r.EMERGENCY_REPORTABLE === null ? null : r.EMERGENCY_REPORTABLE === 'Y',
        sat_1_id: r.SAT_1_ID,
        sat_1_name: r.SAT_1_NAME,
        sat_1_object_type: r.SAT1_OBJECT_TYPE,
        sat_2_id: r.SAT_2_ID,
        sat_2_name: r.SAT_2_NAME,
        sat_2_object_type: r.SAT2_OBJECT_TYPE,
        raw: JSON.stringify(raw),
        ingestion_run_id: runId,
      }));
      for (let i = 0; i < rows.length; i += 1000) {
        await db
          .insertInto('cdms')
          .values(rows.slice(i, i + 1000))
          .onConflict((oc) => oc.column('cdm_id').doNothing())
          .execute();
      }
      return { response, fetched: rows.length, inserted: rows.length, rejected: 0 };
    });
    return {
      catalogue: catalogue.fetched,
      catalogueInserted: catalogue.inserted,
      cdms: cdms?.fetched ?? 0,
      stopped: cdms === null,
    };
  } finally {
    await logout(client, cookie).catch((err: unknown) => log.warn({ err }, 'Space-Track logout failed'));
  }
}

/** Parses a cdm_public body; throws on any record that does not match the model definition. */
export function parseCdms(body: string): { r: z.infer<typeof CdmRecord>; raw: unknown }[] {
  const records = z.array(z.unknown()).parse(JSON.parse(body));
  return records.map((raw) => ({ r: CdmRecord.parse(raw), raw }));
}

type RunResult = {
  readonly response: SourceResponse;
  readonly fetched: number;
  readonly inserted: number;
  readonly rejected: number;
};

/** One recorded ingestion run; null if it failed (recorded and logged, not thrown). */
async function run(db: Db, log: Logger, request: string, body: (runId: string) => Promise<RunResult>) {
  const { id: runId } = await db
    .insertInto('ingestion_runs')
    .values({ source: SPACETRACK, request, status: 'running' })
    .returning('id')
    .executeTakeFirstOrThrow();
  try {
    const r = await body(runId);
    await db
      .updateTable('ingestion_runs')
      .set({
        status: 'ok',
        finished_at: new Date().toISOString(),
        fetched_at: new Date(r.response.fetchedAtMs).toISOString(),
        from_cache: r.response.fromCache,
        http_status: r.response.httpStatus,
        fetched: r.fetched,
        inserted: r.inserted,
        rejected: r.rejected,
      })
      .where('id', '=', runId)
      .execute();
    log.info({ runId, request, fetched: r.fetched, inserted: r.inserted }, 'Space-Track run finished');
    return { fetched: r.fetched, inserted: r.inserted };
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
      { runId, request, err: error },
      stopped ? 'Space-Track asked us to stop' : 'Space-Track run failed',
    );
    return null;
  }
}
