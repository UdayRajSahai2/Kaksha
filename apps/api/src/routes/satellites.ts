/** Satellite search, detail, element history, events, decay and conjunctions (spec API-04). */
import {
  DECAY_MODEL_VERSION,
  DETECTOR_VERSION,
  SCREENING_MODEL_VERSION,
  satelliteFromOmm,
} from '@kaksha/astro';
import {
  ApiError,
  Conjunctions,
  Czml,
  CzmlQuery,
  DecayResponse,
  DerivedHistory,
  ElementHistory,
  ElementHistoryQuery,
  NoradIdParams,
  OrbitEvents,
  ommFromElementSet,
  SatelliteDetail,
  SatelliteSearchQuery,
  SatelliteSearchResult,
} from '@kaksha/shared';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import type { AppContext } from '../app.ts';
import { czmlDocument } from '../czml.ts';
import {
  conjunctions,
  decayEstimate,
  derivedHistory,
  elementHistory,
  orbitEvents,
  satelliteDetail,
  searchSatellites,
} from '../db/queries.ts';

const notFound = (noradId: number) => ({
  error: { code: 'not-found', message: `No element sets for catalogue number ${noradId}.` },
});

export const satelliteRoutes =
  (ctx: AppContext): FastifyPluginAsyncZod =>
  async (app) => {
    app.get(
      '/satellites',
      {
        schema: {
          summary: 'Search satellites by catalogue number or name',
          querystring: SatelliteSearchQuery,
          response: { 200: SatelliteSearchResult, 400: ApiError },
        },
      },
      async (request) => searchSatellites(ctx.db, ctx.sources, request.query),
    );

    app.get(
      '/satellites/:noradId',
      {
        schema: {
          summary: 'One satellite with its latest element set',
          params: NoradIdParams,
          response: { 200: SatelliteDetail, 400: ApiError, 404: ApiError },
        },
      },
      async (request, reply) => {
        const detail = await satelliteDetail(ctx.db, ctx.sources, request.params.noradId);
        return detail ?? reply.code(404).send(notFound(request.params.noradId));
      },
    );

    app.get(
      '/satellites/:noradId/elements',
      {
        schema: {
          summary: 'Element-set history, ascending by epoch',
          params: NoradIdParams,
          querystring: ElementHistoryQuery,
          response: { 200: ElementHistory, 400: ApiError, 404: ApiError },
        },
      },
      async (request, reply) => {
        const history = await elementHistory(ctx.db, ctx.sources, request.params.noradId, request.query);
        if (
          history.items.length === 0 &&
          request.query.from === undefined &&
          request.query.to === undefined
        ) {
          return reply.code(404).send(notFound(request.params.noradId));
        }
        return history;
      },
    );

    app.get(
      '/satellites/:noradId/derived',
      {
        schema: {
          summary: 'Derived mean elements over time (tracked objects only)',
          params: NoradIdParams,
          response: { 200: DerivedHistory, 400: ApiError },
        },
      },
      async (request) => derivedHistory(ctx.db, ctx.sources, request.params.noradId),
    );

    app.get(
      '/satellites/:noradId/events',
      {
        schema: {
          summary: 'Detected manoeuvres (statistical; see Known limits)',
          params: NoradIdParams,
          response: { 200: OrbitEvents, 400: ApiError },
        },
      },
      async (request) => orbitEvents(ctx.db, ctx.sources, request.params.noradId, DETECTOR_VERSION),
    );

    app.get(
      '/satellites/:noradId/decay',
      {
        schema: {
          summary: 'Reentry range from the decay estimator (tracked objects only; see Known limits)',
          params: NoradIdParams,
          response: { 200: DecayResponse, 400: ApiError },
        },
      },
      async (request) => decayEstimate(ctx.db, ctx.sources, request.params.noradId, DECAY_MODEL_VERSION),
    );

    app.get(
      '/satellites/:noradId/conjunctions',
      {
        schema: {
          summary:
            'Close approaches from the latest screening of this primary (miss distance only; see Known limits)',
          params: NoradIdParams,
          response: { 200: Conjunctions, 400: ApiError },
        },
      },
      async (request) => conjunctions(ctx.db, ctx.sources, request.params.noradId, SCREENING_MODEL_VERSION),
    );

    app.get(
      '/satellites/:noradId/czml',
      {
        schema: {
          summary: 'Predicted path as CZML for Cesium (Earth-fixed, metres, every 60 s)',
          params: NoradIdParams,
          querystring: CzmlQuery,
          response: { 200: Czml, 400: ApiError, 404: ApiError },
        },
      },
      async (request, reply) => {
        const detail = await satelliteDetail(ctx.db, ctx.sources, request.params.noradId);
        if (detail === null) return reply.code(404).send(notFound(request.params.noradId));
        const e = detail.latest;
        let satellite: ReturnType<typeof satelliteFromOmm>;
        try {
          satellite = satelliteFromOmm(ommFromElementSet(e));
        } catch {
          return reply
            .code(404)
            .send({ error: { code: 'not-propagable', message: 'SGP4 cannot load this element set.' } });
        }
        reply.header('content-disposition', `attachment; filename="kaksha-${e.noradId}.czml"`);
        return czmlDocument(satellite, {
          noradId: e.noradId,
          name: e.objectName ?? `Catalogue ${e.noradId}`,
          // Start on the whole minute, so repeated downloads line up.
          fromMs: Math.floor(Date.now() / 60_000) * 60_000,
          hours: request.query.hours,
          stepS: 60,
          source: e.source,
          epoch: e.epoch,
        });
      },
    );
  };
