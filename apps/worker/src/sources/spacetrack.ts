/**
 * Space-Track client for element-set history (spec ING-08, week 9). LOCAL ONLY: its data
 * never reaches the public repo, API or demo (docs/data-sources.md).
 *
 * Source: Space-Track, "API Use Guidelines" (space-track.org/documentation), read 12 November 2026:
 * - "Limit API queries to less than 30 requests per 1 minute(s) and 300 requests per 1 hour(s)".
 * - GP_HISTORY: "1 / lifetime" per object. "Once you download an object's history, you need to
 *   store it on your own servers; do not download it again."
 * - "Do not send hundreds of individual /class/gp/ ... queries ... with one request per
 *   satellite": catalogue numbers are batched, comma-separated, in one query.
 * - Query paths are /basicspacedata/query/class/<class>/<FIELD>/<value>/.../format/<fmt>.
 * The login endpoint and form fields (POST /ajaxauth/login with identity and password; a
 * session cookie in reply) are behind Space-Track's login-gated documentation; they follow
 * the widely used community clients and are checked on every login: anything but a session
 * cookie stops the run.
 */
import { createPoliteClient, type FetchLike, type PoliteClient, type SourceResponse } from './http.ts';

export const SPACETRACK = 'spacetrack';
const BASE_URL = 'https://www.space-track.org';
/** 300 requests per hour is one every 12 s; 13 s keeps a margin. */
const MIN_SPACING_MS = 13_000;
/** Raw history stays on disk: Space-Track asks that it be stored, not downloaded again. */
const CACHE_RETENTION_MS = 10 * 365 * 24 * 3_600_000;
/** Objects per gp_history query: keeps each response to a few megabytes. */
export const OBJECTS_PER_QUERY = 25;

export type SpacetrackCredentials = { readonly identity: string; readonly password: string };

export type SpacetrackClientOptions = {
  readonly cacheDir: string;
  readonly contact: string | undefined;
  readonly fetch?: FetchLike;
  readonly sleep?: (ms: number) => Promise<void>;
  readonly nowMs?: () => number;
};

export function spacetrackClient(options: SpacetrackClientOptions): PoliteClient {
  return createPoliteClient({
    source: SPACETRACK,
    userAgent:
      options.contact === undefined ? 'kaksha-ingest/0.0.0' : `kaksha-ingest/0.0.0 (${options.contact})`,
    cacheDir: options.cacheDir,
    minSpacingMs: MIN_SPACING_MS,
    maxRetries: 1,
    baseBackoffMs: 60_000,
    maxRetryAfterMs: 10 * 60_000,
    cacheRetentionMs: CACHE_RETENTION_MS,
    ...(options.fetch && { fetch: options.fetch }),
    ...(options.sleep && { sleep: options.sleep }),
    ...(options.nowMs && { nowMs: options.nowMs }),
  });
}

/** Logs in and returns the Cookie header value for later queries. Throws if no session results. */
export async function login(client: PoliteClient, credentials: SpacetrackCredentials): Promise<string> {
  if (client.post === undefined) throw new Error('This client cannot log in');
  const form = new URLSearchParams({ identity: credentials.identity, password: credentials.password });
  const response = await client.post(`${BASE_URL}/ajaxauth/login`, form);
  const cookies = response.setCookies.map((c) => c.split(';')[0] ?? '').filter((c) => c.includes('='));
  // A failed login answers 200 with a JSON body such as {"Login":"Failed"} and no session.
  if (cookies.length === 0 || /failed/i.test(response.body)) {
    throw new Error(`Space-Track login failed: ${response.body.slice(0, 120)}`);
  }
  return cookies.join('; ');
}

export async function logout(client: PoliteClient, cookie: string): Promise<void> {
  await client.get({
    url: `${BASE_URL}/ajaxauth/logout`,
    cacheKey: 'logout',
    freshForMs: 0,
    extension: 'txt',
    headers: { Cookie: cookie },
  });
}

