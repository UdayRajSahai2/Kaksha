/**
 * Telemetry (spec TLM-04 to TLM-06, API-04 "WS telemetry"):
 * - POST /telemetry/{spacecraft}/packets: CCSDS packets from the simulator, behind a shared
 *   token, so only the simulator can write;
 * - GET  /telemetry/{spacecraft}/series: one channel over time;
 * - GET  /telemetry/{spacecraft}/alarms and POST /telemetry/alarms/{id}/ack;
 * - GET  /telemetry/{spacecraft}/stream: WebSocket, the latest frame at most once a second
 *   plus alarm changes as they happen.
 * Every response says the data are synthetic (spec TLM-01).
 */
import { timingSafeEqual } from 'node:crypto';
import {
  Alarm,
  AlarmIdParams,
  Alarms,
  AlarmsQuery,
  ApiError,
  SpacecraftParams,
  TelemetryIngestResult,
  TelemetrySeries,
  TelemetrySeriesQuery,
} from '@kaksha/shared';
import { PacketError } from '@kaksha/shared/telemetry';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { sql } from 'kysely';
import type { TelemetryDb } from '../telemetry/db.ts';
import { type TelemetryService, UnknownApidError } from '../telemetry/service.ts';

export type TelemetryContext = {
  readonly db: TelemetryDb;
  readonly service: TelemetryService;
  readonly ingestToken: string;
};

/** A second of 1 Hz housekeeping is about 30 octets; 64 KiB is over half an hour of backlog. */
const INGEST_BODY_LIMIT = 64 * 1024;
const RAW_LIMIT_MINUTES = 60;

const err = (code: string, message: string) => ({ error: { code, message } });
const utc = (column: string) =>
  sql<string>`to_char(${sql.ref(column)} AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"')`;

function tokenMatches(header: string | undefined, token: string): boolean {
  const given = Buffer.from(header?.startsWith('Bearer ') ? header.slice(7) : '');
  const expected = Buffer.from(token);
  return given.length === expected.length && timingSafeEqual(given, expected);
}

