/**
 * `pnpm seed` (spec OPS-03): everything a fresh instance needs, without Space-Track:
 * migrations, one CelesTrak and NOAA SWPC ingestion (cached, so safe to repeat inside the
 * sources' update intervals), derived elements, decay estimates and the default conjunction
 * screening. History then grows as `pnpm worker` runs. If a source refuses (CelesTrak answers
 * 403 to a second download inside one update), the seed finishes with the rest.
 */
import { join } from 'node:path';
import { createDb } from './db/connection.ts';
import { migrateToLatest } from './db/migrations.ts';
import { loadEnv, log, REPO_ROOT } from './env.ts';
import { deriveAndDetect } from './jobs/derive-and-detect.ts';
import { ingestCelestrak } from './jobs/ingest-celestrak.ts';
import { ingestSwpc } from './jobs/ingest-swpc.ts';
import { loadCatalogue, SCREENING_PRIMARIES, screenPrimary } from './jobs/screen-conjunctions.ts';
import { celestrakClient } from './sources/celestrak.ts';
import { swpcClient } from './sources/swpc.ts';

const env = loadEnv();
const db = createDb(env.DATABASE_URL);
try {
  const applied = await migrateToLatest(db);
  log.info({ applied }, 'Migrations applied');
  const cacheDir = join(REPO_ROOT, 'data', 'raw');
  const groups = await ingestCelestrak(
    { db, client: celestrakClient({ cacheDir, contact: env.KAKSHA_CONTACT }), log },
    { resume: false },
  );
  await ingestSwpc(
    { db, client: swpcClient({ cacheDir, contact: env.KAKSHA_CONTACT }), log },
    { resume: false },
  );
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
