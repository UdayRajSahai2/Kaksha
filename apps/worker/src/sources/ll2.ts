/**
 * The Space Devs Launch Library 2 client (spec MAP-03): upcoming launches and launch sites.
 *
 * Terms and limits, read 21 November 2026 (docs/data-sources.md):
 * - ll.thespacedevs.com/2.3.0/schema/: "free to use, it is subject to rate limiting (15 calls
 *   per hour) for non-authenticated requests"; lldev.thespacedevs.com is for development
 *   ("stale and limited data but is not subject to any rate limits").
 * - github.com/TheSpaceDevs/Tutorials, faqs/faq_LL2.md: "up to 15 API calls per hour (per IP)";
 *   "consider setting up a cache updated within the 15 calls per hour limit"; a User-Agent of
 *   the form `<AppName>/<Version> (<ContactInfoOrWebsite>)` is asked for. Times are ISO 8601 UTC.
 * - No terms of use, licence or attribution requirement is published (thespacedevs.com/terms
 *   answers 404). Kaksha credits LL2 anyway and serves only what it derives, not bulk copies.
 *
 * Kaksha keeps to at most LL2_REQUESTS_PER_HOUR of LL2's 15, counted from its own
 * ingestion_runs (jobs/ingest-ll2.ts), leaving room for a person using the same address. One
 * request a run, never retried: the next scheduled run is the retry. Any non-200 answer
 * (429 included) stops LL2 ingestion until `pnpm ingest --resume`.
 */
import { LL2_RUNS } from '@kaksha/shared';
import { z } from 'zod';
import { userAgent } from './celestrak.ts';
import { createPoliteClient, type FetchLike, type PoliteClient, type SourceResponse } from './http.ts';

export const LL2 = LL2_RUNS.source;
const BASE = 'https://ll.thespacedevs.com/2.3.0';

/** LL2's published limit for requests without an API key, per hour per address. */
export const LL2_PUBLISHED_LIMIT_PER_HOUR = 15;
/** Kaksha's own ceiling, below the published limit. */
export const LL2_REQUESTS_PER_HOUR = 10;
/** LL2's largest page (schema: "max 100"). */
const PAGE_LIMIT = 100;

const MINUTE_MS = 60_000;
const HOUR_MS = 60 * MINUTE_MS;

export const LAUNCHES_REQUEST = LL2_RUNS.launches;
/**
 * The nearest 100 orbital launches by NET. LL2's upcoming list keeps a launch for 24 hours
 * after its NET, so the result of a launch (Success, Failure) is seen too. Mode `normal`
 * carries the pad and its coordinates; `list` does not.
 */
export const LAUNCHES_URL = `${BASE}/launches/upcoming/?limit=${PAGE_LIMIT}&mode=normal&include_suborbital=false&ordering=net`;
/** Fetched every 10 minutes; a rerun inside 9 minutes is served from the disk cache. */
export const LAUNCHES_FRESH_MS = 9 * MINUTE_MS;

export const PREVIOUS_REQUEST = LL2_RUNS.previous;
/**
 * The latest 100 orbital launches that have flown, newest first: what launch-to-object
 * matching (spec MAP-04) works on, since the upcoming list drops a launch 24 hours after NET.
 * At 2026's rate (about one orbital launch a day) this reaches back about three months.
 */
export const PREVIOUS_URL = `${BASE}/launches/previous/?limit=${PAGE_LIMIT}&mode=normal&include_suborbital=false&ordering=-net`;
/** Fetched daily; a rerun inside 20 hours is served from the disk cache. */
export const PREVIOUS_FRESH_MS = 20 * HOUR_MS;

/**
 * One page of flown orbital launches with NET in [fromIso, toIso), oldest first: the
 * validation set for the matcher (docs/validation/launch-matching.md). A fixed window keeps the
 * cache key stable, so a rerun of the validation asks LL2 nothing.
 */
export function windowRequest(fromDate: string, toDate: string, page: number) {
  return {
    url: `${BASE}/launches/previous/?limit=${PAGE_LIMIT}&offset=${page * PAGE_LIMIT}&mode=normal&include_suborbital=false&ordering=net&net__gte=${fromDate}T00:00:00Z&net__lt=${toDate}T00:00:00Z`,
    cacheKey: `launches-window-${fromDate}-${toDate}-p${page}`,
  };
}

export const SITES_REQUEST = LL2_RUNS.sites;
export const SITES_URL = `${BASE}/locations/?limit=${PAGE_LIMIT}&mode=normal`;
/** Sites change rarely: at most one download in 20 hours. */
export const SITES_FRESH_MS = 20 * HOUR_MS;

