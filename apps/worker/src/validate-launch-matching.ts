/**
 * `pnpm validate:launch-matching`: measures the launch-to-object matcher (spec MAP-04) on
 * past launches and prints the report for docs/validation/launch-matching.md.
 *
 * Method, fixed before the first run:
 * - Launches: every orbital launch LL2 lists with NET in [WINDOW_FROM, WINDOW_TO), read
 *   through the polite client (a page of 100 a request, under Kaksha's LL2 budget). The window
 *   ends a month before the run, so CelesTrak has had time to catalogue the objects.
 * - Groups: the current SATCAT launch groups, a day beyond each end of the window.
 * - Reference: LL2's own launch_designator. The matcher never reads it. Launches without one
 *   are counted but not scored.
 * - Precision: of the matches whose launch has a reference, the share that agree, by
 *   confidence, with a Wilson 95 % interval. Recall: of the launches whose reference group is
 *   in SATCAT, the share matched to it.
 */

import { join } from 'node:path';
import { FLOWN_STATUS_IDS, LAUNCH_STATUS } from '@kaksha/shared';
import { createDb } from './db/connection.ts';
import { loadEnv, log, REPO_ROOT } from './env.ts';
import { countedLl2Request } from './jobs/ingest-ll2.ts';
import {
  loadLaunchGroups,
  MATCHER_VERSION,
  type MatchInput,
  matchLaunches,
  siteCodes,
} from './jobs/match-launches.ts';
import { fetchWindow, type LaunchRow, ll2Client, parseLaunches, windowRequest } from './sources/ll2.ts';

const WINDOW_FROM = '2026-01-01';
const WINDOW_TO = '2026-10-22';
const PAGE = 100;

const out = (line = '') => process.stdout.write(`${line}\n`);
const pct = (x: number) => `${(100 * x).toFixed(1)} %`;

/** Wilson score interval for k successes in n trials, 95 %. */
function wilson(k: number, n: number): [number, number] {
  if (n === 0) return [0, 1];
  const z = 1.959964;
  const p = k / n;
  const centre = (p + (z * z) / (2 * n)) / (1 + (z * z) / n);
  const half = (z * Math.sqrt((p * (1 - p)) / n + (z * z) / (4 * n * n))) / (1 + (z * z) / n);
  return [Math.max(0, centre - half), Math.min(1, centre + half)];
}

