/**
 * SQL fragments shared by the API and the worker (server only: not exported from the package
 * root, so the web bundle never pulls in Kysely).
 */
import { sql } from 'kysely';

/**
 * One key per element set across sources. CelesTrak and Space-Track publish the same 18th SDS
 * element sets but print the epoch to different precision: on 15 November 2026, 91 of 496
 * shared element sets differed by up to 0.86 ms. Readers group by the whole UTC second, then
 * take the CelesTrak row (it sorts first). Genuinely different element sets of one object are
 * hours apart. Use with `.distinctOn(sameElementSet).orderBy(sameElementSet).orderBy('source')`.
 */
export const sameElementSet = sql<number>`floor(extract(epoch from epoch))`;
