/**
 * CelesTrak GP data client (spec ING-01, ING-05, ING-06).
 *
 * Source: CelesTrak, "A New Way to Obtain GP Data" (celestrak.org/NORAD/documentation/
 * gp-data-formats.php) and the usage policy (celestrak.org/usage-policy.php), both read
 * 12 November 2026:
 * - Queries take the form gp.php?GROUP=<name>&FORMAT=json; FORMAT defaults to CSV.
 * - GP data updates once every 2 hours; a second download of the same group inside one
 *   update returns HTTP 403, and repeated errors get the address firewalled.
 * - Machine clients must stop on any non-200 response and report to a human.
 * - New objects have 6-digit catalogue numbers with no TLE, so OMM JSON is used, not TLE.
 */
import { createPoliteClient, type FetchLike, type PoliteClient, type SourceResponse } from './http.ts';

export const CELESTRAK = 'celestrak';

const HOUR_MS = 3_600_000;
/** CelesTrak's GP update interval (usage policy: "updates are once every 2 hours"). */
export const CELESTRAK_UPDATE_INTERVAL_MS = 2 * HOUR_MS;
const GP_URL = 'https://celestrak.org/NORAD/elements/gp.php';
/** Several group requests run back to back; keep them well apart. */
const MIN_SPACING_MS = 10_000;
const CACHE_RETENTION_MS = 14 * 24 * HOUR_MS;

export type CelestrakClientOptions = {
  readonly cacheDir: string;
  readonly contact: string | undefined;
  readonly fetch?: FetchLike;
  readonly sleep?: (ms: number) => Promise<void>;
  readonly nowMs?: () => number;
};

export function celestrakClient(options: CelestrakClientOptions): PoliteClient {
  return createPoliteClient({
    source: CELESTRAK,
    userAgent: userAgent(options.contact),
    cacheDir: options.cacheDir,
    minSpacingMs: MIN_SPACING_MS,
    maxRetries: 2,
    baseBackoffMs: 30_000,
    maxRetryAfterMs: 10 * 60_000,
    cacheRetentionMs: CACHE_RETENTION_MS,
    ...(options.fetch && { fetch: options.fetch }),
    ...(options.sleep && { sleep: options.sleep }),
    ...(options.nowMs && { nowMs: options.nowMs }),
  });
}

export function userAgent(contact: string | undefined): string {
  return contact === undefined ? 'kaksha-ingest/0.0.0' : `kaksha-ingest/0.0.0 (${contact})`;
}

/** The request key for a group, as stored in ingestion_runs.request and the cache path. */
export function groupRequest(group: string): string {
  return `GROUP=${group}`;
}

export function fetchGroup(client: PoliteClient, group: string): Promise<SourceResponse> {
  return client.get({
    url: `${GP_URL}?GROUP=${encodeURIComponent(group)}&FORMAT=json`,
    cacheKey: groupRequest(group),
    freshForMs: CELESTRAK_UPDATE_INTERVAL_MS,
    extension: 'json',
  });
}

/** A group response is a JSON array of OMM records; anything else is an error for the whole run. */
export function parseGroupBody(body: string): unknown[] {
  let json: unknown;
  try {
    json = JSON.parse(body);
  } catch {
    throw new Error(`Response is not JSON: ${body.slice(0, 120).trim()}`);
  }
  if (!Array.isArray(json)) throw new Error('Response JSON is not an array of OMM records');
  return json;
}
