/**
 * GET /v1/elements/latest: the newest element set of every object, for the globe's
 * propagation workers (spec API-02, API-04, WEB-02). About 17,000 objects, 4 MB of JSON,
 * gzipped by @fastify/compress. ETag changes only when ingestion adds rows, so a browser
 * revalidates with If-None-Match and gets 304 between ingestion runs.
 */
import { ApiError, LatestElements } from '@kaksha/shared';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';
import type { AppContext } from '../app.ts';
import { dataVersion, latestElements } from '../db/queries.ts';

/** Browsers may reuse the response this long before revalidating; ingestion runs every 2 h. */
const MAX_AGE_S = 300;

export const elementRoutes =
  (ctx: AppContext): FastifyPluginAsyncZod =>
  async (app) => {
    // One cached body per data version: the query and serialisation run once per ingestion.
    let cached: { etag: string; body: LatestElements } | null = null;

    app.get(
      '/elements/latest',
      {
        schema: {
          summary: 'Latest element set of every object',
          response: {
            200: LatestElements,
            304: z.void().meta({ description: 'Not modified since the ETag in If-None-Match' }),
            500: ApiError,
          },
        },
      },
      async (request, reply) => {
        const etag = `W/"elements-${await dataVersion(ctx.db)}-${ctx.sources.join('+')}"`;
        reply.header('ETag', etag).header('Cache-Control', `public, max-age=${MAX_AGE_S}`);
        if (request.headers['if-none-match'] === etag) return reply.code(304).send();
        if (cached?.etag !== etag) {
          const items = await latestElements(ctx.db, ctx.sources);
          cached = { etag, body: { generatedAt: new Date().toISOString(), count: items.length, items } };
        }
        return cached.body;
      },
    );
  };
