/** GET /v1/health (spec OPS-01): database reachability and ingestion lag. */
import { ApiError, Health } from '@kaksha/shared';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { sql } from 'kysely';
import type { AppContext } from '../app.ts';
import { lastIngestion } from '../db/queries.ts';

/** Ingestion runs every 2 hours; three missed runs means something is wrong. */
const MAX_HEALTHY_LAG_S = 6 * 3600;

export const healthRoutes =
  (ctx: AppContext): FastifyPluginAsyncZod =>
  async (app) => {
    app.get(
      '/health',
      {
        schema: {
          summary: 'Service health',
          response: { 200: Health, 503: Health, 500: ApiError },
        },
      },
      async (_request, reply) => {
        try {
          await sql`SELECT 1`.execute(ctx.db);
        } catch {
          return reply
            .code(503)
            .send({ status: 'degraded', database: 'down', lastIngestion: null, ingestionLagS: null });
        }
        const last = await lastIngestion(ctx.db);
        const finishedAt = last?.finished_at ?? null;
        const lagS = finishedAt === null ? null : Math.round((Date.now() - finishedAt.getTime()) / 1000);
        const healthy = lagS !== null && lagS <= MAX_HEALTHY_LAG_S;
        return reply.code(200).send({
          status: healthy ? 'ok' : 'degraded',
          database: 'ok',
          lastIngestion:
            last && finishedAt
              ? {
                  source: last.source,
                  request: last.request,
                  status: last.status,
                  finishedAt: finishedAt.toISOString(),
                }
              : null,
          ingestionLagS: lagS,
        });
      },
    );
  };
