/**
 * Telemetry contract tests (docs/QC.md "API"; spec TLM-03 to TLM-06), against TimescaleDB
 * (TELEMETRY_TEST_DATABASE_URL, the Docker container locally and a CI service), in a schema
 * of their own rebuilt from infra/telemetry-migrations.
 */
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { Alarm, Alarms, TelemetryIngestResult, TelemetrySeries } from '@kaksha/shared';
import { encodePacket, encodePayload, KAKSHA_SIM_1 } from '@kaksha/shared/telemetry';
import { sql } from 'kysely';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { buildApp } from './app.ts';
import { createDb, type Db } from './db/queries.ts';
import { REPO_ROOT } from './env.ts';
import { createTelemetryDb, migrateTelemetry, type TelemetryDb } from './telemetry/db.ts';
import { TelemetryService } from './telemetry/service.ts';

const TOKEN = 'test-token-0123456789-abcdefgh';
const SCHEMA = 'telemetry_test';
const hk =
  KAKSHA_SIM_1.packets[0] ??
  (() => {
    throw new Error('no housekeeping packet');
  })();

let tdb: TelemetryDb;
let db: Db;

beforeAll(async () => {
  const envFile = join(REPO_ROOT, '.env');
  if (existsSync(envFile)) process.loadEnvFile(envFile);
  const base = process.env.TELEMETRY_TEST_DATABASE_URL;
  if (!base) throw new Error('TELEMETRY_TEST_DATABASE_URL is not set; run pnpm telemetry:db (docs/QC.md)');
  const url = new URL(base);
  // TimescaleDB is installed in public by the image; the tables go in the test schema.
  url.searchParams.set('options', `-c search_path=${SCHEMA},public`);
  tdb = createTelemetryDb(url.toString());
  await sql.raw(`DROP SCHEMA IF EXISTS ${SCHEMA} CASCADE; CREATE SCHEMA ${SCHEMA}`).execute(tdb);
  await migrateTelemetry(tdb, SCHEMA);
  // The main database is not used by these routes; any reachable URL will do.
  db = createDb(process.env.TEST_DATABASE_URL ?? base);
});
afterAll(async () => {
  await tdb.destroy();
  await db.destroy();
});
beforeEach(async () => {
  await sql`TRUNCATE tm_samples, alarms RESTART IDENTITY`.execute(tdb);
});

const appWith = (service: TelemetryService) =>
  buildApp({ db, localFeatures: false, logger: false, telemetry: { db: tdb, service, ingestToken: TOKEN } });

const nominal = {
  MODE: 1,
  SUN_PRESENT: 1,
  SA_CURRENT_A: 3,
  LOAD_CURRENT_A: 1.4,
  BATT_VOLTAGE_V: 32,
  BATT_SOC_PCT: 95,
  PANEL_TEMP_C: 40,
  BATT_TEMP_C: 18,
  ATT_RATE_DPS: 0.01,
};

/** Packets one second apart from `startMs`, with sequence counts from `firstCount`. */
function packets(startMs: number, frames: Record<string, number>[], firstCount = 0): Buffer {
  const parts = frames.map((values, i) =>
    encodePacket({
      apid: hk.apid,
      sequenceCount: firstCount + i,
      timeMs: startMs + i * 1000,
      payload: encodePayload(hk.parameters, values),
    }),
  );
  return Buffer.concat(parts);
}

const post = (app: Awaited<ReturnType<typeof appWith>>, body: Buffer, token = TOKEN) =>
  app.inject({
    method: 'POST',
    url: '/v1/telemetry/KAKSHA-SIM-1/packets',
    headers: { authorization: `Bearer ${token}`, 'content-type': 'application/octet-stream' },
    payload: body,
  });

