/**
 * Launches and launch sites from Launch Library 2 (spec MAP-03, API-04 "SSE for launch
 * updates"):
 * - GET /launches: the upcoming list as the latest LL2 download saw it, with the last day's
 *   status changes and the id to stream from;
 * - GET /launch-sites: the seed crosswalk and LL2 locations;
 * - GET /launches/recent: flown launches with their SATCAT matches (MAP-04);
 * - GET /launches/{id}, /launch-sites/{id}, /vehicles/{id}: detail panels (MAP-05);
 * - GET /launches/stream: Server-Sent Events, one "status" event per status change, with the
 *   change id as the event id, so a reconnecting browser (Last-Event-ID) misses nothing.
 *
 * The stream polls launch_status_changes while anyone is connected; the worker writes that
 * table every 10 minutes, so a change reaches an open page at most about 10 minutes plus
 * POLL_MS after LL2 publishes it.
 */
import type { ServerResponse } from 'node:http';
import {
  ApiError,
  LaunchDetail,
  Launches,
  LaunchIdParams,
  LaunchSites,
  type LaunchStatusChange,
  LaunchStreamQuery,
  Ll2IdParams,
  RecentLaunches,
  SiteDetail,
  VehicleDetail,
} from '@kaksha/shared';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import type { AppContext } from '../app.ts';
import { launchDetail, recentLaunches, siteDetail, vehicleDetail } from '../db/industry.ts';
import { latestLaunchChangeId, launchChangesAfter, launchSites, upcomingLaunches } from '../db/queries.ts';

const POLL_MS = 10_000;
/** A comment line this often keeps proxies from closing an idle stream. */
const HEARTBEAT_MS = 20_000;
/** Browsers reconnect after this long when the stream drops. */
const RETRY_MS = 15_000;
/** Open streams per API process; beyond this new ones get 503 (each holds a socket). */
const MAX_STREAMS = 200;
const BATCH = 200;
const EVENT_ID = /^\d{1,18}$/;
/** Detail panels change at most every 10 minutes (a launch list download). */
const DETAIL_MAX_AGE_S = 60;
const notFound = (what: string) => ({ error: { code: 'not-found', message: `No ${what} with that id.` } });

export type LaunchRouteOptions = { readonly pollMs?: number; readonly heartbeatMs?: number };

type Stream = { cursor: bigint; readonly raw: ServerResponse; readonly heartbeat: NodeJS.Timeout };

function event(change: LaunchStatusChange): string {
  return `id: ${change.id}\nevent: status\ndata: ${JSON.stringify(change)}\n\n`;
}

