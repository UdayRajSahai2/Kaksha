/** The telemetry database (TimescaleDB, infra/telemetry-migrations), written only by the API. */
import { readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { TelemetryDatabase } from '@kaksha/shared';
import { migrateSqlFiles } from '@kaksha/shared/migrate';
import { Kysely, PostgresDialect } from 'kysely';
import pg from 'pg';
import { REPO_ROOT } from '../env.ts';

export type TelemetryDb = Kysely<TelemetryDatabase>;

export const TELEMETRY_MIGRATIONS_DIR = join(REPO_ROOT, 'infra', 'telemetry-migrations');

export function createTelemetryDb(url: string): TelemetryDb {
  return new Kysely<TelemetryDatabase>({
    dialect: new PostgresDialect({ pool: new pg.Pool({ connectionString: url, max: 5 }) }),
  });
}

export async function migrateTelemetry(db: TelemetryDb, schema = 'public'): Promise<string[]> {
  const names = (await readdir(TELEMETRY_MIGRATIONS_DIR)).filter((n) => n.endsWith('.sql'));
  const files = await Promise.all(
    names.map(async (name) => ({ name, text: await readFile(join(TELEMETRY_MIGRATIONS_DIR, name), 'utf8') })),
  );
  return migrateSqlFiles(db, files, schema);
}
