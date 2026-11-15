import { mkdtemp, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createPoliteClient, type PoliteClientOptions, retryAfterMs, SourceStopError } from './http.ts';

const HOUR_MS = 3_600_000;
const REQUEST = {
  url: 'https://example.test/data',
  cacheKey: 'GROUP=test',
  freshForMs: 2 * HOUR_MS,
  extension: 'json',
};

type Call = { url: string; init: RequestInit };

/** A fake clock, fetch and sleep: sleeping advances the clock, so nothing waits for real. */
function harness(responses: (() => Response)[], cacheDir: string, extra: Partial<PoliteClientOptions> = {}) {
  let clockMs = Date.parse('2026-11-12T08:00:00Z');
  const calls: Call[] = [];
  const sleeps: number[] = [];
  const client = createPoliteClient({
    source: 'test',
    userAgent: 'kaksha-ingest/0.0.0 (ops@example.test)',
    cacheDir,
    minSpacingMs: 10_000,
    maxRetries: 2,
    baseBackoffMs: 1000,
    maxRetryAfterMs: 60_000,
    cacheRetentionMs: 24 * HOUR_MS,
    fetch: async (url, init) => {
      calls.push({ url, init });
      const next = responses.shift();
      if (!next) throw new Error('unexpected request');
      return next();
    },
    sleep: async (ms) => {
      sleeps.push(ms);
      clockMs += ms;
    },
    nowMs: () => clockMs,
    ...extra,
  });
  return {
    client,
    calls,
    sleeps,
    advance: (ms: number) => {
      clockMs += ms;
    },
  };
}

const ok =
  (body = '[]') =>
  () =>
    new Response(body, { status: 200 });
const status =
  (code: number, headers: Record<string, string> = {}) =>
  () =>
    new Response(`status ${code}`, { status: code, headers });

let cacheDir: string;
beforeEach(async () => {
  cacheDir = await mkdtemp(join(tmpdir(), 'kaksha-http-'));
});
afterEach(async () => {
  await rm(cacheDir, { recursive: true, force: true });
});

describe('polite client', () => {
  it('sends the User-Agent and does not follow redirects', async () => {
    const h = harness([ok()], cacheDir);
    await h.client.get(REQUEST);
    expect(h.calls[0]?.init.headers).toEqual({ 'User-Agent': 'kaksha-ingest/0.0.0 (ops@example.test)' });
    expect(h.calls[0]?.init.redirect).toBe('manual');
  });

  it('serves a second request inside the fresh window from the disk cache', async () => {
    const h = harness([ok('[1]')], cacheDir);
    const first = await h.client.get(REQUEST);
    h.advance(HOUR_MS);
    const second = await h.client.get(REQUEST);
    expect(h.calls).toHaveLength(1);
    expect(first).toMatchObject({ fromCache: false, httpStatus: 200 });
    expect(second).toMatchObject({ body: '[1]', fromCache: true, httpStatus: null });
    expect(second.fetchedAtMs).toBe(first.fetchedAtMs);
  });

  it('downloads again once the cached copy is older than the fresh window', async () => {
    const h = harness([ok('[1]'), ok('[2]')], cacheDir);
    await h.client.get(REQUEST);
    h.advance(2 * HOUR_MS);
    const second = await h.client.get(REQUEST);
    expect(h.calls).toHaveLength(2);
    expect(second).toMatchObject({ body: '[2]', fromCache: false });
  });

  it('deletes cached copies older than the retention period', async () => {
    const h = harness([ok('[1]'), ok('[2]')], cacheDir);
    await h.client.get(REQUEST);
    h.advance(25 * HOUR_MS);
    await h.client.get(REQUEST);
    expect(await readdir(join(cacheDir, 'test', 'GROUP=test'))).toHaveLength(1);
  });

  it('spaces network requests to one source', async () => {
    const h = harness([ok(), ok()], cacheDir);
    await h.client.get(REQUEST);
    h.advance(3000);
    await h.client.get({ ...REQUEST, cacheKey: 'GROUP=other' });
    expect(h.sleeps).toEqual([7000]);
  });

  it('honours Retry-After seconds on 429, then succeeds', async () => {
    const h = harness([status(429, { 'Retry-After': '30' }), ok('[1]')], cacheDir);
    const result = await h.client.get(REQUEST);
    expect(result.body).toBe('[1]');
    expect(h.sleeps).toContain(30_000);
  });

  it('stops on 429 when Retry-After is longer than it is willing to wait', async () => {
    const h = harness([status(429, { 'Retry-After': '3600' })], cacheDir);
    await expect(h.client.get(REQUEST)).rejects.toMatchObject({ httpStatus: 429 });
    expect(h.calls).toHaveLength(1);
  });

  it.each([301, 403, 404, 500, 503])('stops on HTTP %i without retrying', async (code) => {
    const h = harness([status(code)], cacheDir);
    const attempt = h.client.get(REQUEST);
    await expect(attempt).rejects.toBeInstanceOf(SourceStopError);
    await expect(attempt).rejects.toMatchObject({ httpStatus: code });
    expect(h.calls).toHaveLength(1);
  });

  it('includes the start of the body in the stop message', async () => {
    const h = harness(
      [() => new Response('GP data has not updated since your last download', { status: 403 })],
      cacheDir,
    );
    await expect(h.client.get(REQUEST)).rejects.toThrow(/403: GP data has not updated/);
  });

  it('retries a network failure with exponential backoff, then gives up', async () => {
    const fail = () => {
      throw new TypeError('fetch failed');
    };
    const h = harness([fail, fail, fail], cacheDir);
    await expect(h.client.get(REQUEST)).rejects.toThrow('fetch failed');
    expect(h.calls).toHaveLength(3);
    expect(h.sleeps.filter((ms) => ms === 1000 || ms === 2000)).toEqual([1000, 2000]);
  });

  it('refuses a cache key that could escape the cache directory', async () => {
    const h = harness([], cacheDir);
    await expect(h.client.get({ ...REQUEST, cacheKey: '../etc' })).rejects.toThrow(/Unsafe cache key/);
  });
});

describe('retryAfterMs', () => {
  const now = Date.parse('2026-11-12T08:00:00Z');
  it('reads delay seconds', () => expect(retryAfterMs('120', now)).toBe(120_000));
  it('reads an HTTP date', () => expect(retryAfterMs('Thu, 12 Nov 2026 08:01:00 GMT', now)).toBe(60_000));
  it('treats a past date as no wait', () =>
    expect(retryAfterMs('Thu, 12 Nov 2026 07:00:00 GMT', now)).toBe(0));
  it('ignores garbage', () => expect(retryAfterMs('soon', now)).toBeNull());
  it('returns null when absent', () => expect(retryAfterMs(null, now)).toBeNull());
});
