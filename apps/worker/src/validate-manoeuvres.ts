/**
 * `pnpm validate:manoeuvres`: scores detector manoeuvre-v1 against labelled GPS and ISS
 * manoeuvres and counts detections on objects that cannot manoeuvre (spec HIST-03), printing
 * a Markdown summary. LOCAL ONLY: the history comes from the Space-Track backfill; only the
 * summary is published (docs/validation/manoeuvre-detector.md).
 */
import { DETECTOR_VERSION } from '@kaksha/astro';
import { sameElementSet } from '@kaksha/shared/sql';
import { sql } from 'kysely';
import { createDb } from './db/connection.ts';
import { loadEnv } from './env.ts';
import { MODEL_VERSION } from './jobs/derive-and-detect.ts';
import {
  type DetectedEvent,
  dayOfYearMs,
  type LabelWindow,
  type Recall,
  recall,
  unmatched,
} from './validation/manoeuvre-evaluation.ts';
import { GPS_LABELS, ISS_LABELS, ISS_NORAD_ID, NANU_COVERED_UNTIL } from './validation/manoeuvre-labels.ts';

/** The report goes to stdout as Markdown, for docs/validation. */
const out = (line = '') => process.stdout.write(`${line}\n`);
const DAY_MS = 86_400_000;
const YEAR_DAYS = 365.25;
const utcText = (column: string) =>
  sql<string>`to_char(${sql.ref(column)} AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"')`;
const iso = (ms: number) => new Date(ms).toISOString().slice(0, 16).replace('T', ' ');

