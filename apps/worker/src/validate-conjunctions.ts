/**
 * `pnpm validate:conjunctions [--day YYYY-MM-DD]`: does screening find the public CDM events
 * of a test day (spec week 12 "screening finds known CDM events for a test day", CONJ-06)?
 * LOCAL ONLY: CDMs and the full catalogue come from Space-Track (`pnpm spacetrack:snapshot`);
 * only the printed summary is published (docs/validation/conjunctions-cdm.md).
 *
 * Method, fixed before the first run:
 * - Test day: the first full UTC day after the latest catalogue download (or --day).
 * - Events: CDMs with TCA in that day; several CDMs for the same pair within 60 s of TCA are
 *   one event, described by the most recently created CDM.
 * - For each event, screen SAT_1 against the whole latest catalogue over TCA +-30 min with a
 *   10 km threshold and a 60 s step. Found: SAT_2 is listed with |TCA difference| <= 300 s.
 * - Compared: TCA difference, Kaksha's miss distance against MIN_RNG (read as metres).
 */
import { parseArgs } from 'node:util';
import { DEFAULT_SCREEN_STEP_S, quantile, screen } from '@kaksha/astro';
import { sql } from 'kysely';
import { createDb } from './db/connection.ts';
import { loadEnv } from './env.ts';
import { loadCatalogue } from './jobs/screen-conjunctions.ts';

/** The report goes to stdout as Markdown, for docs/validation. */
const out = (line = '') => process.stdout.write(`${line}\n`);
const DAY_MS = 86_400_000;
const WINDOW_MS = 30 * 60_000;
const THRESHOLD_KM = 10;
const FOUND_WITHIN_MS = 300_000;
const SAME_EVENT_MS = 60_000;

