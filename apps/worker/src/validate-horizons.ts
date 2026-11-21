/**
 * `pnpm validate:horizons`: checks the stored JPL Horizons spacecraft (spec BEY-02, week 17)
 * and prints the report for docs/validation/horizons-spacecraft.md. Asks JPL only for the
 * hourly reference windows below (one request each, cached 60 days); needs KAKSHA_CONTACT.
 *
 * Method, fixed before the first run:
 * - Labels: the target name Horizons printed for each stored spacecraft.
 * - Interpolation: the Beyond Earth view interpolates daily states with cubic Hermite. Every
 *   other daily sample is dropped and interpolated from its neighbours two days apart, then
 *   compared with Horizons' own state for that day: a screen for where daily sampling is weak.
 * - At the view's own one-day spacing: for each spacecraft whose two-day error is over
 *   SCREEN_KM, Horizons' hourly states over the two days around its worst point are the
 *   reference; the view's interpolation of the stored daily states is compared at each hour.
 *   (The fourth-power rule cannot be used instead: it fails for planet orbiters, whose orbit
 *   is shorter than the sample spacing.)
 * - Past and predicted: samples before and after the download time, which the view draws
 *   solid and dashed.
 */
import { join } from 'node:path';
import {
  hermite,
  interpolateSamples,
  type JulianDateTdb,
  type StateSample,
  utcMsFromTdbJulianDate,
} from '@kaksha/astro';
import { createDb } from './db/connection.ts';
import { loadEnv, REPO_ROOT } from './env.ts';
import { fetchVectors, HORIZONS_SPACECRAFT, horizonsClient, parseVectors } from './sources/horizons.ts';

const SCREEN_KM = 10_000;
const DAY_MS = 86_400_000;

const out = (line = '') => process.stdout.write(`${line}\n`);
const AU_KM = 149_597_870.7;

const env = loadEnv();
const db = createDb(env.DATABASE_URL);
try {
  const rows = await db.selectFrom('spacecraft_ephemerides').selectAll().orderBy('chunk_start').execute();
  const crafts = new Map<string, typeof rows>();
  for (const r of rows) crafts.set(r.name, [...(crafts.get(r.name) ?? []), r]);

  out(`${crafts.size} spacecraft stored.`);
  out();
  out(
    '| Spacecraft | Horizons target name | Samples | Past / predicted | From Sun now, au | Max interpolation error, 2-day spacing | Where |',
  );
  out('| --- | --- | ---: | ---: | ---: | ---: | --- |');
  const weak: { name: string; samples: StateSample[]; worstAt: number }[] = [];
  for (const [name, chunks] of [...crafts].sort((a, b) => a[0].localeCompare(b[0]))) {
    const first = chunks[0];
    if (first === undefined) continue;
    const samples: StateSample[] = chunks.flatMap((c) =>
      c.epochs_ms.map((tMs, i) => ({
        tMs,
        posKm: [c.pos_km[i * 3] ?? 0, c.pos_km[i * 3 + 1] ?? 0, c.pos_km[i * 3 + 2] ?? 0] as const,
        velKmS: [c.vel_km_s[i * 3] ?? 0, c.vel_km_s[i * 3 + 1] ?? 0, c.vel_km_s[i * 3 + 2] ?? 0] as const,
      })),
    );
    const fetchedMs = first.fetched_at.getTime();
    const past = samples.filter((s) => s.tMs <= fetchedMs).length;

    let worstKm = 0;
    let worstAt = 0;
    for (let i = 1; i + 1 < samples.length; i += 2) {
      const a = samples[i - 1];
      const mid = samples[i];
      const b = samples[i + 1];
      if (a === undefined || mid === undefined || b === undefined) continue;
      const p = hermite(a, b, mid.tMs).posKm;
      const errKm = Math.hypot(p[0] - mid.posKm[0], p[1] - mid.posKm[1], p[2] - mid.posKm[2]);
      if (errKm > worstKm) {
        worstKm = errKm;
        worstAt = mid.tMs;
      }
    }
    const now = samples.reduce((best, s) =>
      Math.abs(s.tMs - fetchedMs) < Math.abs(best.tMs - fetchedMs) ? s : best,
    );
    const sunAu = Math.hypot(...now.posKm) / AU_KM;
    if (worstKm > SCREEN_KM) weak.push({ name, samples, worstAt });
    out(
      `| ${name} | ${first.target_name} | ${samples.length} | ${past} / ${samples.length - past} | ${sunAu.toFixed(3)} | ${worstKm < 1 ? worstKm.toFixed(3) : worstKm.toFixed(1)} km | ${new Date(worstAt).toISOString().slice(0, 10)} |`,
    );
  }
  out();
  out(
    `At the view's one-day spacing, against Horizons' hourly states (spacecraft over ${SCREEN_KM.toLocaleString('en')} km above):`,
  );
  out();
  out('| Spacecraft | Hourly window (UTC) | Max position error | Max speed error |');
  out('| --- | --- | ---: | ---: |');
  const client = horizonsClient({ cacheDir: join(REPO_ROOT, 'data', 'raw'), contact: env.KAKSHA_CONTACT });
  const date = (ms: number) => new Date(ms).toISOString().slice(0, 10);
  for (const w of weak) {
    const craft = HORIZONS_SPACECRAFT.find((c) => c.name === w.name);
    if (craft === undefined) continue;
    const day = Math.floor(w.worstAt / DAY_MS) * DAY_MS;
    const from = date(day - DAY_MS);
    const to = date(day + DAY_MS);
    const hourly = parseVectors((await fetchVectors(client, craft.id, from, to, '1 h')).body).rows;
    let posKm = 0;
    let speedKmS = 0;
    for (const r of hourly) {
      const tMs = utcMsFromTdbJulianDate(r.jdTdb as JulianDateTdb);
      const v = interpolateSamples(w.samples, tMs);
      if (v === null) continue;
      posKm = Math.max(
        posKm,
        Math.hypot(v.posKm[0] - r.posKm[0], v.posKm[1] - r.posKm[1], v.posKm[2] - r.posKm[2]),
      );
      speedKmS = Math.max(speedKmS, Math.abs(Math.hypot(...v.velKmS) - Math.hypot(...r.velKmS)));
    }
    out(
      `| ${w.name} | ${from} to ${to} | ${Math.round(posKm).toLocaleString('en')} km | ${speedKmS.toFixed(2)} km/s |`,
    );
  }
  const fetched = rows.map((r) => r.fetched_at.getTime());
  out();
  out(
    `Downloaded ${new Date(Math.min(...fetched)).toISOString()} to ${new Date(Math.max(...fetched)).toISOString()}; Horizons API version ${[...new Set(rows.map((r) => r.api_version))].join(', ')}.`,
  );
} finally {
  await db.destroy();
}
