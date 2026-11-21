/**
 * Builds the Fastify app (ADR-0003). Routes are typed from the Zod schemas in
 * packages/shared, which also generate the OpenAPI document (spec API-01).
 */
import compress from '@fastify/compress';
import rateLimit from '@fastify/rate-limit';
import swagger from '@fastify/swagger';
import websocket from '@fastify/websocket';
import type { ApiError } from '@kaksha/shared';
import Fastify, { type FastifyError, type FastifyServerOptions } from 'fastify';
import {
  hasZodFastifySchemaValidationErrors,
  jsonSchemaTransform,
  jsonSchemaTransformObject,
  serializerCompiler,
  validatorCompiler,
  type ZodTypeProvider,
} from 'fastify-type-provider-zod';
import type { Db, Source } from './db/queries.ts';
import { catalogueRoutes } from './routes/catalogue.ts';
import { elementRoutes } from './routes/elements.ts';
import { healthRoutes } from './routes/health.ts';
import { type LaunchRouteOptions, launchRoutes } from './routes/launches.ts';
import { satelliteRoutes } from './routes/satellites.ts';
import { spaceWeatherRoutes } from './routes/space-weather.ts';
import { spacecraftRoutes } from './routes/spacecraft.ts';
import { type TelemetryContext, telemetryRoutes } from './routes/telemetry.ts';

export type AppOptions = {
  readonly db: Db;
  /** Local instance: Space-Track data may be served (spec ING-08). */
  readonly localFeatures: boolean;
  readonly logger: NonNullable<FastifyServerOptions['logger']>;
  readonly rateLimitPerMinute?: number;
  /**
   * Behind a reverse proxy that the public cannot bypass: take the client address from
   * X-Forwarded-For, so rate limits apply per visitor, not per proxy.
   */
  readonly trustProxy?: boolean;
  /** Telemetry routes are registered only when a telemetry database is configured. */
  readonly telemetry?: TelemetryContext;
  /** Poll and heartbeat intervals of the launch stream; tests shorten them. */
  readonly launchStream?: LaunchRouteOptions;
};

export type AppContext = { readonly db: Db; readonly sources: readonly Source[] };

/** Per client address; generous for one visitor's browser, low enough to blunt scraping (API-05). */
const DEFAULT_RATE_LIMIT_PER_MINUTE = 300;

const errorBody = (code: string, message: string, details?: unknown): ApiError => ({
  error: details === undefined ? { code, message } : { code, message, details },
});

export async function buildApp(options: AppOptions) {
  const app = Fastify({
    logger: options.logger,
    trustProxy: options.trustProxy ?? false,
  }).withTypeProvider<ZodTypeProvider>();
  app.setValidatorCompiler(validatorCompiler);
  app.setSerializerCompiler(serializerCompiler);

  await app.register(swagger, {
    openapi: {
      info: {
        title: 'Kaksha API',
        version: '1.0.0',
        description:
          'Orbital operations console API. Screening-grade, not for operational use. ' +
          'Times are UTC; units are in field names; element-dependent values carry epoch and source.',
      },
    },
    transform: jsonSchemaTransform,
    transformObject: jsonSchemaTransformObject,
  });
  await app.register(compress, { threshold: 1024 });
  await app.register(rateLimit, {
    max: options.rateLimitPerMinute ?? DEFAULT_RATE_LIMIT_PER_MINUTE,
    timeWindow: '1 minute',
    // Per client address. An injected WebSocket upgrade has no request.ip; never crash on that.
    keyGenerator: (request) => request.ip ?? request.socket?.remoteAddress ?? 'unknown',
    errorResponseBuilder: (_request, context) => ({
      statusCode: 429,
      code: 'rate-limited',
      message: `Too many requests; try again in ${context.after}.`,
    }),
  });

  app.setErrorHandler((error: FastifyError, request, reply) => {
    if (hasZodFastifySchemaValidationErrors(error)) {
      const details = error.validation.map((v) => ({ path: v.instancePath, message: v.message }));
      return reply
        .code(400)
        .send(errorBody('invalid-request', 'The request does not match the schema.', details));
    }
    const status = typeof error.statusCode === 'number' ? error.statusCode : 500;
    if (status >= 500) {
      request.log.error({ err: error }, 'Request failed');
      return reply.code(500).send(errorBody('internal', 'Internal error.'));
    }
    return reply.code(status).send(errorBody(String(error.code ?? 'error'), error.message));
  });
  app.setNotFoundHandler((request, reply) =>
    reply.code(404).send(errorBody('not-found', `No route ${request.method} ${request.url.split('?')[0]}`)),
  );

  const context: AppContext = {
    db: options.db,
    sources: options.localFeatures ? ['celestrak', 'spacetrack'] : ['celestrak'],
  };
  await app.register(healthRoutes(context), { prefix: '/v1' });
  await app.register(satelliteRoutes(context), { prefix: '/v1' });
  await app.register(elementRoutes(context), { prefix: '/v1' });
  await app.register(spaceWeatherRoutes(context), { prefix: '/v1' });
  await app.register(spacecraftRoutes(context), { prefix: '/v1' });
  await app.register(catalogueRoutes(context), { prefix: '/v1' });
  await app.register(launchRoutes(context, options.launchStream), { prefix: '/v1' });
  if (options.telemetry !== undefined) {
    await app.register(websocket);
    await app.register(telemetryRoutes(options.telemetry), { prefix: '/v1' });
  }
  return app;
}
