/**
 * `pnpm worker`: the long-running job worker (ADR-0005). Schedules CelesTrak ingestion
 * every 2 hours (spec ING-06) on pg-boss, which keeps its queue in the same database, then
 * updates derived elements, manoeuvre events and decay estimates (spec HIST-01, HIST-02,
 * HIST-04). NOAA SWPC space weather every 3 hours (spec ING-07). Conjunction screening of the
 * default primaries every 8 hours (spec CONJ-05). JPL Horizons spacecraft weekly (spec BEY-02),
 * only when KAKSHA_CONTACT is set, as JPL's fair-use policy requires.
 */
import { join } from 'node:path';
import { PgBoss } from 'pg-boss';
import { createDb } from './db/connection.ts';
import { loadEnv, log, REPO_ROOT } from './env.ts';
import { deriveAndDetect } from './jobs/derive-and-detect.ts';
import { ingestCelestrak } from './jobs/ingest-celestrak.ts';
import { ingestHorizons } from './jobs/ingest-horizons.ts';
import { ingestSwpc } from './jobs/ingest-swpc.ts';
import { loadCatalogue, SCREENING_PRIMARIES, screenPrimary } from './jobs/screen-conjunctions.ts';
import { celestrakClient } from './sources/celestrak.ts';
import { horizonsClient } from './sources/horizons.ts';
import { swpcClient } from './sources/swpc.ts';

const INGEST_CELESTRAK = 'ingest-celestrak';
/**
 * Minute 20 of every even UTC hour. CelesTrak updates every 2 hours; the disk cache stops a
 * second download inside one update even if a job runs early or twice.
 */
const INGEST_CELESTRAK_CRON = '20 */2 * * *';
const INGEST_SWPC = 'ingest-swpc';
/** Minute 40 of every third UTC hour: Kp is published for 3-hour intervals. */
const INGEST_SWPC_CRON = '40 */3 * * *';
const SCREEN = 'screen-conjunctions';
/** Minute 50 every 8 hours, after the even-hour ingestion has finished. */
const SCREEN_CRON = '50 */8 * * *';
const INGEST_HORIZONS = 'ingest-horizons';
/** Mondays 03:10 UTC: spacecraft trajectories are revised weekly or monthly. */
const INGEST_HORIZONS_CRON = '10 3 * * 1';

const env = loadEnv();
const db = createDb(env.DATABASE_URL);
const cacheDir = join(REPO_ROOT, 'data', 'raw');
const client = celestrakClient({ cacheDir, contact: env.KAKSHA_CONTACT });
const weatherClient = swpcClient({ cacheDir, contact: env.KAKSHA_CONTACT });
const boss = new PgBoss(env.DATABASE_URL);
boss.on('error', (err) => log.error({ err }, 'pg-boss error'));

await boss.start();
// One ingestion at a time; no automatic retry, because a failed run must not hammer the source.
await boss.createQueue(INGEST_CELESTRAK, { policy: 'exclusive', retryLimit: 0 });
await boss.schedule(INGEST_CELESTRAK, INGEST_CELESTRAK_CRON, null, { tz: 'UTC' });
await boss.work(INGEST_CELESTRAK, async () => {
  await ingestCelestrak({ db, client, log }, { resume: false });
  await deriveAndDetect(db, log);
});
await boss.createQueue(INGEST_SWPC, { policy: 'exclusive', retryLimit: 0 });
await boss.schedule(INGEST_SWPC, INGEST_SWPC_CRON, null, { tz: 'UTC' });
await boss.work(INGEST_SWPC, async () => {
  await ingestSwpc({ db, client: weatherClient, log }, { resume: false });
});
await boss.createQueue(SCREEN, { policy: 'exclusive', retryLimit: 0 });
await boss.schedule(SCREEN, SCREEN_CRON, null, { tz: 'UTC' });
await boss.work(SCREEN, async () => {
  const catalogue = await loadCatalogue(db);
  const fromMs = Date.now();
  for (const primaryId of SCREENING_PRIMARIES) await screenPrimary(db, log, primaryId, catalogue, fromMs);
});
if (env.KAKSHA_CONTACT !== undefined) {
  const jpl = horizonsClient({ cacheDir, contact: env.KAKSHA_CONTACT });
  await boss.createQueue(INGEST_HORIZONS, { policy: 'exclusive', retryLimit: 0 });
  await boss.schedule(INGEST_HORIZONS, INGEST_HORIZONS_CRON, null, { tz: 'UTC' });
  await boss.work(INGEST_HORIZONS, async () => {
    await ingestHorizons({ db, client: jpl, log }, Date.now());
  });
} else {
  log.warn('KAKSHA_CONTACT is not set: JPL Horizons is not scheduled (its fair-use policy needs a contact)');
}
log.info(
  {
    queues: {
      [INGEST_CELESTRAK]: INGEST_CELESTRAK_CRON,
      [INGEST_SWPC]: INGEST_SWPC_CRON,
      [SCREEN]: SCREEN_CRON,
    },
  },
  'Worker started',
);

async function shutdown(signal: string) {
  log.info({ signal }, 'Worker stopping');
  await boss.stop({ graceful: true });
  await db.destroy();
}
process.once('SIGINT', () => void shutdown('SIGINT'));
process.once('SIGTERM', () => void shutdown('SIGTERM'));
