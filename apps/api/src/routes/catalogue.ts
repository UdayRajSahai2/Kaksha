/**
 * GET /v1/catalogue/summary and /v1/catalogue/objects (spec MAP-01, MAP-02): counts and
 * per-object status from CelesTrak SATCAT, the single status source. Both carry the source
 * and the download time. Cached per data version with an ETag, like /elements/latest.
 * GET /v1/catalogue/objects/{noradId} and /v1/catalogue/owners/{code}: the satellite and
 * country (owner) detail panels (spec MAP-05).
 */
import {
  ApiError,
  CatalogueObjects,
  CatalogueSummary,
  NoradIdParams,
  OwnerDetail,
  OwnerParams,
  SatcatObjectDetail,
} from '@kaksha/shared';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';
import type { AppContext } from '../app.ts';
import { ownerDetail, satcatObjectDetail } from '../db/industry.ts';
import { catalogueObjects, catalogueSummary, dataVersion } from '../db/queries.ts';

/** Browsers may reuse a response this long before revalidating; SATCAT updates daily. */
const MAX_AGE_S = 300;
const NOT_MODIFIED = z.void().meta({ description: 'Not modified since the ETag in If-None-Match' });

export const catalogueRoutes =
  (ctx: AppContext): FastifyPluginAsyncZod =>
  async (app) => {
    let summary: { etag: string; body: CatalogueSummary } | null = null;
    let objects: { etag: string; body: CatalogueObjects } | null = null;

    app.get(
      '/catalogue/summary',
      {
        schema: {
          summary: 'Catalogue counts by status, type and owner (CelesTrak SATCAT)',
          response: { 200: CatalogueSummary, 304: NOT_MODIFIED, 500: ApiError },
        },
      },
      async (request, reply) => {
        const etag = `W/"satcat-summary-${await dataVersion(ctx.db)}"`;
        reply.header('ETag', etag).header('Cache-Control', `public, max-age=${MAX_AGE_S}`);
        if (request.headers['if-none-match'] === etag) return reply.code(304).send();
        if (summary?.etag !== etag) summary = { etag, body: await catalogueSummary(ctx.db) };
        return summary.body;
      },
    );

    app.get(
      '/catalogue/objects',
      {
        schema: {
          summary: 'Status, type and owner of every object in orbit (CelesTrak SATCAT)',
          response: { 200: CatalogueObjects, 304: NOT_MODIFIED, 500: ApiError },
        },
      },
      async (request, reply) => {
        const etag = `W/"satcat-objects-${await dataVersion(ctx.db)}"`;
        reply.header('ETag', etag).header('Cache-Control', `public, max-age=${MAX_AGE_S}`);
        if (request.headers['if-none-match'] === etag) return reply.code(304).send();
        if (objects?.etag !== etag) objects = { etag, body: await catalogueObjects(ctx.db) };
        return objects.body;
      },
    );

    app.get(
      '/catalogue/objects/:noradId',
      {
        schema: {
          summary: 'One catalogued object, with the launch matched to it (CelesTrak SATCAT, spec MAP-05)',
          params: NoradIdParams,
          response: { 200: SatcatObjectDetail, 400: ApiError, 404: ApiError },
        },
      },
      async (request, reply) => {
        const detail = await satcatObjectDetail(ctx.db, request.params.noradId);
        if (detail === null) {
          return reply.code(404).send({
            error: {
              code: 'not-found',
              message: `No SATCAT entry for catalogue number ${request.params.noradId}.`,
            },
          });
        }
        reply.header('Cache-Control', `public, max-age=${MAX_AGE_S}`);
        return detail;
      },
    );

    app.get(
      '/catalogue/owners/:code',
      {
        schema: {
          summary: 'One SATCAT owner, a country or an organisation: counts and launch sites (spec MAP-05)',
          params: OwnerParams,
          response: { 200: OwnerDetail, 400: ApiError, 404: ApiError },
        },
      },
      async (request, reply) => {
        const detail = await ownerDetail(ctx.db, request.params.code);
        if (detail === null) {
          return reply.code(404).send({
            error: { code: 'not-found', message: `No SATCAT objects with owner ${request.params.code}.` },
          });
        }
        reply.header('Cache-Control', `public, max-age=${MAX_AGE_S}`);
        return detail;
      },
    );
  };
