/**
 * `pnpm sim [--speed 1] [--scenario demo|nominal] [--api http://127.0.0.1:3000]`: runs
 * KAKSHA-SIM-1 (synthetic, spec TLM-01) and posts its CCSDS packets to the API every second.
 * --speed packs that many simulated seconds into each real second (the demo scenario's 8
 * hours take 8 minutes at --speed 60), starting in the past so that simulated time catches up
 * with the clock as the run ends. The scenario repeats; the sequence counter carries on.
 * Undelivered packets are kept and retried, up to a few minutes' worth.
 */
import { existsSync } from 'node:fs';
import { parseArgs } from 'node:util';
import { encodePacket, encodePayload, KAKSHA_SIM_1, SEQUENCE_COUNT_MODULO } from '@kaksha/shared/telemetry';
import { pino } from 'pino';
import { z } from 'zod';
import { demoScenario, type Fault, SPACECRAFT, simulate } from './model.ts';

const SCENARIO_S = 8 * 3600;
const MAX_BACKLOG_OCTETS = 48 * 1024;

const log = pino({ name: 'kaksha-telemetry-sim' });
const root = new URL('../../../.env', import.meta.url);
if (existsSync(root)) process.loadEnvFile(root);

const { values } = parseArgs({
  options: {
    speed: { type: 'string', default: '1' },
    scenario: { type: 'string', default: 'demo' },
    api: { type: 'string', default: process.env.KAKSHA_API_URL ?? 'http://127.0.0.1:3000' },
  },
});
const options = z
  .object({
    speed: z.coerce.number().int().min(1).max(600),
    scenario: z.enum(['demo', 'nominal']),
    api: z.url(),
    token: z.string().min(24, 'Set TELEMETRY_INGEST_TOKEN in .env (24 characters or more)'),
  })
  .parse({ ...values, token: process.env.TELEMETRY_INGEST_TOKEN });

const hk =
  KAKSHA_SIM_1.packets[0] ??
  (() => {
    throw new Error('The dictionary has no housekeeping packet');
  })();
const url = `${options.api}/v1/telemetry/${SPACECRAFT}/packets`;

let counterOffset = 0;
let backlog: Uint8Array[] = [];
/**
 * Simulated time must never run ahead of the clock (the ground would see packets from the
 * future). A run at --speed N starts far enough back that it reaches the present as it ends.
 */
const runStartMs = (nowMs: number) => nowMs - (SCENARIO_S * 1000 * (options.speed - 1)) / options.speed;
let frames = startRun(runStartMs(Date.now()));

function startRun(startMs: number) {
  const faults: Fault[] = options.scenario === 'demo' ? demoScenario(startMs) : [];
  log.info(
    { scenario: options.scenario, speed: options.speed, startedAt: new Date(startMs).toISOString() },
    'Scenario started',
  );
  return simulate(startMs, SCENARIO_S, faults, startMs % 1_000_000);
}

async function tick() {
  for (let i = 0; i < options.speed; i++) {
    let next = frames.next();
    if (next.done) {
      counterOffset = (counterOffset + SCENARIO_S) % SEQUENCE_COUNT_MODULO;
      frames = startRun(runStartMs(Date.now()));
      next = frames.next();
    }
    if (next.done || next.value.dropped) continue;
    const f = next.value;
    backlog.push(
      encodePacket({
        apid: hk.apid,
        sequenceCount: (f.sequenceCount + counterOffset) % SEQUENCE_COUNT_MODULO,
        timeMs: f.timeMs,
        payload: encodePayload(hk.parameters, f.values),
      }),
    );
  }
  let octets = backlog.reduce((n, p) => n + p.length, 0);
  while (octets > MAX_BACKLOG_OCTETS) octets -= backlog.shift()?.length ?? 0;
  const body = Buffer.concat(backlog);
  try {
    const res = await fetch(url, {
      method: 'POST',
      headers: { authorization: `Bearer ${options.token}`, 'content-type': 'application/octet-stream' },
      body,
      signal: AbortSignal.timeout(5000),
    });
    if (res.status === 202) backlog = [];
    else log.warn({ status: res.status, body: (await res.text()).slice(0, 200) }, 'API refused the packets');
  } catch (err) {
    log.warn(
      { err: err instanceof Error ? err.message : String(err), backlogOctets: octets },
      'API unreachable; will retry',
    );
  }
}

const timer = setInterval(() => void tick(), 1000);
for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.once(signal, () => {
    clearInterval(timer);
    log.info('Simulator stopped');
  });
}