export const launchRoutes =
  (ctx: AppContext, options: LaunchRouteOptions = {}): FastifyPluginAsyncZod =>
  async (app) => {
    const pollMs = options.pollMs ?? POLL_MS;
    const heartbeatMs = options.heartbeatMs ?? HEARTBEAT_MS;
    const streams = new Set<Stream>();
    let timer: NodeJS.Timeout | null = null;
    let polling = false;

    async function poll() {
      if (polling || streams.size === 0) return;
      polling = true;
      try {
        let from = [...streams].reduce(
          (min, s) => (s.cursor < min ? s.cursor : min),
          BigInt(Number.MAX_SAFE_INTEGER),
        );
        for (;;) {
          const changes = await launchChangesAfter(ctx.db, String(from), BATCH);
          for (const change of changes) {
            const id = BigInt(change.id);
            for (const s of streams) {
              if (id <= s.cursor) continue;
              s.raw.write(event(change));
              s.cursor = id;
            }
            from = id;
          }
          if (changes.length < BATCH) break;
        }
      } catch (error) {
        app.log.error({ err: error }, 'Launch stream poll failed');
      } finally {
        polling = false;
      }
    }

    function close(stream: Stream) {
      clearInterval(stream.heartbeat);
      streams.delete(stream);
      if (streams.size === 0 && timer !== null) {
        clearInterval(timer);
        timer = null;
      }
    }

    // Before the server closes: an open stream would otherwise hold app.close() forever.
    app.addHook('preClose', async () => {
      for (const s of [...streams]) {
        close(s);
        s.raw.end();
      }
    });

    app.get(
      '/launches',
      {
        schema: {
          summary: 'Upcoming orbital launches (Launch Library 2), with recent status changes',
          response: { 200: Launches, 500: ApiError },
        },
      },
      async (_request, reply) => {
        reply.header('Cache-Control', 'public, max-age=60');
        return upcomingLaunches(ctx.db);
      },
    );

    app.get(
      '/launch-sites',
      {
        schema: {
          summary: 'Launch sites: the SATCAT crosswalk seed and Launch Library 2 locations',
          response: { 200: LaunchSites, 500: ApiError },
        },
      },
      async (_request, reply) => {
        reply.header('Cache-Control', 'public, max-age=3600');
        return launchSites(ctx.db);
      },
    );

    app.get(
      '/launches/recent',
      {
        schema: {
          summary:
            'Flown orbital launches Kaksha holds, with the SATCAT objects matched to each (spec MAP-04)',
          response: { 200: RecentLaunches, 500: ApiError },
        },
      },
      async (_request, reply) => {
        reply.header('Cache-Control', `public, max-age=${DETAIL_MAX_AGE_S}`);
        return recentLaunches(ctx.db);
      },
    );

    app.get(
      '/launches/:id',
      {
        schema: {
          summary: 'One launch, with its SATCAT match and objects (spec MAP-05)',
          params: LaunchIdParams,
          response: { 200: LaunchDetail, 400: ApiError, 404: ApiError },
        },
      },
      async (request, reply) => {
        const detail = await launchDetail(ctx.db, request.params.id);
        if (detail === null) return reply.code(404).send(notFound('launch'));
        reply.header('Cache-Control', `public, max-age=${DETAIL_MAX_AGE_S}`);
        return detail;
      },
    );

    app.get(
      '/launch-sites/:id',
      {
        schema: {
          summary: 'One launch site: its launches, and SATCAT counts for its site code (spec MAP-05)',
          params: Ll2IdParams,
          response: { 200: SiteDetail, 400: ApiError, 404: ApiError },
        },
      },
      async (request, reply) => {
        const detail = await siteDetail(ctx.db, request.params.id);
        if (detail === null) return reply.code(404).send(notFound('launch site'));
        reply.header('Cache-Control', `public, max-age=${DETAIL_MAX_AGE_S}`);
        return detail;
      },
    );

    app.get(
      '/vehicles/:id',
      {
        schema: {
          summary:
            'One launch vehicle (LL2 launcher configuration) and its launches Kaksha holds (spec MAP-05)',
          params: Ll2IdParams,
          response: { 200: VehicleDetail, 400: ApiError, 404: ApiError },
        },
      },
      async (request, reply) => {
        const detail = await vehicleDetail(ctx.db, request.params.id);
        if (detail === null) return reply.code(404).send(notFound('vehicle'));
        reply.header('Cache-Control', `public, max-age=${DETAIL_MAX_AGE_S}`);
        return detail;
      },
    );

    app.get(
      '/launches/stream',
      {
        schema: {
          summary: 'Launch status changes as Server-Sent Events (text/event-stream)',
          description:
            'Each change is an event named "status" whose data is a LaunchStatusChange and whose id is the change id. ' +
            'Pass ?after=<lastChangeId from /v1/launches>; on reconnect the browser sends Last-Event-ID, which wins.',
          querystring: LaunchStreamQuery,
          response: { 503: ApiError },
        },
      },
      async (request, reply) => {
        if (streams.size >= MAX_STREAMS) {
          return reply
            .code(503)
            .header('Retry-After', String(RETRY_MS / 1000))
            .send({ error: { code: 'busy', message: 'Too many open launch streams; try again shortly.' } });
        }
        const header = request.headers['last-event-id'];
        const lastEventId =
          typeof header === 'string' && EVENT_ID.test(header.trim()) ? header.trim() : undefined;
        const cursor = BigInt(lastEventId ?? request.query.after ?? (await latestLaunchChangeId(ctx.db)));

        reply.hijack();
        const raw = reply.raw;
        raw.writeHead(200, {
          'Content-Type': 'text/event-stream; charset=utf-8',
          'Cache-Control': 'no-cache, no-transform',
          Connection: 'keep-alive',
          'X-Accel-Buffering': 'no',
        });
        raw.write(`retry: ${RETRY_MS}\n\n`);
        const stream: Stream = {
          cursor,
          raw,
          heartbeat: setInterval(() => raw.write(': keep-alive\n\n'), heartbeatMs),
        };
        streams.add(stream);
        request.raw.on('close', () => close(stream));
        timer ??= setInterval(() => void poll(), pollMs);
        await poll();
      },
    );
  };