export const telemetryRoutes =
  (ctx: TelemetryContext): FastifyPluginAsyncZod =>
  async (app) => {
    app.addContentTypeParser(
      'application/octet-stream',
      { parseAs: 'buffer', bodyLimit: INGEST_BODY_LIMIT },
      (_request, body, done) => done(null, body),
    );

    app.post(
      '/telemetry/:spacecraft/packets',
      {
        schema: {
          summary: 'Ingest CCSDS Space Packets (simulator only; bearer token)',
          params: SpacecraftParams,
          response: { 202: TelemetryIngestResult, 400: ApiError, 401: ApiError, 404: ApiError },
        },
      },
      async (request, reply) => {
        if (!tokenMatches(request.headers.authorization, ctx.ingestToken)) {
          return reply.code(401).send(err('unauthorised', 'A valid ingest token is required.'));
        }
        const { spacecraft } = request.params;
        if (!ctx.service.has(spacecraft))
          return reply.code(404).send(err('not-found', `No spacecraft ${spacecraft}.`));
        if (!(request.body instanceof Buffer) || request.body.length === 0) {
          return reply.code(400).send(err('invalid-request', 'Send packets as application/octet-stream.'));
        }
        try {
          return reply.code(202).send(await ctx.service.ingest(spacecraft, new Uint8Array(request.body)));
        } catch (error) {
          if (
            error instanceof PacketError ||
            error instanceof UnknownApidError ||
            error instanceof RangeError
          ) {
            return reply.code(400).send(err('invalid-packet', error.message));
          }
          throw error;
        }
      },
    );

    app.get(
      '/telemetry/:spacecraft/series',
      {
        schema: {
          summary: 'One telemetry channel over the last minutes (synthetic spacecraft)',
          params: SpacecraftParams,
          querystring: TelemetrySeriesQuery,
          response: { 200: TelemetrySeries, 400: ApiError, 404: ApiError },
        },
      },
      async (request, reply) => {
        const { spacecraft } = request.params;
        const { channel, minutes } = request.query;
        const parameter = ctx.service
          .dictionary(spacecraft)
          ?.packets.flatMap((p) => p.parameters)
          .find((p) => p.name === channel);
        if (parameter === undefined) {
          return reply.code(404).send(err('not-found', `No channel ${channel} on ${spacecraft}.`));
        }
        const since = new Date(Date.now() - minutes * 60_000);
        if (minutes <= RAW_LIMIT_MINUTES) {
          const rows = await ctx.db
            .selectFrom('tm_samples')
            .select(['value'])
            .select(utc('time').as('t'))
            .where('spacecraft', '=', spacecraft)
            .where('channel', '=', channel)
            .where('time', '>=', since)
            .orderBy('time')
            .execute();
          return {
            spacecraft,
            synthetic: true as const,
            channel,
            unit: parameter.unit,
            resolution: '1 s' as const,
            points: rows.map((r) => ({ time: r.t, value: r.value, min: null, max: null })),
          };
        }
        const rows = await ctx.db
          .selectFrom('tm_1min')
          .select(['avg_value', 'min_value', 'max_value'])
          .select(utc('bucket').as('t'))
          .where('spacecraft', '=', spacecraft)
          .where('channel', '=', channel)
          .where('bucket', '>=', since)
          .orderBy('bucket')
          .execute();
        return {
          spacecraft,
          synthetic: true as const,
          channel,
          unit: parameter.unit,
          resolution: '1 min' as const,
          points: rows.map((r) => ({ time: r.t, value: r.avg_value, min: r.min_value, max: r.max_value })),
        };
      },
    );

    app.get(
      '/telemetry/:spacecraft/alarms',
      {
        schema: {
          summary: 'Alarm history, newest first (synthetic spacecraft)',
          params: SpacecraftParams,
          querystring: AlarmsQuery,
          response: { 200: Alarms, 400: ApiError, 404: ApiError },
        },
      },
      async (request, reply) => {
        const { spacecraft } = request.params;
        if (!ctx.service.has(spacecraft))
          return reply.code(404).send(err('not-found', `No spacecraft ${spacecraft}.`));
        let query = selectAlarms(ctx.db).where('spacecraft', '=', spacecraft);
        if (request.query.state === 'open') query = query.where('cleared_at', 'is', null);
        if (request.query.state === 'unacknowledged') query = query.where('acked_at', 'is', null);
        const rows = await query
          .orderBy('raised_at', 'desc')
          .orderBy('id', 'desc')
          .limit(request.query.limit)
          .execute();
        return { spacecraft, synthetic: true as const, items: rows.map(toAlarm) };
      },
    );

    app.post(
      '/telemetry/alarms/:id/ack',
      {
        schema: {
          summary: 'Acknowledge an alarm (synthetic spacecraft; anyone may acknowledge on the demo)',
          params: AlarmIdParams,
          response: { 200: Alarm, 400: ApiError, 404: ApiError },
        },
      },
      async (request, reply) => {
        await ctx.db
          .updateTable('alarms')
          .set({ acked_at: new Date().toISOString() })
          .where('id', '=', request.params.id)
          .where('acked_at', 'is', null)
          .execute();
        const row = await selectAlarms(ctx.db).where('id', '=', request.params.id).executeTakeFirst();
        return row === undefined ? reply.code(404).send(err('not-found', 'No such alarm.')) : toAlarm(row);
      },
    );

    app.get(
      '/telemetry/:spacecraft/stream',
      { websocket: true, schema: { hide: true } },
      (socket, request) => {
        const parsed = SpacecraftParams.safeParse(request.params);
        const spacecraft = parsed.success ? parsed.data.spacecraft : '';
        if (!ctx.service.has(spacecraft)) {
          socket.close(1008, 'unknown spacecraft');
          return;
        }
        const unsubscribe = ctx.service.subscribe(spacecraft, (event) => {
          if (socket.readyState === socket.OPEN) socket.send(JSON.stringify({ synthetic: true, ...event }));
        });
        socket.on('close', unsubscribe);
      },
    );
  };

function selectAlarms(db: TelemetryDb) {
  return db
    .selectFrom('alarms')
    .select(['id', 'spacecraft', 'channel', 'rule', 'severity', 'value', 'message'])
    .select([utc('raised_at').as('raised'), utc('cleared_at').as('cleared'), utc('acked_at').as('acked')]);
}

function toAlarm(r: Awaited<ReturnType<ReturnType<typeof selectAlarms>['executeTakeFirstOrThrow']>>): Alarm {
  return {
    id: r.id,
    spacecraft: r.spacecraft,
    channel: r.channel,
    rule: r.rule,
    severity: r.severity,
    raisedAt: r.raised,
    clearedAt: r.cleared ?? null,
    ackedAt: r.acked ?? null,
    value: r.value,
    message: r.message,
  };
}