describe('POST /v1/telemetry/:spacecraft/packets', () => {
  it('needs the ingest token', async () => {
    const app = await appWith(new TelemetryService(tdb));
    const res = await post(app, packets(Date.now(), [nominal]), 'wrong-token-0123456789-abcdefgh');
    expect(res.statusCode).toBe(401);
    expect(res.json()).toMatchObject({ error: { code: 'unauthorised' } });
  });

  it('decodes, stores every channel and reports what happened', async () => {
    const app = await appWith(new TelemetryService(tdb));
    const res = await post(app, packets(Date.now() - 10_000, [nominal, nominal, nominal]));
    expect(res.statusCode).toBe(202);
    expect(TelemetryIngestResult.parse(res.json())).toEqual({ packets: 3, missed: 0, transitions: 0 });
    const n = await tdb.selectFrom('tm_samples').select(tdb.fn.countAll().as('n')).executeTakeFirstOrThrow();
    expect(Number(n.n)).toBe(3 * hk.parameters.length);
  });

  it('rejects malformed packets with the shared error shape', async () => {
    const app = await appWith(new TelemetryService(tdb));
    const res = await post(app, packets(Date.now(), [nominal]).subarray(0, 10));
    expect(res.statusCode).toBe(400);
    expect(res.json()).toMatchObject({ error: { code: 'invalid-packet' } });
  });

  it('raises, escalates and clears one alarm, records a sequence gap, and acknowledges', async () => {
    const app = await appWith(new TelemetryService(tdb));
    const t0 = Date.now() - 60_000;
    const low = (v: number) => ({ ...nominal, BATT_VOLTAGE_V: v });
    await post(app, packets(t0, [nominal, low(29.5), low(27.5), low(29.5), nominal]));
    // Packets 5 to 7 lost on the link.
    await post(app, packets(t0 + 8000, [nominal], 8));

    const all = Alarms.parse((await app.inject('/v1/telemetry/KAKSHA-SIM-1/alarms')).json());
    expect(all.synthetic).toBe(true);
    const voltage = all.items.find((a) => a.channel === 'BATT_VOLTAGE_V');
    expect(voltage).toMatchObject({ rule: 'limit', severity: 'red' });
    expect(Date.parse(voltage?.clearedAt ?? '') - Date.parse(voltage?.raisedAt ?? '')).toBe(3000);
    const gap = all.items.find((a) => a.rule === 'sequence-gap');
    expect(gap).toMatchObject({ channel: 'APID_100', value: 3 });
    expect(all.items).toHaveLength(2);

    const acked = Alarm.parse(
      (await app.inject({ method: 'POST', url: `/v1/telemetry/alarms/${voltage?.id}/ack` })).json(),
    );
    expect(acked.ackedAt).not.toBeNull();
    const open = Alarms.parse(
      (await app.inject('/v1/telemetry/KAKSHA-SIM-1/alarms?state=unacknowledged')).json(),
    );
    expect(open.items.map((a) => a.rule)).toEqual(['sequence-gap']);
  });
});

describe('GET /v1/telemetry/:spacecraft/series', () => {
  it('returns one channel ascending with its unit, raw within the hour', async () => {
    const app = await appWith(new TelemetryService(tdb));
    await post(app, packets(Date.now() - 5000, [nominal, { ...nominal, PANEL_TEMP_C: 41 }]));
    const body = TelemetrySeries.parse(
      (await app.inject('/v1/telemetry/KAKSHA-SIM-1/series?channel=PANEL_TEMP_C&minutes=5')).json(),
    );
    expect(body).toMatchObject({ unit: '°C', resolution: '1 s', synthetic: true });
    expect(body.points.map((p) => p.value)).toEqual([40, 41]);
  });

  it('is a 404 for a channel not in the dictionary, and a 400 for a bad window', async () => {
    const app = await appWith(new TelemetryService(tdb));
    expect((await app.inject('/v1/telemetry/KAKSHA-SIM-1/series?channel=NOPE')).statusCode).toBe(404);
    expect((await app.inject('/v1/telemetry/KAKSHA-SIM-1/series?channel=MODE&minutes=2000')).statusCode).toBe(
      400,
    );
  });
});

describe('WS /v1/telemetry/:spacecraft/stream', () => {
  it('pushes frames and alarm changes, labelled synthetic', async () => {
    const service = new TelemetryService(tdb);
    const app = await appWith(service);
    await app.ready();
    const ws = await app.injectWS('/v1/telemetry/KAKSHA-SIM-1/stream');
    const messages: { type: string; synthetic: boolean }[] = [];
    ws.on('message', (data: Buffer) => messages.push(JSON.parse(data.toString())));
    await post(app, packets(Date.now() - 2000, [nominal, { ...nominal, BATT_VOLTAGE_V: 27 }]));
    await new Promise((resolve) => setTimeout(resolve, 50));
    ws.terminate();
    expect(messages.map((m) => m.type).sort()).toEqual(['alarm', 'frame']);
    expect(messages.every((m) => m.synthetic)).toBe(true);
  });
});
