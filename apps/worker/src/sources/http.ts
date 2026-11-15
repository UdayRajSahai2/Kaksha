/**
 * The polite HTTP client every data source goes through (spec ING-05, docs/data-sources.md):
 *
 * - Disk cache: every response body is kept gzipped under data/raw/<source>/<key>/. A request
 *   for a key whose newest cached copy is younger than `freshForMs` is served from disk, so a
 *   source is never asked for the same data twice inside its update interval.
 * - Rate limit: network requests to one source are spaced at least `minSpacingMs` apart.
 * - User-Agent: names the client, plus a contact address when one is configured.
 * - Backoff: network failures and HTTP 429 are retried a few times, waiting `Retry-After`
 *   when the source sends it and exponential backoff otherwise.
 * - Stop: any other non-200 status (including redirects, 403, 404 and 5xx) throws
 *   `SourceStopError` at once, with no retry. CelesTrak's usage policy asks clients to stop
 *   on any non-200 response and report to a human; repeated errors get an address firewalled.
 */
import { mkdir, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { gunzipSync, gzipSync } from 'node:zlib';

export type FetchLike = (url: string, init: RequestInit) => Promise<Response>;

export type PoliteClientOptions = {
  readonly source: string;
  readonly userAgent: string;
  readonly cacheDir: string;
  readonly minSpacingMs: number;
  readonly maxRetries: number;
  readonly baseBackoffMs: number;
  /** A `Retry-After` longer than this stops instead of waiting. */
  readonly maxRetryAfterMs: number;
  /** Cached copies older than this are deleted after each write. */
  readonly cacheRetentionMs: number;
  readonly fetch?: FetchLike;
  readonly sleep?: (ms: number) => Promise<void>;
  readonly nowMs?: () => number;
};

export type SourceResponse = {
  readonly body: string;
  readonly fetchedAtMs: number;
  readonly fromCache: boolean;
  /** 200 for a network response; null when served from the cache. */
  readonly httpStatus: number | null;
};

export type GetRequest = {
  readonly url: string;
  /** Cache directory name for this request, e.g. 'GROUP=active'. */
  readonly cacheKey: string;
  readonly freshForMs: number;
  /** File extension for the cached body, e.g. 'json'. */
  readonly extension: string;
  /** Extra request headers, e.g. a session cookie. Never part of the cache key. */
  readonly headers?: Readonly<Record<string, string>>;
};

export type PostResponse = { readonly body: string; readonly setCookies: readonly string[] };

/** The source answered with a status that means "do not ask again"; a human should look. */
export class SourceStopError extends Error {
  readonly httpStatus: number;
  constructor(source: string, httpStatus: number, bodyExcerpt: string) {
    super(`${source} answered HTTP ${httpStatus}: ${bodyExcerpt}`);
    this.name = 'SourceStopError';
    this.httpStatus = httpStatus;
  }
}

export type PoliteClient = {
  readonly get: (request: GetRequest) => Promise<SourceResponse>;
  /** A form POST (e.g. a login). Never cached; same spacing, retry and stop rules. */
  readonly post?: (url: string, form: URLSearchParams) => Promise<PostResponse>;
};

const BODY_EXCERPT_CHARS = 300;
const SAFE_KEY = /^[A-Za-z0-9=._-]+$/;

export function createPoliteClient(options: PoliteClientOptions): PoliteClient {
  const doFetch: FetchLike = options.fetch ?? ((url, init) => fetch(url, init));
  const sleep = options.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
  const nowMs = options.nowMs ?? Date.now;
  let lastRequestAtMs = Number.NEGATIVE_INFINITY;

  async function spaced<T>(request: () => Promise<T>): Promise<T> {
    const waitMs = lastRequestAtMs + options.minSpacingMs - nowMs();
    if (waitMs > 0) await sleep(waitMs);
    lastRequestAtMs = nowMs();
    return request();
  }

  async function get(request: GetRequest): Promise<SourceResponse> {
    if (!SAFE_KEY.test(request.cacheKey)) throw new Error(`Unsafe cache key ${request.cacheKey}`);
    const dir = join(options.cacheDir, options.source, request.cacheKey);
    const cached = await newestCached(dir);
    if (cached !== null && nowMs() - cached.fetchedAtMs < request.freshForMs) {
      const body = gunzipSync(await readFile(join(dir, cached.file))).toString('utf8');
      return { body, fetchedAtMs: cached.fetchedAtMs, fromCache: true, httpStatus: null };
    }

    const response = await politeFetch(request.url, {
      headers: { ...request.headers, 'User-Agent': options.userAgent },
      redirect: 'manual',
    });
    const body = await response.text();
    const fetchedAtMs = nowMs();
    await store(dir, fetchedAtMs, request.extension, body);
    return { body, fetchedAtMs, fromCache: false, httpStatus: 200 };
  }

  async function post(url: string, form: URLSearchParams): Promise<PostResponse> {
    const response = await politeFetch(url, {
      method: 'POST',
      body: form,
      headers: { 'User-Agent': options.userAgent },
      redirect: 'manual',
    });
    return { body: await response.text(), setCookies: response.headers.getSetCookie() };
  }

  /** Resolves with a 200 response; retries network errors and 429; throws SourceStopError otherwise. */
  async function politeFetch(url: string, init: RequestInit): Promise<Response> {
    for (let attempt = 0; ; attempt++) {
      const canRetry = attempt < options.maxRetries;
      const backoffMs = options.baseBackoffMs * 2 ** attempt;
      let response: Response;
      try {
        response = await spaced(() => doFetch(url, init));
      } catch (error) {
        if (!canRetry) throw error;
        await sleep(backoffMs);
        continue;
      }
      if (response.status === 200) return response;
      const excerpt = (await response.text()).slice(0, BODY_EXCERPT_CHARS).trim();
      if (response.status === 429 && canRetry) {
        const waitMs = retryAfterMs(response.headers.get('retry-after'), nowMs()) ?? backoffMs;
        if (waitMs <= options.maxRetryAfterMs) {
          await sleep(waitMs);
          continue;
        }
      }
      throw new SourceStopError(options.source, response.status, excerpt);
    }
  }

  async function store(dir: string, fetchedAtMs: number, extension: string, body: string) {
    await mkdir(dir, { recursive: true });
    await writeFile(join(dir, `${fileStamp(fetchedAtMs)}.${extension}.gz`), gzipSync(body));
    for (const entry of await cachedFiles(dir)) {
      if (fetchedAtMs - entry.fetchedAtMs > options.cacheRetentionMs) await rm(join(dir, entry.file));
    }
  }

  return { get, post };
}

/** `Retry-After` is either delay seconds or an HTTP date (RFC 9110, section 10.2.3). */
export function retryAfterMs(header: string | null, nowMs: number): number | null {
  if (header === null) return null;
  const trimmed = header.trim();
  if (/^\d+$/.test(trimmed)) return Number(trimmed) * 1000;
  const at = Date.parse(trimmed);
  return Number.isNaN(at) ? null : Math.max(0, at - nowMs);
}

// File names are the fetch time in UTC with ':' replaced (Windows forbids it in names).
function fileStamp(ms: number): string {
  return new Date(ms).toISOString().replaceAll(':', '-');
}

function parseStamp(file: string): number {
  const iso = file.slice(0, 24).replace(/T(\d{2})-(\d{2})-(\d{2})/, 'T$1:$2:$3');
  return Date.parse(iso);
}

type CachedFile = { readonly file: string; readonly fetchedAtMs: number };

async function cachedFiles(dir: string): Promise<CachedFile[]> {
  let names: string[];
  try {
    names = await readdir(dir);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return [];
    throw error;
  }
  return names
    .filter((file) => file.endsWith('.gz'))
    .map((file) => ({ file, fetchedAtMs: parseStamp(file) }))
    .filter((entry) => !Number.isNaN(entry.fetchedAtMs))
    .sort((a, b) => a.fetchedAtMs - b.fetchedAtMs);
}

async function newestCached(dir: string): Promise<CachedFile | null> {
  return (await cachedFiles(dir)).at(-1) ?? null;
}
