/** GET /v1/spacecraft (spec BEY-02, BEY-06): deep-space spacecraft states from JPL Horizons. */
import { ApiError, SpacecraftList, SpacecraftQuery } from '@kaksha/shared';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import type { AppContext } from '../app.ts';
import { spacecraftStates } from '../db/queries.ts';

const DAY_MS = 86_400_000;
const DEFAULT_SPAN_DAYS = 60;
const MAX_SPAN_DAYS = 800;
/** The citation the Horizons manual asks for. */
const CITATION =
  'Giorgini, J. D., and JPL Solar System Dynamics Group, NASA/JPL Horizons On-Line Ephemeris System, https://ssd.jpl.nasa.gov/horizons/';

export const spacecraftRoutes =
  (ctx: AppContext): FastifyPluginAsyncZod =>
  async (app) => {
    app.get(
      '/spacecraft',
      {
        schema: {
          summary: 'Deep-space spacecraft, daily heliocentric states (default: 60 days either side of now)',
          querystring: SpacecraftQuery,
          response: { 200: SpacecraftList, 400: ApiError },
        },
      },
      async (request, reply) => {
        const now = Date.now();
        const { from, to } = request.query;
        const fromMs = from === undefined ? now - DEFAULT_SPAN_DAYS * DAY_MS : Date.parse(from);
        const toMs = to === undefined ? now + DEFAULT_SPAN_DAYS * DAY_MS : Date.parse(to);
        if (!(toMs > fromMs) || toMs - fromMs > MAX_SPAN_DAYS * DAY_MS) {
          return reply.code(400).send({
            error: {
              code: 'invalid-request',
              message: `from must be before to, at most ${MAX_SPAN_DAYS} days apart.`,
            },
          });
        }
        return {
          source: 'JPL Horizons' as const,
          citation: CITATION,
          frame: 'ICRF, heliocentric, geometric' as const,
          items: await spacecraftStates(ctx.db, fromMs, toMs),
        };
      },
    );
  };