export type Ll2ClientOptions = {
  readonly cacheDir: string;
  readonly contact: string | undefined;
  readonly fetch?: FetchLike;
  readonly sleep?: (ms: number) => Promise<void>;
  readonly nowMs?: () => number;
};

export function ll2Client(options: Ll2ClientOptions): PoliteClient {
  return createPoliteClient({
    source: LL2,
    userAgent: userAgent(options.contact),
    cacheDir: options.cacheDir,
    minSpacingMs: 10_000,
    maxRetries: 0,
    baseBackoffMs: 0,
    maxRetryAfterMs: 0,
    cacheRetentionMs: 24 * HOUR_MS,
    ...(options.fetch && { fetch: options.fetch }),
    ...(options.sleep && { sleep: options.sleep }),
    ...(options.nowMs && { nowMs: options.nowMs }),
  });
}

export function fetchLaunches(client: PoliteClient): Promise<SourceResponse> {
  return client.get({
    url: LAUNCHES_URL,
    cacheKey: LAUNCHES_REQUEST,
    freshForMs: LAUNCHES_FRESH_MS,
    extension: 'json',
  });
}

export function fetchPrevious(client: PoliteClient): Promise<SourceResponse> {
  return client.get({
    url: PREVIOUS_URL,
    cacheKey: PREVIOUS_REQUEST,
    freshForMs: PREVIOUS_FRESH_MS,
    extension: 'json',
  });
}

/** A validation window page; kept 30 days, since flown launches change little. */
export function fetchWindow(
  client: PoliteClient,
  fromDate: string,
  toDate: string,
  page: number,
): Promise<SourceResponse> {
  return client.get({
    ...windowRequest(fromDate, toDate, page),
    freshForMs: 30 * 24 * HOUR_MS,
    extension: 'json',
  });
}

export function fetchSites(client: PoliteClient): Promise<SourceResponse> {
  return client.get({
    url: SITES_URL,
    cacheKey: SITES_REQUEST,
    freshForMs: SITES_FRESH_MS,
    extension: 'json',
  });
}

/** A COSPAR launch designator: launch year, then the launch's number in that year. */
const LAUNCH_DESIGNATOR = /^\d{4}-\d{3}$/;

const Page = z.object({ count: z.int().nonnegative(), results: z.array(z.unknown()) });
const utc = z.iso.datetime({ offset: true }).transform((v) => new Date(v).toISOString());
const Coded = z.object({ id: z.int(), abbrev: z.string().min(1), name: z.string().min(1) });
const latDeg = z.number().min(-90).max(90);
const lonDeg = z.number().min(-180).max(180);

const Launch = z.object({
  id: z.uuid(),
  name: z.string().min(1),
  /** COSPAR launch designator (YYYY-NNN) as LL2 records it; null until LL2 adds it. */
  launch_designator: z.string().nullable().optional(),
  status: Coded,
  net: utc,
  net_precision: Coded.nullable().optional(),
  window_start: utc.nullable().optional(),
  window_end: utc.nullable().optional(),
  last_updated: utc,
  launch_service_provider: z.object({ name: z.string() }).nullable().optional(),
  rocket: z
    .object({
      configuration: z.object({ id: z.int(), name: z.string(), full_name: z.string().nullable().optional() }),
    })
    .nullable()
    .optional(),
  mission: z
    .object({ name: z.string(), orbit: z.object({ abbrev: z.string() }).nullable().optional() })
    .nullable()
    .optional(),
  pad: z
    .object({
      id: z.int(),
      name: z.string(),
      latitude: latDeg.nullable().optional(),
      longitude: lonDeg.nullable().optional(),
      location: z.object({ id: z.int() }).nullable().optional(),
    })
    .nullable()
    .optional(),
});

const Location = z.object({
  id: z.int(),
  name: z.string().min(1),
  celestial_body: z.object({ name: z.string() }),
  active: z.boolean(),
  country: z.object({ alpha_3_code: z.string() }).nullable().optional(),
  latitude: latDeg.nullable(),
  longitude: lonDeg.nullable(),
  timezone_name: z.string().nullable().optional(),
});

