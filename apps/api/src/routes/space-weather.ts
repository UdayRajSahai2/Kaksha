/** GET /v1/space-weather (spec ING-07): observed Kp and F10.7 from NOAA SWPC. */
import { ApiError, SpaceWeather, SpaceWeatherQuery } from '@kaksha/shared';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import type { AppContext } from '../app.ts';
import { spaceWeather } from '../db/queries.ts';

export const spaceWeatherRoutes =
  (ctx: AppContext): FastifyPluginAsyncZod =>
  async (app) => {
    app.get(
      '/space-weather',
      {
        schema: {
          summary: 'Observed planetary Kp and 10.7 cm solar flux',
          querystring: SpaceWeatherQuery,
          response: { 200: SpaceWeather, 400: ApiError },
        },
      },
      async (request) => spaceWeather(ctx.db, request.query.days, Date.now()),
    );
  };
