/**
 * `pnpm spacetrack:snapshot`: LOCAL ONLY (spec ING-08). Downloads Space-Track's latest GP
 * catalogue and the public CDMs (one login, two requests; cached for 8 hours, so safe to
 * repeat), for screening against debris and for the CDM comparison (spec CONJ-06).
 */
import { join } from 'node:path';
import { createDb } from './db/connection.ts';
import { loadEnv, log, REPO_ROOT } from './env.ts';
import { ingestSpacetrackSnapshot } from './jobs/ingest-spacetrack-snapshot.ts';
import { spacetrackClient } from './sources/spacetrack.ts';

const env = loadEnv();
if (!env.KAKSHA_LOCAL_FEATURES) {
  throw new Error('Space-Track is local only: set KAKSHA_LOCAL_FEATURES=true in .env on your own machine.');
}
if (env.SPACETRACK_USER === undefined || env.SPACETRACK_PASSWORD === undefined) {
  throw new Error('Set SPACETRACK_USER and SPACETRACK_PASSWORD in .env (and save the file).');
}
const db = createDb(env.DATABASE_URL);
try {
  const summary = await ingestSpacetrackSnapshot({
    db,
    client: spacetrackClient({ cacheDir: join(REPO_ROOT, 'data', 'raw'), contact: env.KAKSHA_CONTACT }),
    log,
    credentials: { identity: env.SPACETRACK_USER, password: env.SPACETRACK_PASSWORD },
  });
  log.info(summary, 'Space-Track snapshot finished');
  if (summary.stopped) process.exitCode = 1;
} finally {
  await db.destroy();
}
