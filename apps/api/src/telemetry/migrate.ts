/** `pnpm telemetry:migrate`: applies infra/telemetry-migrations to TELEMETRY_DATABASE_URL. */
import { loadEnv } from '../env.ts';
import { createTelemetryDb, migrateTelemetry } from './db.ts';

const env = loadEnv();
if (env.TELEMETRY_DATABASE_URL === undefined) throw new Error('Set TELEMETRY_DATABASE_URL in .env');
const db = createTelemetryDb(env.TELEMETRY_DATABASE_URL);
try {
  const applied = await migrateTelemetry(db);
  process.stdout.write(
    `Telemetry migrations applied: ${applied.length === 0 ? 'none pending' : applied.join(', ')}\n`,
  );
} finally {
  await db.destroy();
}