/** History of a batch of objects with epochs after `since` (ISO date), oldest first. */
export function fetchHistory(
  client: PoliteClient,
  cookie: string,
  noradIds: readonly number[],
  sinceIsoDate: string,
): Promise<SourceResponse> {
  const ids = [...noradIds].sort((a, b) => a - b);
  const path = [
    'basicspacedata/query/class/gp_history',
    `NORAD_CAT_ID/${ids.join(',')}`,
    `EPOCH/%3E${sinceIsoDate}`,
    'orderby/NORAD_CAT_ID%20asc,EPOCH%20asc',
    'format/json',
  ].join('/');
  return client.get({
    url: `${BASE_URL}/${path}`,
    cacheKey: `gp_history_${ids[0]}-${ids.at(-1)}_n${ids.length}_since${sinceIsoDate}`,
    // Cached copies are reused for good: history is downloaded once (see above).
    freshForMs: Number.POSITIVE_INFINITY,
    extension: 'json',
    headers: { Cookie: cookie },
  });
}

const NUMERIC_FIELDS = [
  'MEAN_MOTION',
  'ECCENTRICITY',
  'INCLINATION',
  'RA_OF_ASC_NODE',
  'ARG_OF_PERICENTER',
  'MEAN_ANOMALY',
  'NORAD_CAT_ID',
  'ELEMENT_SET_NO',
  'REV_AT_EPOCH',
  'BSTAR',
  'MEAN_MOTION_DOT',
  'MEAN_MOTION_DDOT',
  'EPHEMERIS_TYPE',
  'SEMIMAJOR_AXIS',
  'PERIOD',
  'APOAPSIS',
  'PERIAPSIS',
  'GP_ID',
] as const;

/**
 * Space-Track's documentation does not say whether JSON numbers arrive as numbers or strings,
 * so numeric fields written as decimal strings are converted. Anything else is left for
 * validation to reject.
 */
export function normaliseRecord(raw: unknown): unknown {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return raw;
  const record: Record<string, unknown> = { ...raw };
  for (const key of NUMERIC_FIELDS) {
    const value = record[key];
    if (typeof value === 'string' && /^[-+]?(\d+\.?\d*|\.\d+)([eE][-+]?\d+)?$/.test(value.trim())) {
      record[key] = Number(value);
    }
  }
  return record;
}

const HOUR_MS = 3_600_000;
/**
 * The full GP catalogue and the public CDM list are each fetched at most every 8 hours, well
 * inside Space-Track's guidance for the catalogue (no more than once an hour).
 */
export const SPACETRACK_SNAPSHOT_MS = 8 * HOUR_MS;

/**
 * Latest element set of every object on orbit with an epoch in the last 30 days, in one
 * request: the whole-catalogue query in Space-Track's API guidelines.
 */
export function fetchLatestCatalogue(client: PoliteClient, cookie: string): Promise<SourceResponse> {
  const path = [
    'basicspacedata/query/class/gp',
    'decay_date/null-val',
    'epoch/%3Enow-30',
    'orderby/norad_cat_id',
    'format/json',
  ].join('/');
  return client.get({
    url: `${BASE_URL}/${path}`,
    cacheKey: 'gp_catalogue',
    freshForMs: SPACETRACK_SNAPSHOT_MS,
    extension: 'json',
    headers: { Cookie: cookie },
  });
}

/** Public conjunction data messages currently published (class cdm_public), by TCA. */
export function fetchPublicCdms(client: PoliteClient, cookie: string): Promise<SourceResponse> {
  return client.get({
    url: `${BASE_URL}/basicspacedata/query/class/cdm_public/orderby/TCA%20asc/format/json`,
    cacheKey: 'cdm_public',
    freshForMs: SPACETRACK_SNAPSHOT_MS,
    extension: 'json',
    headers: { Cookie: cookie },
  });
}
