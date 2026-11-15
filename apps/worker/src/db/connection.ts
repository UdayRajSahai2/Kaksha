import type { Database } from '@kaksha/shared';
import { Kysely, PostgresDialect } from 'kysely';
import pg from 'pg';

export type Db = Kysely<Database>;

/** A small pool: the worker runs one job at a time on an 8 GB laptop. */
const POOL_SIZE = 4;

export function createDb(connectionString: string): Db {
  return new Kysely<Database>({
    dialect: new PostgresDialect({ pool: new pg.Pool({ connectionString, max: POOL_SIZE }) }),
  });
}
