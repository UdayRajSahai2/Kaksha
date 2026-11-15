/**
 * `pnpm validate:decay`: scores the decay estimator against the known reentries (spec HIST-04,
 * week 11) and prints a Markdown summary and the calibrated bands. LOCAL ONLY: the histories
 * come from the Space-Track backfill. Only the printed summary is published
 * (docs/validation/decay-reentries.md).
 */
import type { DecaySample } from '@kaksha/astro';
import { sameElementSet } from '@kaksha/shared/sql';
import { sql } from 'kysely';
import { createDb } from './db/connection.ts';
import { loadEnv } from './env.ts';
import { MODEL_VERSION } from './jobs/derive-and-detect.ts';
import {
  BAND_EDGES_DAYS,
  byBand,
  type CaseHistory,
  calibrateBands,
  fitted,
  LEAD_DAYS,
  ratio,
  runTrials,
  type Score,
  score,
} from './validation/decay-evaluation.ts';
import { REENTRY_CASES } from './validation/reentry-cases.ts';

/** The report goes to stdout as Markdown, for docs/validation. */
const out = (line = '') =>
  process.stdout.write(`${line}
`);

const env = loadEnv();
const db = createDb(env.DATABASE_URL);
try {
  const cases: CaseHistory[] = [];
  for (const reentry of REENTRY_CASES) {
    const rows = await db
      .selectFrom('derived_elements')
      .select(['semi_major_axis_km', 'eccentricity'])
      .select(
        sql<string>`to_char(epoch AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"')`.as('epoch_text'),
      )
      .where('norad_id', '=', reentry.noradId)
      .where('model_version', '=', MODEL_VERSION)
      .distinctOn(sameElementSet)
      .orderBy(sameElementSet)
      .execute();
    const samples: DecaySample[] = rows.map((r) => ({
      epochMs: Date.parse(r.epoch_text),
      semiMajorAxisKm: r.semi_major_axis_km,
      eccentricity: r.eccentricity,
    }));
    cases.push({ reentry, samples });
  }

  const trials = runTrials(cases);
  const bands = calibrateBands(trials);
  const pct = (x: number) => `${(100 * x).toFixed(0)} %`;
  const line = (label: string, s: Score) =>
    `| ${label} | ${s.trials} | ${s.contained} (${pct(s.contained / s.trials)}) | ${s.early} | ${s.late} | ${pct(s.medianNominalError)} | ${s.medianRelativeWidth.toFixed(2)} |`;

  out('## Cases\n');
  out('| Set | NORAD | Name | Type | Decay (SATCAT) | Element sets | First epoch |');
  out('| --- | --- | --- | --- | --- | --- | --- |');
  for (const { reentry: r, samples } of cases) {
    const first = samples[0] ? new Date(samples[0].epochMs).toISOString().slice(0, 10) : '-';
    out(
      `| ${r.set} | ${r.noradId} | ${r.name} | ${r.objectType} | ${r.decayDate} | ${samples.length} | ${first} |`,
    );
  }

  out('\n## Status by lead time (all cases)\n');
  out('| Lead (days) | Fitted | No measurable decay | Out of scope |');
  out('| --- | --- | --- | --- |');
  for (const lead of LEAD_DAYS) {
    const at = trials.filter((t) => t.leadDays === lead);
    const n = (status: string) => at.filter((t) => t.nominal.status === status).length;
    out(`| ${lead} | ${n('fitted')} | ${n('no-measurable-decay')} | ${n('out-of-scope')} |`);
  }

  out('\n## Calibrated bands (calibration set)\n');
  out('| Nominal remaining (days) | Trials | Low factor | High factor |');
  out('| --- | --- | --- | --- |');
  let lower = 0;
  for (const b of bands) {
    out(
      `| ${lower} to ${b.maxNominalDays} | ${b.trials} | ${b.lowFactor.toFixed(3)} | ${b.highFactor.toFixed(3)} |`,
    );
    lower = b.maxNominalDays;
  }

  out('\n## Score\n');
  out(
    '| Set | Trials | Range contains reentry | Range too early | Range too late | Median nominal error | Median width / remaining |',
  );
  out('| --- | --- | --- | --- | --- | --- | --- |');
  const held = trials.filter((t) => t.set === 'held-out');
  out(
    line(
      'calibration (in-sample)',
      score(
        trials.filter((t) => t.set === 'calibration'),
        cases,
        bands,
      ),
    ),
  );
  out(line('held-out', score(held, cases, bands)));
  for (const [band, inBand] of byBand(held, bands)) {
    if (inBand.length > 0)
      out(line(`held-out, nominal <= ${band.maxNominalDays} d`, score(inBand, cases, bands)));
  }

  out('\n## Ratios actual / nominal (held-out), by lead\n');
  for (const lead of LEAD_DAYS) {
    const r = fitted(held)
      .filter((t) => t.leadDays === lead)
      .map(ratio)
      .sort((a, b) => a - b);
    out(`- ${lead} d: ${r.map((x) => x.toFixed(2)).join(', ')}`);
  }

  out('\n## DECAY_BANDS for packages/astro/src/decay.ts\n');
  out('```ts');
  for (const b of bands) {
    const max =
      b.maxNominalDays === Number.POSITIVE_INFINITY ? 'Number.POSITIVE_INFINITY' : String(b.maxNominalDays);
    out(
      `  { maxNominalDays: ${max}, lowFactor: ${b.lowFactor.toFixed(3)}, highFactor: ${b.highFactor.toFixed(3)} },`,
    );
  }
  out('```');
  out(`\nBand edges (days): ${BAND_EDGES_DAYS.join(', ')}`);
} finally {
  await db.destroy();
}
