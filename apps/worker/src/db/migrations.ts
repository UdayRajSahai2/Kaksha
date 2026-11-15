/** The main database's migrations (infra/migrations), applied by the worker (ADR-0004). */
import { readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { migrateSqlFiles } from '@kaksha/shared/migrate';
import { REPO_ROOT } from '../env.ts';
import type { Db } from './connection.ts';

export const MIGRATIONS_DIR = join(REPO_ROOT, 'infra', 'migrations');

/** Applies pending migrations; returns the names applied. Throws on the first failure. */
export async function migrateToLatest(db: Db, schema = 'public'): Promise<string[]> {
  const names = (await readdir(MIGRATIONS_DIR)).filter((n) => n.endsWith('.sql'));
  const files = await Promise.all(
    names.map(async (name) => ({ name, text: await readFile(join(MIGRATIONS_DIR, name), 'utf8') })),
  );
  return migrateSqlFiles(db, files, schema);
}
