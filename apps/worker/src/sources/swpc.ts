/**
 * NOAA Space Weather Prediction Center client (spec ING-07): planetary Kp and the observed
 * 10.7 cm solar radio flux.
 *
 * Source: services.swpc.noaa.gov, read 15 November 2026:
 * - products/noaa-planetary-k-index.json: an array of {time_tag, Kp, a_running,
 *   station_count}, 3-hourly, the last 7 days. Kp is a decimal in thirds (3.33 = 3+).
 * - json/f107_cm_flux.json: an array of {time_tag, frequency, flux, reporting_schedule, ...}
 *   over the last ~40 days, three readings a day ("Morning", "Noon", "Afternoon"). The Noon
 *   reading (20:00 UTC) is the day's official value; flux is in solar flux units
 *   (1 sfu = 1e-22 W m^-2 Hz^-1).
 * - time_tag is "YYYY-MM-DDTHH:MM:SS" with no zone. SWPC's text products state UTC, so it is
 *   read as UTC.
 * No terms of use, rate limit or automated-access policy was found on these pages; the
 * client is polite anyway (docs/data-sources.md). SWPC data are US Government works.
 */
import { z } from 'zod';
import { createPoliteClient, type FetchLike, type PoliteClient, type SourceResponse } from './http.ts';

export const SWPC = 'swpc';

const HOUR_MS = 3_600_000;
/** Kp is published every 3 hours; F10.7 three times a day. One download per 3 hours covers both. */
export const SWPC_REFRESH_MS = 3 * HOUR_MS;
const MIN_SPACING_MS = 10_000;
const CACHE_RETENTION_MS = 30 * 24 * HOUR_MS;

export type SwpcProduct = {
  readonly request: 'kp' | 'f107';
  readonly url: string;
};

export const SWPC_PRODUCTS: readonly SwpcProduct[] = [
  { request: 'kp', url: 'https://services.swpc.noaa.gov/products/noaa-planetary-k-index.json' },
  { request: 'f107', url: 'https://services.swpc.noaa.gov/json/f107_cm_flux.json' },
];

export type SwpcClientOptions = {
  readonly cacheDir: string;
  readonly contact: string | undefined;
  readonly fetch?: FetchLike;
  readonly sleep?: (ms: number) => Promise<void>;
  readonly nowMs?: () => number;
};

export function swpcClient(options: SwpcClientOptions): PoliteClient {
  return createPoliteClient({
    source: SWPC,
    userAgent:
      options.contact === undefined ? 'kaksha-ingest/0.0.0' : `kaksha-ingest/0.0.0 (${options.contact})`,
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

export function fetchProduct(client: PoliteClient, product: SwpcProduct): Promise<SourceResponse> {
  return client.get({
    url: product.url,
    cacheKey: product.request,
    freshForMs: SWPC_REFRESH_MS,
    extension: 'json',
  });
}

const TimeTag = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}$/)
  .transform((t) => `${t}Z`);

const KpRecords = z.array(z.object({ time_tag: TimeTag, Kp: z.number().min(0).max(9) }));
const F107Records = z.array(
  z.object({
    time_tag: TimeTag,
    // Observed daily flux is roughly 60 to 400 sfu across a solar cycle; wider bounds catch only nonsense.
    flux: z.number().positive().max(1000),
    reporting_schedule: z.string(),
  }),
);

export type IndexValue = { readonly timeTag: string; readonly value: number };

/** Parses a product body. Throws (a run error, not a stop) if the shape is not as documented. */
export function parseProduct(request: SwpcProduct['request'], body: string): IndexValue[] {
  const json: unknown = JSON.parse(body);
  if (request === 'kp') return KpRecords.parse(json).map((r) => ({ timeTag: r.time_tag, value: r.Kp }));
  return F107Records.parse(json)
    .filter((r) => r.reporting_schedule === 'Noon')
    .map((r) => ({ timeTag: r.time_tag, value: r.flux }));
}
