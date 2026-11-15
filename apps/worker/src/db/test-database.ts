/**
 * For integration tests: a fresh Postgres schema per test file inside TEST_DATABASE_URL, so
 * test files can run in parallel and nothing outside their own schema is touched.
 */
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { sql } from 'kysely';
import { REPO_ROOT } from '../env.ts';
import { createDb, type Db } from './connection.ts';
import { migrateToLatest } from './migrations.ts';

export async function freshTestSchema(schema: string): Promise<Db> {
  if (!/^[a-z_]+$/.test(schema)) throw new Error(`Bad schema name ${schema}`);
  const envFile = join(REPO_ROOT, '.env');
  if (existsSync(envFile)) process.loadEnvFile(envFile);
  const base = process.env.TEST_DATABASE_URL;
  if (!base) throw new Error('TEST_DATABASE_URL is not set; copy .env.example to .env (docs/QC.md)');

  const url = new URL(base);
  url.searchParams.set('options', `-c search_path=${schema}`);
  const db = createDb(url.toString());

  // Kysely's migrator introspects every table in the database; a DROP SCHEMA in another test
  // file at that moment fails it with "relation ... does not exist". One advisory lock, shared
  // with apps/api's helper, makes schema setup take turns; the tests still run in parallel.
  const admin = createDb(base);
  try {
    await admin.connection().execute(async (conn) => {
      await sql`SELECT pg_advisory_lock(hashtext(${TEST_SCHEMA_LOCK}))`.execute(conn);
      try {
        await sql.raw(`DROP SCHEMA IF EXISTS ${schema} CASCADE; CREATE SCHEMA ${schema}`).execute(conn);
        await migrateToLatest(db, schema);
      } finally {
        await sql`SELECT pg_advisory_unlock(hashtext(${TEST_SCHEMA_LOCK}))`.execute(conn);
      }
    });
  } finally {
    await admin.destroy();
  }
  return db;
}

/** Advisory lock name for test schema setup; the same string is used in apps/api. */
const TEST_SCHEMA_LOCK = 'kaksha-test-schema-setup';