const { values } = parseArgs({ options: { day: { type: 'string' } } });
const env = loadEnv();
const db = createDb(env.DATABASE_URL);
try {
  const lastCatalogue = await db
    .selectFrom('ingestion_runs')
    .select(sql<string>`to_char(fetched_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"')`.as('t'))
    .where('source', '=', 'spacetrack')
    .where('request', '=', 'gp latest catalogue')
    .where('status', '=', 'ok')
    .orderBy('id', 'desc')
    .executeTakeFirst();
  if (lastCatalogue === undefined)
    throw new Error('No Space-Track catalogue yet: run pnpm spacetrack:snapshot');
  const dayStart =
    values.day === undefined
      ? Math.ceil(Date.parse(lastCatalogue.t) / DAY_MS) * DAY_MS
      : Date.parse(`${values.day}T00:00:00Z`);

  const rows = await db
    .selectFrom('cdms')
    .select([
      'cdm_id',
      'sat_1_id',
      'sat_2_id',
      'sat_1_name',
      'sat_2_name',
      'sat_2_object_type',
      'min_rng_m',
      'pc',
    ])
    .select(sql<string>`to_char(tca AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"')`.as('tca_text'))
    .select(
      sql<string>`coalesce(to_char(created AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'), '')`.as(
        'created_text',
      ),
    )
    .where('tca', '>=', new Date(dayStart))
    .where('tca', '<', new Date(dayStart + DAY_MS))
    .orderBy('created', 'desc')
    .execute();
  type Event = (typeof rows)[number] & { tcaMs: number; cdms: number };
  const events: Event[] = [];
  for (const r of rows) {
    const tcaMs = Date.parse(r.tca_text);
    const same = events.find(
      (e) =>
        e.sat_1_id === r.sat_1_id && e.sat_2_id === r.sat_2_id && Math.abs(e.tcaMs - tcaMs) <= SAME_EVENT_MS,
    );
    if (same) same.cdms++;
    else events.push({ ...r, tcaMs, cdms: 1 });
  }

  const catalogue = await loadCatalogue(db);
  const byId = new Map(catalogue.map((c, i) => [c.noradId, i]));
  const results: { e: Event; status: string; dtS?: number; missKm?: number; ageDays?: number }[] = [];
  for (const e of events.sort((a, b) => a.tcaMs - b.tcaMs)) {
    const i1 = byId.get(e.sat_1_id);
    const i2 = byId.get(e.sat_2_id);
    if (i1 === undefined || i2 === undefined) {
      results.push({ e, status: i1 === undefined ? 'SAT_1 not in catalogue' : 'SAT_2 not in catalogue' });
      continue;
    }
    const primary = catalogue[i1];
    if (primary === undefined) continue;
    const found = screen(
      primary.satellite,
      catalogue.map((c) => c.satellite),
      {
        fromMs: e.tcaMs - WINDOW_MS,
        toMs: e.tcaMs + WINDOW_MS,
        thresholdKm: THRESHOLD_KM,
        stepS: DEFAULT_SCREEN_STEP_S,
      },
    ).filter((c) => c.candidateIndex === i2);
    const best = found.sort((a, b) => Math.abs(a.tcaMs - e.tcaMs) - Math.abs(b.tcaMs - e.tcaMs))[0];
    const secondary = catalogue[i2];
    const ageDays =
      secondary === undefined
        ? undefined
        : (e.tcaMs - Math.min(Date.parse(primary.epochIso), Date.parse(secondary.epochIso))) / DAY_MS;
    if (best === undefined || Math.abs(best.tcaMs - e.tcaMs) > FOUND_WITHIN_MS) {
      results.push({ e, status: 'not found', ...(ageDays !== undefined && { ageDays }) });
    } else {
      results.push({
        e,
        status: 'found',
        dtS: (best.tcaMs - e.tcaMs) / 1000,
        missKm: best.missKm,
        ...(ageDays !== undefined && { ageDays }),
      });
    }
  }

  const day = new Date(dayStart).toISOString().slice(0, 10);
  const found = results.filter((r) => r.status === 'found');
  const screenable = results.filter((r) => r.status === 'found' || r.status === 'not found');
  out(`Test day ${day} (UTC). Catalogue downloaded ${lastCatalogue.t}; ${catalogue.length} objects.\n`);
  out(`CDMs with TCA that day: ${rows.length}; events after merging updates: ${events.length}.\n`);
  out('| Outcome | Events |');
  out('| --- | --- |');
  for (const s of ['found', 'not found', 'SAT_1 not in catalogue', 'SAT_2 not in catalogue']) {
    out(`| ${s} | ${results.filter((r) => r.status === s).length} |`);
  }
  out(`\nFound ${found.length} of ${screenable.length} screenable events.\n`);
  const abs = (x: number[]) => x.map(Math.abs);
  const dt = abs(found.map((r) => r.dtS ?? 0));
  const ratio = found
    .filter((r) => (r.e.min_rng_m ?? 0) > 0)
    .map((r) => ((r.missKm ?? 0) * 1000) / (r.e.min_rng_m ?? 1));
  const missDiff = abs(found.map((r) => (r.missKm ?? 0) - (r.e.min_rng_m ?? 0) / 1000));
  const q = (x: number[], p: number) => quantile(x, p).toFixed(2);
  out('| Comparison (found events) | Median | 90th percentile | Max |');
  out('| --- | --- | --- | --- |');
  out(`| TCA difference, s | ${q(dt, 0.5)} | ${q(dt, 0.9)} | ${q(dt, 1)} |`);
  out(
    `| Miss distance difference, km (MIN_RNG as metres) | ${q(missDiff, 0.5)} | ${q(missDiff, 0.9)} | ${q(missDiff, 1)} |`,
  );
  out(`| Kaksha miss (m) / MIN_RNG | ${q(ratio, 0.5)} | ${q(ratio, 0.9)} | ${q(ratio, 1)} |`);
  out(
    `| Element age at TCA, days (older of the pair) | ${q(
      found.map((r) => r.ageDays ?? 0),
      0.5,
    )} | ${q(
      found.map((r) => r.ageDays ?? 0),
      0.9,
    )} | ${q(
      found.map((r) => r.ageDays ?? 0),
      1,
    )} |`,
  );
  out('\nNot found:\n');
  for (const r of results.filter((x) => x.status !== 'found')) {
    out(
      `- ${r.e.sat_1_id} ${r.e.sat_1_name ?? ''} / ${r.e.sat_2_id} ${r.e.sat_2_name ?? ''} (${r.e.sat_2_object_type ?? '?'}), TCA ${r.e.tca_text}, MIN_RNG ${r.e.min_rng_m ?? '?'}: ${r.status}${r.ageDays === undefined ? '' : `, element age ${r.ageDays.toFixed(1)} d`}`,
    );
  }
} finally {
  await db.destroy();
}
