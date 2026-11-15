/**
 * `pnpm backfill:spacetrack [--since YYYY-MM-DD]`: downloads element-set history from
 * Space-Track once for every tracked object (LOCAL ONLY, spec ING-08), default two years back,
 * then once for the reentry validation cases from REENTRY_HISTORY_SINCE.
 * Run `pnpm ingest` first so tracked_objects is filled.
 */
import { join } from 'node:path';
import { parseArgs } from 'node:util';
import { createDb } from './db/connection.ts';
import { loadEnv, log, REPO_ROOT } from './env.ts';
import { backfillSpacetrack } from './jobs/backfill-spacetrack.ts';
import { deriveAndDetect } from './jobs/derive-and-detect.ts';
import { spacetrackClient } from './sources/spacetrack.ts';
import { REENTRY_CASES, REENTRY_HISTORY_SINCE } from './validation/reentry-cases.ts';

const DEFAULT_YEARS = 2;
const { values } = parseArgs({ options: { since: { type: 'string' } } });
const env = loadEnv();
if (!env.KAKSHA_LOCAL_FEATURES) {
  throw new Error('Space-Track is local only: set KAKSHA_LOCAL_FEATURES=true in .env on your own machine.');
}
if (env.SPACETRACK_USER === undefined || env.SPACETRACK_PASSWORD === undefined) {
  throw new Error('Set SPACETRACK_USER and SPACETRACK_PASSWORD in .env (and save the file).');
}
const fallback = new Date();
fallback.setUTCFullYear(fallback.getUTCFullYear() - DEFAULT_YEARS);
const since = values.since ?? fallback.toISOString().slice(0, 10);
if (!/^\d{4}-\d{2}-\d{2}$/.test(since)) throw new Error(`--since must be YYYY-MM-DD, not ${since}`);

const db = createDb(env.DATABASE_URL);
try {
  const client = spacetrackClient({ cacheDir: join(REPO_ROOT, 'data', 'raw'), contact: env.KAKSHA_CONTACT });
  const deps = {
    db,
    client,
    log,
    credentials: { identity: env.SPACETRACK_USER, password: env.SPACETRACK_PASSWORD },
  };
  const tracked = await backfillSpacetrack(deps, { sinceIsoDate: since });
  log.info({ ...tracked, since }, 'Space-Track backfill of tracked objects finished');
  if (tracked.stopped) {
    process.exitCode = 1;
  } else {
    const reentries = await backfillSpacetrack(deps, {
      sinceIsoDate: REENTRY_HISTORY_SINCE,
      noradIds: REENTRY_CASES.map((c) => c.noradId),
    });
    log.info(
      { ...reentries, since: REENTRY_HISTORY_SINCE },
      'Space-Track backfill of reentry cases finished',
    );
    if (reentries.stopped) process.exitCode = 1;
  }
  await deriveAndDetect(db, log);
} finally {
  await db.destroy();
}
