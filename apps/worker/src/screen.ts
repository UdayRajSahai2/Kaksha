/**
 * `pnpm screen [--sat 25544] [--days 3]`: conjunction screening for one primary, or for the
 * default primaries (spec CONJ-05), from now. Writes the conjunctions table.
 */
import { parseArgs } from 'node:util';
import { createDb } from './db/connection.ts';
import { loadEnv, log } from './env.ts';
import { loadCatalogue, SCREENING_PRIMARIES, screenPrimary } from './jobs/screen-conjunctions.ts';

const { values } = parseArgs({ options: { sat: { type: 'string' }, days: { type: 'string' } } });
const primaries = values.sat === undefined ? SCREENING_PRIMARIES : [Number(values.sat)];
const days = values.days === undefined ? undefined : Number(values.days);
if (primaries.some((p) => !Number.isInteger(p) || p <= 0))
  throw new Error('--sat must be a catalogue number');
if (days !== undefined && !(days > 0 && days <= 7)) throw new Error('--days must be between 0 and 7');

const env = loadEnv();
const db = createDb(env.DATABASE_URL);
try {
  const catalogue = await loadCatalogue(db);
  log.info({ objects: catalogue.length }, 'Catalogue loaded for screening');
  const fromMs = Date.now();
  for (const primaryId of primaries) {
    await screenPrimary(db, log, primaryId, catalogue, fromMs, days === undefined ? {} : { days });
  }
} finally {
  await db.destroy();
}