const env = loadEnv();
const db = createDb(env.DATABASE_URL);
const client = ll2Client({ cacheDir: join(REPO_ROOT, 'data', 'raw'), contact: env.KAKSHA_CONTACT });
try {
  const launches: LaunchRow[] = [];
  let rejected = 0;
  for (let page = 0; ; page++) {
    const response = await countedLl2Request(
      db,
      log,
      windowRequest(WINDOW_FROM, WINDOW_TO, page).cacheKey,
      () => fetchWindow(client, WINDOW_FROM, WINDOW_TO, page),
    );
    if (response === null)
      throw new Error(`LL2 page ${page} was not fetched (budget, halt or error; see the log)`);
    const parsed = parseLaunches(response.body);
    launches.push(...parsed.rows);
    rejected += parsed.rejected.length;
    if ((page + 1) * PAGE >= parsed.count) break;
  }

  const flown = launches.filter((l) => (FLOWN_STATUS_IDS as readonly number[]).includes(l.status_id));
  const code = await siteCodes(db);
  const inputs: MatchInput[] = flown.map((l) => ({
    id: l.id,
    netMs: Date.parse(l.net),
    siteCode: code(l.ll2_location_id, l.ll2_pad_id),
    failed: l.status_id === LAUNCH_STATUS.failure,
  }));
  const groups = await loadLaunchGroups(db, '2025-12-31', '2026-10-22');
  const inSatcat = new Set(groups.map((g) => g.designator));
  const results = matchLaunches(inputs, groups);
  const byId = new Map(flown.map((l) => [l.id, l]));

  const satcatRun = await db
    .selectFrom('ingestion_runs')
    .select('fetched_at')
    .where('request', '=', 'SATCAT')
    .where('status', '=', 'ok')
    .orderBy('id', 'desc')
    .executeTakeFirst();

  out(
    `Matcher ${MATCHER_VERSION}; LL2 launches with NET in [${WINDOW_FROM}, ${WINDOW_TO}) UTC; SATCAT downloaded ${satcatRun?.fetched_at?.toISOString() ?? 'unknown'}.`,
  );
  out();
  out(`- Launches listed: ${launches.length} (rejected by the parser: ${rejected}); flown: ${flown.length}`);
  out(`- With an LL2 designator: ${flown.filter((l) => l.ll2_designator !== null).length}`);
  out(
    `- Whose LL2 designator is a SATCAT group: ${flown.filter((l) => l.ll2_designator !== null && inSatcat.has(l.ll2_designator)).length}`,
  );
  out(`- Launches without a SATCAT site code: ${inputs.filter((l) => l.siteCode === null).length}`);
  out();
  out('| Confidence | Matches | Scored | Agree | Precision | 95 % interval |');
  out('| --- | ---: | ---: | ---: | ---: | --- |');
  const wrong: string[] = [];
  let allScored = 0;
  let allAgree = 0;
  for (const level of ['high', 'medium', 'low'] as const) {
    const matches = results.filter((r) => r.outcome === 'matched' && r.confidence === level);
    let scored = 0;
    let agree = 0;
    for (const m of matches) {
      const l = byId.get(m.launchId);
      if (l?.ll2_designator == null) continue;
      scored++;
      if (l.ll2_designator === m.designator) agree++;
      else
        wrong.push(
          `| ${l.net.slice(0, 16)}Z | ${l.name} | ${m.designator} (${m.method}) | ${l.ll2_designator} |`,
        );
    }
    allScored += scored;
    allAgree += agree;
    const [lo, hi] = wilson(agree, scored);
    out(
      `| ${level} | ${matches.length} | ${scored} | ${agree} | ${scored ? pct(agree / scored) : '—'} | ${pct(lo)} to ${pct(hi)} |`,
    );
  }
  const [lo, hi] = wilson(allAgree, allScored);
  out(
    `| all | ${results.filter((r) => r.outcome === 'matched').length} | ${allScored} | ${allAgree} | ${allScored ? pct(allAgree / allScored) : '—'} | ${pct(lo)} to ${pct(hi)} |`,
  );
  out();

  const reachable = flown.filter((l) => l.ll2_designator !== null && inSatcat.has(l.ll2_designator));
  const found = reachable.filter(
    (l) => results.find((r) => r.launchId === l.id)?.designator === l.ll2_designator,
  );
  const [rlo, rhi] = wilson(found.length, reachable.length);
  out(
    `Recall: ${found.length} of ${reachable.length} launches whose LL2 designator is a SATCAT group were matched to it (${pct(found.length / Math.max(1, reachable.length))}, 95 % interval ${pct(rlo)} to ${pct(rhi)}).`,
  );
  out();
  const outcomes = new Map<string, number>();
  for (const r of results) outcomes.set(r.outcome, (outcomes.get(r.outcome) ?? 0) + 1);
  out(`Outcomes: ${[...outcomes].map(([k, v]) => `${k} ${v}`).join(', ')}.`);
  out();
  out('Medium and low matches, and launches without a site code:');
  out();
  out('| NET | Launch | Site code | Kaksha | LL2 |');
  out('| --- | --- | --- | --- | --- |');
  for (const r of results) {
    const l = byId.get(r.launchId);
    const site = l === undefined ? null : code(l.ll2_location_id, l.ll2_pad_id);
    if (l === undefined || (r.confidence !== 'medium' && r.confidence !== 'low' && site !== null)) continue;
    out(
      `| ${l.net.slice(0, 16)}Z | ${l.name} | ${site ?? '—'} | ${r.outcome} ${r.designator ?? ''} ${r.confidence ?? ''} ${r.method ?? ''} | ${l.ll2_designator ?? '—'} |`,
    );
  }
  out();
  out('Not found, with no LL2 designator either:');
  out();
  for (const r of results) {
    const l = byId.get(r.launchId);
    if (r.outcome === 'not_found' && l !== undefined && l.ll2_designator === null) {
      out(`- ${l.net.slice(0, 16)}Z ${l.name} (${l.status_abbrev})`);
    }
  }
  out();
  if (wrong.length > 0) {
    out('Disagreements:');
    out();
    out('| NET | Launch | Kaksha | LL2 |');
    out('| --- | --- | --- | --- |');
    for (const w of wrong) out(w);
    out();
  }
  out('Missed (LL2 designator in SATCAT, no match to it):');
  out();
  out('| NET | Launch | LL2 location | Site code | LL2 designator | SATCAT date, site | Kaksha |');
  out('| --- | --- | --- | --- | --- | --- | --- |');
  const group = new Map(groups.map((g) => [g.designator, g]));
  for (const l of reachable) {
    const r = results.find((x) => x.launchId === l.id);
    if (r?.designator === l.ll2_designator) continue;
    const g = l.ll2_designator === null ? undefined : group.get(l.ll2_designator);
    out(
      `| ${l.net.slice(0, 16)}Z | ${l.name} | ${l.ll2_location_id} | ${code(l.ll2_location_id, l.ll2_pad_id) ?? '—'} | ${l.ll2_designator} | ${g?.launchDate}, ${g?.site} | ${r?.outcome} ${r?.designator ?? ''} (${r?.candidates} candidates) |`,
    );
  }
} finally {
  await db.destroy();
}
