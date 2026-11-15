/**
 * Applies numbered SQL migrations with Kysely's Migrator (ADR-0004). Server only: not
 * exported from the package root, so the web bundle never pulls in Kysely. Forward-only:
 * each file is one `up`, applied once in its own transaction, in name order. The caller reads
 * the files (this package has no Node types): the main database's infra/migrations in
 * apps/worker, the telemetry database's infra/telemetry-migrations in apps/api.
 */
import { type Kysely, sql } from 'kysely';
import { type Migration, Migrator } from 'kysely/migration';

const MIGRATION_FILE = /^\d{4}_[a-z0-9_]+\.sql$/;

export type MigrationFile = { readonly name: string; readonly text: string };

/**
 * Applies pending migrations; returns the names applied. Throws on the first failure or a
 * badly named file. `schema` names where Kysely keeps its bookkeeping tables.
 */
export async function migrateSqlFiles(
  // biome-ignore lint/suspicious/noExplicitAny: the migrator works on any database's schema.
  db: Kysely<any>,
  files: readonly MigrationFile[],
  schema = 'public',
): Promise<string[]> {
  const migrations: Record<string, Migration> = {};
  for (const { name, text } of [...files].sort((a, b) => a.name.localeCompare(b.name))) {
    if (!MIGRATION_FILE.test(name))
      throw new Error(`Migration ${name} must be named NNNN_lowercase_words.sql`);
    // No parameters, so pg sends it as a simple query and several statements are allowed.
    migrations[name.replace(/\.sql$/, '')] = { up: async (tx) => void (await sql.raw(text).execute(tx)) };
  }
  const migrator = new Migrator({
    db,
    provider: { getMigrations: async () => migrations },
    migrationTableSchema: schema,
  });
  const { error, results = [] } = await migrator.migrateToLatest();
  if (error !== undefined) {
    const failed = results.find((r) => r.status === 'Error')?.migrationName ?? 'unknown';
    throw new Error(`Migration ${failed} failed`, { cause: error });
  }
  return results.map((r) => r.migrationName);
}
