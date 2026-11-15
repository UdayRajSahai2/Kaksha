/**
 * `pnpm validate:staleness`: measures how SGP4 position error grows with element-set age
 * (spec HIST-05) on the tracked objects' history and prints the table for
 * packages/astro/src/staleness.ts. LOCAL ONLY when Space-Track history is present; only the
 * printed summary is published (docs/validation/staleness.md).
 *
 * Method, fixed before the first run:
 * - Anchors: for each tracked object, one element set about every ANCHOR_SPACING_DAYS over
 *   the last ANCHOR_SPAN_DAYS.
 * - For each age bin A, the later element set whose epoch is closest to anchor + A, within
 *   +-15 % of A. Pairs that straddle a detected manoeuvre (orbit_events) are skipped.
 * - Error: |r_anchor(t) - r_later(t)| in TEME at the later set's epoch t, where the later set
 *   is propagated zero minutes. The later set has its own fit error (of order a kilometre in
 *   LEO), so this measures prediction error against the next fit, not against truth.
 * - Grouped by regime of the anchor (stalenessRegime); median and 95th percentile per bin.
 */
import {
  DETECTOR_VERSION,
  derivedElements,
  magnitude,
  propagateTeme,
  quantile,
  type Sgp4Satellite,
  STALENESS_AGE_BINS_DAYS,
  type StalenessRegime,
  satelliteFromOmm,
  stalenessRegime,
  subtract,
  utcMs,
} from '@kaksha/astro';
import { sameElementSet } from '@kaksha/shared/sql';
import { sql } from 'kysely';
import { createDb } from './db/connection.ts';
import { loadEnv } from './env.ts';

const MS_PER_DAY = 86_400_000;
const ANCHOR_SPACING_DAYS = 2;
const ANCHOR_SPAN_DAYS = 365;
const AGE_TOLERANCE = 0.15;

type Loaded = { readonly epochMs: number; readonly satellite: Sgp4Satellite };

/** The report goes to stdout as Markdown, for docs/validation. */
const out = (line = '') =>
  process.stdout.write(`${line}
`);

const env = loadEnv();
const db = createDb(env.DATABASE_URL);
try {
  const tracked = await db.selectFrom('tracked_objects').select('norad_id').orderBy('norad_id').execute();
  const errors = new Map<string, number[]>();
  const objects = new Map<StalenessRegime, Set<number>>();
  let latestMs = 0;

  for (const { norad_id } of tracked) {
    const rows = await db
      .selectFrom('element_sets')
      .selectAll()
      .select(
        sql<string>`to_char(epoch AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"')`.as('epoch_text'),
      )
      .where('norad_id', '=', norad_id)
      .distinctOn(sameElementSet)
      .orderBy(sameElementSet)
      .orderBy('source')
      .execute();
    const sets: Loaded[] = [];
    for (const r of rows) {
      try {
        const satellite = satelliteFromOmm({
          OBJECT_NAME: r.object_name ?? '',
          OBJECT_ID: r.object_id ?? '',
          EPOCH: r.epoch_text,
          MEAN_MOTION: r.mean_motion_rev_day,
          ECCENTRICITY: r.eccentricity,
          INCLINATION: r.inclination_deg,
          RA_OF_ASC_NODE: r.raan_deg,
          ARG_OF_PERICENTER: r.arg_perigee_deg,
          MEAN_ANOMALY: r.mean_anomaly_deg,
          NORAD_CAT_ID: r.norad_id,
          ELEMENT_SET_NO: r.element_set_no ?? 0,
          REV_AT_EPOCH: r.rev_at_epoch ?? 0,
          BSTAR: r.bstar_per_earth_radii,
          MEAN_MOTION_DOT: r.mean_motion_dot_rev_day2,
          MEAN_MOTION_DDOT: r.mean_motion_ddot_rev_day3,
        });
        sets.push({ epochMs: Date.parse(r.epoch_text), satellite });
      } catch (error) {
        if (!(error instanceof RangeError)) throw error;
      }
    }
    const last = sets.at(-1);
    if (last === undefined) continue;
    latestMs = Math.max(latestMs, last.epochMs);

    const manoeuvres = (
      await db
        .selectFrom('orbit_events')
        .select(sql<string>`to_char(after_epoch AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"')`.as('t'))
        .where('norad_id', '=', norad_id)
        .where('detector_version', '=', DETECTOR_VERSION)
        .execute()
    ).map((e) => Date.parse(e.t));

    let nextAnchorMs = last.epochMs - ANCHOR_SPAN_DAYS * MS_PER_DAY;
    for (let k = 0; k < sets.length; k++) {
      const anchor = sets[k] as Loaded;
      if (anchor.epochMs < nextAnchorMs) continue;
      nextAnchorMs = anchor.epochMs + ANCHOR_SPACING_DAYS * MS_PER_DAY;
      const regime = stalenessRegime(derivedElements(anchor.satellite));
      if (regime === 'unmeasured') continue;
      for (const ageDays of STALENESS_AGE_BINS_DAYS) {
        const target = anchor.epochMs + ageDays * MS_PER_DAY;
        const tolerance = ageDays * AGE_TOLERANCE * MS_PER_DAY;
        let best: Loaded | undefined;
        for (let j = k + 1; j < sets.length; j++) {
          const s = sets[j] as Loaded;
          if (s.epochMs > target + tolerance) break;
          if (s.epochMs < target - tolerance) continue;
          if (best === undefined || Math.abs(s.epochMs - target) < Math.abs(best.epochMs - target)) best = s;
        }
        if (best === undefined) continue;
        const later = best;
        if (manoeuvres.some((m) => m > anchor.epochMs && m <= later.epochMs)) continue;
        const predicted = propagateTeme(anchor.satellite, utcMs(later.epochMs));
        const reference = propagateTeme(later.satellite, utcMs(later.epochMs));
        if (!predicted.ok || !reference.ok) continue;
        const key = `${regime}|${ageDays}`;
        const list = errors.get(key) ?? [];
        list.push(magnitude(subtract(predicted.state.posTemeKm, reference.state.posTemeKm)));
        errors.set(key, list);
        const seen = objects.get(regime) ?? new Set<number>();
        seen.add(norad_id);
        objects.set(regime, seen);
      }
    }
  }

  const regimes: StalenessRegime[] = ['leo-below-500km', 'leo-above-500km', 'meo'];
  out(`History up to ${new Date(latestMs).toISOString()}\n`);
  for (const regime of regimes) {
    out(`## ${regime} (${objects.get(regime)?.size ?? 0} objects)\n`);
    out('| Age (days) | Pairs | Median (km) | 95th percentile (km) | Max (km) |');
    out('| --- | --- | --- | --- | --- |');
    for (const ageDays of STALENESS_AGE_BINS_DAYS) {
      const e = errors.get(`${regime}|${ageDays}`) ?? [];
      out(
        `| ${ageDays} | ${e.length} | ${quantile(e, 0.5).toFixed(2)} | ${quantile(e, 0.95).toFixed(2)} | ${Math.max(...e).toFixed(1)} |`,
      );
    }
    out('');
  }
  out('```ts');
  for (const regime of regimes) {
    out(`  '${regime}': [`);
    for (const ageDays of STALENESS_AGE_BINS_DAYS) {
      const e = errors.get(`${regime}|${ageDays}`) ?? [];
      out(
        `    { ageDays: ${ageDays}, p50Km: ${quantile(e, 0.5).toFixed(2)}, p95Km: ${quantile(e, 0.95).toFixed(2)}, pairs: ${e.length} },`,
      );
    }
    out('  ],');
  }
  out('```');
} finally {
  await db.destroy();
}
