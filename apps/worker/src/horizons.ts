/**
 * `pnpm horizons`: fetches the deep-space spacecraft from JPL Horizons once (spec BEY-02).
 * Needs KAKSHA_CONTACT in .env: JPL's fair-use policy requires contact details in the
 * User-Agent. Cached for a day, so safe to repeat.
 */
import { join } from 'node:path';
import { createDb } from './db/connection.ts';
import { loadEnv, log, REPO_ROOT } from './env.ts';
import { ingestHorizons } from './jobs/ingest-horizons.ts';
import { horizonsClient } from './sources/horizons.ts';

const env = loadEnv();
const client = horizonsClient({ cacheDir: join(REPO_ROOT, 'data', 'raw'), contact: env.KAKSHA_CONTACT });
const db = createDb(env.DATABASE_URL);
try {
  const summary = await ingestHorizons({ db, client, log }, Date.now());
  log.info(summary, 'Horizons ingestion finished');
  if (summary.stopped || summary.failed > 0) process.exitCode = 1;
} finally {
  await db.destroy();
}
