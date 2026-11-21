/**
 * `pnpm seed` (spec OPS-03): everything a fresh instance needs, without Space-Track:
 * migrations, one CelesTrak, NOAA SWPC and Launch Library 2 ingestion (cached, so safe to repeat inside the
 * sources' update intervals), launch-to-object matches, derived elements, decay estimates and the default conjunction
 * screening. History then grows as `pnpm worker` runs. If a source refuses (CelesTrak answers
 * 403 to a second download inside one update), the seed finishes with the rest.
 */
import { join } from 'node:path';
import { createDb } from './db/connection.ts';
import { migrateToLatest } from './db/migrations.ts';
import { loadEnv, log, REPO_ROOT } from './env.ts';
import { deriveAndDetect } from './jobs/derive-and-detect.ts';
import { ingestCelestrak } from './jobs/ingest-celestrak.ts';
import { ingestLaunches, ingestLaunchSites } from './jobs/ingest-ll2.ts';
import { ingestSatcat } from './jobs/ingest-satcat.ts';
import { ingestSwpc } from './jobs/ingest-swpc.ts';
import { matchStoredLaunches } from './jobs/match-launches.ts';
import { loadCatalogue, SCREENING_PRIMARIES, screenPrimary } from './jobs/screen-conjunctions.ts';
import { celestrakClient } from './sources/celestrak.ts';
import { ll2Client } from './sources/ll2.ts';
import { swpcClient } from './sources/swpc.ts';

const env = loadEnv();
const db = createDb(env.DATABASE_URL);
try {
  const applied = await migrateToLatest(db);
  log.info({ applied }, 'Migrations applied');
  const cacheDir = join(REPO_ROOT, 'data', 'raw');
  const client = celestrakClient({ cacheDir, contact: env.KAKSHA_CONTACT });
  const groups = await ingestCelestrak({ db, client, log }, { resume: false });
  await ingestSatcat({ db, client, log }, { resume: false });
  await ingestSwpc(
    { db, client: swpcClient({ cacheDir, contact: env.KAKSHA_CONTACT }), log },
    { resume: false },
  );
  const launchClient = ll2Client({ cacheDir, contact: env.KAKSHA_CONTACT });
  await ingestLaunchSites({ db, client: launchClient, log }, { resume: false });
  await ingestLaunches({ db, client: launchClient, log }, { resume: false });
  await ingestLaunches({ db, client: launchClient, log }, { resume: false, list: 'previous' });
  await matchStoredLaunches(db, log);
  await deriveAndDetect(db, log);
  const catalogue = await loadCatalogue(db);
  const fromMs = Date.now();
  for (const primaryId of SCREENING_PRIMARIES) await screenPrimary(db, log, primaryId, catalogue, fromMs);
  // A source that stopped us is recorded as a halt (later runs skip it until `--resume`); the
  // seed still succeeds with what it has, so the rest of the stack can start.
  const incomplete = groups.filter((g) => g.status !== 'ok').map((g) => g.request);
  if (incomplete.length > 0)
    log.warn({ incomplete }, 'Seed finished without some CelesTrak groups; see docs/deploy.md');
  else log.info('Seed finished');
} finally {
  await db.destroy();
}