export type LaunchRow = {
  readonly id: string;
  readonly name: string;
  readonly ll2_designator: string | null;
  readonly status_id: number;
  readonly status_abbrev: string;
  readonly status_name: string;
  readonly net: string;
  readonly net_precision_id: number | null;
  readonly net_precision_abbrev: string | null;
  readonly net_precision_name: string | null;
  readonly window_start: string | null;
  readonly window_end: string | null;
  readonly provider_name: string | null;
  readonly rocket_config_id: number | null;
  readonly rocket_name: string | null;
  readonly mission_name: string | null;
  readonly orbit_abbrev: string | null;
  readonly ll2_pad_id: number | null;
  readonly pad_name: string | null;
  readonly pad_lat_deg: number | null;
  readonly pad_lon_deg: number | null;
  readonly ll2_location_id: number | null;
  readonly ll2_last_updated: string;
};

export type SiteRow = {
  readonly ll2_location_id: number;
  readonly name: string;
  readonly country_code: string | null;
  readonly lat_deg: number;
  readonly lon_deg: number;
  readonly timezone_name: string | null;
  readonly active: boolean;
};

export type Parsed<T> = {
  readonly rows: T[];
  readonly rejected: { index: number; reason: string }[];
  /** How many results LL2 has in all; more than rows + rejected means a page was not read. */
  readonly count: number;
  /** Valid records left out on purpose (sites off Earth or without coordinates). */
  readonly skipped: number;
};

/** A body that is not an LL2 page, or where most records fail, is an error for the whole run. */
function parsePage<T>(body: string, what: string, toRow: (raw: unknown) => T | 'skip'): Parsed<T> {
  const page = Page.safeParse(JSON.parse(body));
  if (!page.success) throw new Error(`LL2 ${what} answer is not a results page`);
  const rows: T[] = [];
  const rejected: { index: number; reason: string }[] = [];
  let skipped = 0;
  page.data.results.forEach((raw, index) => {
    try {
      const row = toRow(raw);
      if (row === 'skip') skipped++;
      else rows.push(row);
    } catch (error) {
      const reason =
        error instanceof z.ZodError
          ? `${error.issues[0]?.path.join('.')}: ${error.issues[0]?.message}`
          : String(error);
      rejected.push({ index, reason });
    }
  });
  if (rejected.length > rows.length) {
    throw new Error(
      `LL2 ${what}: rejected ${rejected.length} of ${page.data.results.length}: ${rejected[0]?.reason}`,
    );
  }
  return { rows, rejected, count: page.data.count, skipped };
}

export function parseLaunches(body: string): Parsed<LaunchRow> {
  return parsePage(body, 'launches', (raw) => {
    const l = Launch.parse(raw);
    const lat = l.pad?.latitude ?? null;
    const lon = l.pad?.longitude ?? null;
    return {
      id: l.id,
      name: l.name,
      // Kept only in LL2's documented form; anything else is treated as not given.
      ll2_designator:
        l.launch_designator && LAUNCH_DESIGNATOR.test(l.launch_designator) ? l.launch_designator : null,
      status_id: l.status.id,
      status_abbrev: l.status.abbrev,
      status_name: l.status.name,
      net: l.net,
      net_precision_id: l.net_precision?.id ?? null,
      net_precision_abbrev: l.net_precision?.abbrev ?? null,
      net_precision_name: l.net_precision?.name ?? null,
      window_start: l.window_start ?? null,
      window_end: l.window_end ?? null,
      provider_name: l.launch_service_provider?.name ?? null,
      rocket_config_id: l.rocket?.configuration.id ?? null,
      rocket_name: l.rocket ? (l.rocket.configuration.full_name ?? l.rocket.configuration.name) : null,
      mission_name: l.mission?.name ?? null,
      orbit_abbrev: l.mission?.orbit?.abbrev ?? null,
      ll2_pad_id: l.pad?.id ?? null,
      pad_name: l.pad?.name ?? null,
      // A pad position is kept only whole: one coordinate without the other is no position.
      pad_lat_deg: lat !== null && lon !== null ? lat : null,
      pad_lon_deg: lat !== null && lon !== null ? lon : null,
      ll2_location_id: l.pad?.location?.id ?? null,
      ll2_last_updated: l.last_updated,
    };
  });
}

/** Sites on Earth with both coordinates; LL2 also lists lunar landing sites and "Air launch". */
export function parseSites(body: string): Parsed<SiteRow> {
  return parsePage(body, 'locations', (raw) => {
    const s = Location.parse(raw);
    if (s.celestial_body.name !== 'Earth' || s.latitude === null || s.longitude === null) return 'skip';
    return {
      ll2_location_id: s.id,
      name: s.name,
      country_code: s.country?.alpha_3_code ?? null,
      lat_deg: s.latitude,
      lon_deg: s.longitude,
      timezone_name: s.timezone_name ?? null,
      active: s.active,
    };
  });
}
