/**
 * `pnpm ingest [--resume]`: runs CelesTrak (GP data and SATCAT), NOAA SWPC and Launch Library 2
 * (sites, upcoming and the latest 100 flown launches) ingestion once, matches flown launches to
 * SATCAT objects (spec MAP-04), and exits.
 *
 * Safe to repeat: a group downloaded inside CelesTrak's 2-hour update interval (SWPC: 3 hours)
 * is read from data/raw instead of the network; LL2 upcoming launches inside 9 minutes, flown launches and sites inside 20 hours. `--resume` clears a halt left by a stopped run.
 */
import { join } from 'node:path';
import { parseArgs } from 'node:util';
import { createDb } from './db/connection.ts';
import { loadEnv, log, REPO_ROOT } from './env.ts';
import { deriveAndDetect } from './jobs/derive-and-detect.ts';
import { ingestCelestrak } from './jobs/ingest-celestrak.ts';
import { ingestLaunches, ingestLaunchSites } from './jobs/ingest-ll2.ts';
import { ingestSatcat } from './jobs/ingest-satcat.ts';
import { ingestSwpc } from './jobs/ingest-swpc.ts';
import { matchStoredLaunches } from './jobs/match-launches.ts';
import { celestrakClient } from './sources/celestrak.ts';
import { ll2Client } from './sources/ll2.ts';
import { swpcClient } from './sources/swpc.ts';

const { values } = parseArgs({ options: { resume: { type: 'boolean', default: false } } });
const env = loadEnv();
const db = createDb(env.DATABASE_URL);
try {
  const cacheDir = join(REPO_ROOT, 'data', 'raw');
  const client = celestrakClient({ cacheDir, contact: env.KAKSHA_CONTACT });
  const summaries = await ingestCelestrak({ db, client, log }, { resume: values.resume });
  // Same client, so CelesTrak requests stay spaced; a resume was spent on the first run.
  const satcat = await ingestSatcat({ db, client, log }, { resume: false });
  const weather = await ingestSwpc(
    { db, client: swpcClient({ cacheDir, contact: env.KAKSHA_CONTACT }), log },
    { resume: values.resume },
  );
  const launchClient = ll2Client({ cacheDir, contact: env.KAKSHA_CONTACT });
  const sites = await ingestLaunchSites({ db, client: launchClient, log }, { resume: values.resume });
  const launches = await ingestLaunches({ db, client: launchClient, log }, { resume: false });
  const flown = await ingestLaunches({ db, client: launchClient, log }, { resume: false, list: 'previous' });
  await matchStoredLaunches(db, log);
  await deriveAndDetect(db, log);
  if ([...summaries, satcat, ...weather, sites, launches, flown].some((s) => s.status !== 'ok'))
    process.exitCode = 1;
} finally {
  await db.destroy();
}
