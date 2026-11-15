/** `pnpm db:migrate`: applies pending migrations to DATABASE_URL. */
import { createDb } from './db/connection.ts';
import { migrateToLatest } from './db/migrations.ts';
import { loadEnv, log } from './env.ts';

const db = createDb(loadEnv().DATABASE_URL);
try {
  const applied = await migrateToLatest(db);
  log.info({ applied }, applied.length === 0 ? 'Database already up to date' : 'Migrations applied');
} finally {
  await db.destroy();
}
