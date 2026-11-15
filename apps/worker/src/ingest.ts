/**
 * `pnpm ingest [--resume]`: runs CelesTrak and NOAA SWPC ingestion once and exits.
 *
 * Safe to repeat: a group downloaded inside CelesTrak's 2-hour update interval (SWPC: 3 hours)
 * is read from data/raw instead of the network. `--resume` clears a halt left by a stopped run.
 */
import { join } from 'node:path';
import { parseArgs } from 'node:util';
import { createDb } from './db/connection.ts';
import { loadEnv, log, REPO_ROOT } from './env.ts';
import { deriveAndDetect } from './jobs/derive-and-detect.ts';
import { ingestCelestrak } from './jobs/ingest-celestrak.ts';
import { ingestSwpc } from './jobs/ingest-swpc.ts';
import { celestrakClient } from './sources/celestrak.ts';
import { swpcClient } from './sources/swpc.ts';

const { values } = parseArgs({ options: { resume: { type: 'boolean', default: false } } });
const env = loadEnv();
const db = createDb(env.DATABASE_URL);
try {
  const cacheDir = join(REPO_ROOT, 'data', 'raw');
  const client = celestrakClient({ cacheDir, contact: env.KAKSHA_CONTACT });
  const summaries = await ingestCelestrak({ db, client, log }, { resume: values.resume });
  const weather = await ingestSwpc(
    { db, client: swpcClient({ cacheDir, contact: env.KAKSHA_CONTACT }), log },
    { resume: values.resume },
  );
  await deriveAndDetect(db, log);
  if ([...summaries, ...weather].some((s) => s.status !== 'ok')) process.exitCode = 1;
} finally {
  await db.destroy();
}
