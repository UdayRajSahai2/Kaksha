/**
 * For contract tests: a fresh Postgres schema inside TEST_DATABASE_URL with the tables from
 * infra/migrations. The API never migrates (apps/worker owns `pnpm db:migrate`); tests apply
 * the same SQL files directly.
 */
import { existsSync } from 'node:fs';
import { readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { sql } from 'kysely';
import { REPO_ROOT } from '../env.ts';
import { createDb, type Db } from './queries.ts';

export async function freshTestSchema(schema: string): Promise<Db> {
  if (!/^[a-z_]+$/.test(schema)) throw new Error(`Bad schema name ${schema}`);
  const envFile = join(REPO_ROOT, '.env');
  if (existsSync(envFile)) process.loadEnvFile(envFile);
  const base = process.env.TEST_DATABASE_URL;
  if (!base) throw new Error('TEST_DATABASE_URL is not set; copy .env.example to .env (docs/QC.md)');

  const url = new URL(base);
  url.searchParams.set('options', `-c search_path=${schema}`);
  const db = createDb(url.toString());
  // Schema setup takes turns with the worker's test files (apps/worker/src/db/test-database.ts):
  // a DROP SCHEMA during their migrator's table introspection fails it.
  await db.connection().execute(async (conn) => {
    await sql`SELECT pg_advisory_lock(hashtext(${TEST_SCHEMA_LOCK}))`.execute(conn);
    try {
      await sql.raw(`DROP SCHEMA IF EXISTS ${schema} CASCADE; CREATE SCHEMA ${schema}`).execute(conn);
      const dir = join(REPO_ROOT, 'infra', 'migrations');
      for (const file of (await readdir(dir)).filter((f) => f.endsWith('.sql')).sort()) {
        await sql.raw(await readFile(join(dir, file), 'utf8')).execute(conn);
      }
    } finally {
      await sql`SELECT pg_advisory_unlock(hashtext(${TEST_SCHEMA_LOCK}))`.execute(conn);
    }
  });
  return db;
}

/** Advisory lock name for test schema setup; the same string is used in apps/worker. */
const TEST_SCHEMA_LOCK = 'kaksha-test-schema-setup';
