/**
 * `pnpm worker`: the long-running job worker (ADR-0005). Schedules CelesTrak ingestion
 * every 2 hours (spec ING-06) on pg-boss, which keeps its queue in the same database, then
 * updates derived elements, manoeuvre events and decay estimates (spec HIST-01, HIST-02,
 * HIST-04). NOAA SWPC space weather every 3 hours (spec ING-07). Conjunction screening of the
 * default primaries every 8 hours (spec CONJ-05). JPL Horizons spacecraft weekly (spec BEY-02),
 * only when KAKSHA_CONTACT is set, as JPL's fair-use policy requires. Launch Library 2 upcoming
 * launches every 10 minutes, launch sites and the latest 100 flown launches daily (spec MAP-03);
 * flown launches are matched to SATCAT objects after each flown-launch or SATCAT download
 * (spec MAP-04).
 */
import { join } from 'node:path';
import { PgBoss } from 'pg-boss';
import { createDb } from './db/connection.ts';
import { loadEnv, log, REPO_ROOT } from './env.ts';
import { deriveAndDetect } from './jobs/derive-and-detect.ts';
import { ingestCelestrak } from './jobs/ingest-celestrak.ts';
import { ingestHorizons } from './jobs/ingest-horizons.ts';
import { ingestLaunches, ingestLaunchSites } from './jobs/ingest-ll2.ts';
import { ingestSatcat } from './jobs/ingest-satcat.ts';
import { ingestSwpc } from './jobs/ingest-swpc.ts';
import { matchStoredLaunches } from './jobs/match-launches.ts';
import { loadCatalogue, SCREENING_PRIMARIES, screenPrimary } from './jobs/screen-conjunctions.ts';
import { celestrakClient } from './sources/celestrak.ts';
import { horizonsClient } from './sources/horizons.ts';
import { ll2Client } from './sources/ll2.ts';
import { swpcClient } from './sources/swpc.ts';

const INGEST_CELESTRAK = 'ingest-celestrak';
/**
 * Minute 20 of every even UTC hour. CelesTrak updates every 2 hours; the disk cache stops a
 * second download inside one update even if a job runs early or twice.
 */
const INGEST_CELESTRAK_CRON = '20 */2 * * *';
const INGEST_SATCAT = 'ingest-satcat';
/** 05:35 UTC daily, an odd hour, so it never overlaps the even-hour GP downloads. SATCAT updates
 * once or twice a day; the 12-hour disk cache stops a second download inside one update. */
const INGEST_SATCAT_CRON = '35 5 * * *';
const INGEST_SWPC = 'ingest-swpc';
/** Minute 40 of every third UTC hour: Kp is published for 3-hour intervals. */
const INGEST_SWPC_CRON = '40 */3 * * *';
const SCREEN = 'screen-conjunctions';
/** Minute 50 every 8 hours, after the even-hour ingestion has finished. */
const SCREEN_CRON = '50 */8 * * *';
const INGEST_LAUNCHES = 'ingest-ll2-launches';
/** Every 10 minutes, at minutes ending in 7 (6 requests an hour; LL2 allows 15). How fast a
 * status change reaches an open page depends on this, plus the API's SSE poll. */
const INGEST_LAUNCHES_CRON = '7-59/10 * * * *';
const INGEST_SITES = 'ingest-ll2-sites';
/** 04:13 UTC daily: launch sites change rarely. */
const INGEST_SITES_CRON = '13 4 * * *';
const INGEST_PREVIOUS = 'ingest-ll2-previous';
/** 06:17 UTC daily, after the SATCAT download, so a new launch meets the newest catalogue. */
const INGEST_PREVIOUS_CRON = '17 6 * * *';
const INGEST_HORIZONS = 'ingest-horizons';
/** Mondays 03:10 UTC: spacecraft trajectories are revised weekly or monthly. */
const INGEST_HORIZONS_CRON = '10 3 * * 1';

const env = loadEnv();
const db = createDb(env.DATABASE_URL);
const cacheDir = join(REPO_ROOT, 'data', 'raw');
const client = celestrakClient({ cacheDir, contact: env.KAKSHA_CONTACT });
const weatherClient = swpcClient({ cacheDir, contact: env.KAKSHA_CONTACT });
const launchClient = ll2Client({ cacheDir, contact: env.KAKSHA_CONTACT });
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
await boss.createQueue(INGEST_SATCAT, { policy: 'exclusive', retryLimit: 0 });
await boss.schedule(INGEST_SATCAT, INGEST_SATCAT_CRON, null, { tz: 'UTC' });
await boss.work(INGEST_SATCAT, async () => {
  await ingestSatcat({ db, client, log }, { resume: false });
  await matchStoredLaunches(db, log);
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
await boss.createQueue(INGEST_LAUNCHES, { policy: 'exclusive', retryLimit: 0 });
await boss.schedule(INGEST_LAUNCHES, INGEST_LAUNCHES_CRON, null, { tz: 'UTC' });
await boss.work(INGEST_LAUNCHES, async () => {
  await ingestLaunches({ db, client: launchClient, log }, { resume: false });
});
await boss.createQueue(INGEST_SITES, { policy: 'exclusive', retryLimit: 0 });
await boss.schedule(INGEST_SITES, INGEST_SITES_CRON, null, { tz: 'UTC' });
await boss.work(INGEST_SITES, async () => {
  await ingestLaunchSites({ db, client: launchClient, log }, { resume: false });
});
await boss.createQueue(INGEST_PREVIOUS, { policy: 'exclusive', retryLimit: 0 });
await boss.schedule(INGEST_PREVIOUS, INGEST_PREVIOUS_CRON, null, { tz: 'UTC' });
await boss.work(INGEST_PREVIOUS, async () => {
  await ingestLaunches({ db, client: launchClient, log }, { resume: false, list: 'previous' });
  await matchStoredLaunches(db, log);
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
      [INGEST_SATCAT]: INGEST_SATCAT_CRON,
      [INGEST_SWPC]: INGEST_SWPC_CRON,
      [INGEST_LAUNCHES]: INGEST_LAUNCHES_CRON,
      [INGEST_SITES]: INGEST_SITES_CRON,
      [INGEST_PREVIOUS]: INGEST_PREVIOUS_CRON,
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