const env = loadEnv();
const db = createDb(env.DATABASE_URL);
try {
  const names = new Map(
    (
      await db
        .selectFrom('element_sets')
        .innerJoin('tracked_objects as t', 't.norad_id', 'element_sets.norad_id')
        .select(['element_sets.norad_id', 'object_name'])
        .where('source', '=', 'celestrak')
        .distinctOn('element_sets.norad_id')
        .orderBy('element_sets.norad_id')
        .orderBy('epoch', 'desc')
        .execute()
    ).map((r) => [r.norad_id, r.object_name ?? '']),
  );
  const noradByPrn = new Map<number, number>();
  for (const [noradId, name] of names) {
    const prn = /^GPS .*\(PRN (\d+)\)$/.exec(name)?.[1];
    if (prn !== undefined) noradByPrn.set(Number(prn), noradId);
  }

  const epochsByObject = new Map<number, number[]>();
  for (const noradId of names.keys()) {
    const rows = await db
      .selectFrom('derived_elements')
      .select(utcText('epoch').as('t'))
      .where('norad_id', '=', noradId)
      .where('model_version', '=', MODEL_VERSION)
      .distinctOn(sameElementSet)
      .orderBy(sameElementSet)
      .execute();
    epochsByObject.set(
      noradId,
      rows.map((r) => Date.parse(r.t)),
    );
  }
  const historyFrom = Math.min(...[...epochsByObject.values()].map((e) => e[0] ?? Number.POSITIVE_INFINITY));
  const historyTo = Math.max(...[...epochsByObject.values()].map((e) => e.at(-1) ?? 0));

  const events: DetectedEvent[] = (
    await db
      .selectFrom('orbit_events')
      .select(['norad_id', 'confidence'])
      .select([utcText('before_epoch').as('b'), utcText('after_epoch').as('a')])
      .where('detector_version', '=', DETECTOR_VERSION)
      .execute()
  ).map((r) => ({
    noradId: r.norad_id,
    beforeEpochMs: Date.parse(r.b),
    afterEpochMs: Date.parse(r.a),
    confidence: r.confidence,
  }));

  const unmapped: string[] = [];
  const gpsWindows: LabelWindow[] = [];
  for (const l of GPS_LABELS) {
    const noradId = noradByPrn.get(l.prn);
    if (noradId === undefined) {
      unmapped.push(`SVN${l.svn}/PRN${l.prn} ${l.year} ${l.start}`);
      continue;
    }
    gpsWindows.push({
      noradId,
      startMs: dayOfYearMs(l.year, l.start),
      endMs: dayOfYearMs(l.year, l.end),
      id: `SVN${l.svn} (PRN ${String(l.prn).padStart(2, '0')}) ${l.year}-${l.start} (${l.source})`,
    });
  }
  const issWindows: LabelWindow[] = ISS_LABELS.map((l) => {
    const day = Date.parse(`${l.date}T00:00:00Z`);
    const at = l.timeUtc === undefined ? null : Date.parse(`${l.date}T${l.timeUtc}:00Z`);
    return {
      noradId: ISS_NORAD_ID,
      startMs: at ?? day,
      endMs: at === null ? day + 1.5 * DAY_MS : at + 0.5 * 3_600_000,
      id: `${l.date} ${l.vehicle}`,
    };
  });

  const pct = (n: number, d: number) => (d === 0 ? '-' : `${((100 * n) / d).toFixed(0)} %`);
  const recallLine = (name: string, r: Recall) =>
    out(
      `| ${name} | ${r.labels} | ${r.scoreable} | ${r.found} (${pct(r.found, r.scoreable)}) | ${r.foundHigh} (${pct(r.foundHigh, r.scoreable)}) |`,
    );
  const gps = recall(gpsWindows, events, epochsByObject);
  const iss = recall(issWindows, events, epochsByObject);

  out(`History ${iso(historyFrom)} to ${iso(historyTo)} UTC; detector ${DETECTOR_VERSION}.\n`);
  out('## Recall\n');
  out('| Labels | Listed | Scoreable | Detected (any confidence) | Detected with high confidence |');
  out('| --- | --- | --- | --- | --- |');
  recallLine('GPS (NANU FCSTDV)', gps);
  recallLine('ISS (NASA blog)', iss);
  out(`\nGPS labels without a tracked PRN: ${unmapped.length === 0 ? 'none' : unmapped.join('; ')}.`);
  out('\nMissed labels:\n');
  for (const m of [...gps.missed, ...iss.missed])
    out(`- ${m.id}, window ${iso(m.startMs)} to ${iso(m.endMs)}`);

  const gpsIds = new Set(noradByPrn.values());
  const nanuTo = Date.parse(NANU_COVERED_UNTIL);
  const gpsFp = unmatched(events, gpsWindows, gpsIds, historyFrom, nanuTo);
  const gpsYears = [...gpsIds].reduce((sum, id) => {
    const e = (epochsByObject.get(id) ?? []).filter((t) => t <= nanuTo);
    return sum + ((e.at(-1) ?? 0) - (e[0] ?? 0)) / DAY_MS / YEAR_DAYS;
  }, 0);
  const passive = new Set([...names].filter(([, n]) => /\b(R\/B|DEB)\b/.test(n)).map(([id]) => id));
  const passiveFp = events.filter((e) => passive.has(e.noradId));
  const passiveYears = [...passive].reduce((sum, id) => {
    const e = epochsByObject.get(id) ?? [];
    return sum + ((e.at(-1) ?? 0) - (e[0] ?? 0)) / DAY_MS / YEAR_DAYS;
  }, 0);
  const rate = (n: number, years: number) => (n / years).toFixed(2);
  const high = (list: DetectedEvent[]) => list.filter((e) => e.confidence === 'high').length;

  out('\n## False positives\n');
  out(
    '| Objects | Count | Object-years | Detections | per object-year | High confidence | per object-year |',
  );
  out('| --- | --- | --- | --- | --- | --- | --- |');
  out(
    `| GPS, outside NANU FCSTDV windows | ${gpsIds.size} | ${gpsYears.toFixed(1)} | ${gpsFp.length} | ${rate(gpsFp.length, gpsYears)} | ${high(gpsFp)} | ${rate(high(gpsFp), gpsYears)} |`,
  );
  out(
    `| Rocket bodies and debris (cannot manoeuvre) | ${passive.size} | ${passiveYears.toFixed(1)} | ${passiveFp.length} | ${rate(passiveFp.length, passiveYears)} | ${high(passiveFp)} | ${rate(high(passiveFp), passiveYears)} |`,
  );
  // Not part of the fixed method: run after seeing that GPS detections trail some labels by
  // days. Reported separately and labelled post hoc.
  const POST_HOC_LAG_MS = 7 * DAY_MS;
  const gpsLate = recall(gpsWindows, events, epochsByObject, POST_HOC_LAG_MS);
  const gpsFpLate = unmatched(events, gpsWindows, gpsIds, historyFrom, nanuTo, POST_HOC_LAG_MS);
  out('\n## Post hoc: matching lag 7 days instead of 2 (GPS)\n');
  out(
    `Recall ${gpsLate.found} of ${gpsLate.scoreable} (${pct(gpsLate.found, gpsLate.scoreable)}); detections matching no label ${gpsFpLate.length} (${rate(gpsFpLate.length, gpsYears)} per object-year).`,
  );
  out('\nFalse positives in detail:\n');
  for (const e of [...gpsFp, ...passiveFp].sort((a, b) => a.afterEpochMs - b.afterEpochMs)) {
    out(
      `- ${e.noradId} ${names.get(e.noradId) ?? ''}: ${iso(e.beforeEpochMs)} to ${iso(e.afterEpochMs)}, ${e.confidence}`,
    );
  }
} finally {
  await db.destroy();
}
