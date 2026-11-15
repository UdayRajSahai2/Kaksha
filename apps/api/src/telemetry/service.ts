/**
 * The telemetry ingest path (spec TLM-04 to TLM-06): packets in, decoded by the dictionary,
 * checked by the rules as they arrive, stored, and streamed to listeners.
 *
 * Rule state (rolling windows, open alarms in memory) lives in this process: a restart
 * starts the windows empty, so a z-score cannot fire until a window has refilled. Open alarms
 * stay in the database and are cleared there when the rule next reports normal.
 */
import {
  decodePackets,
  decodePayload,
  KAKSHA_SIM_1,
  RuleEngine,
  SequenceTracker,
  sequenceGap,
  type TelemetryDictionary,
  type Transition,
} from '@kaksha/shared/telemetry';
import { sql } from 'kysely';
import type { TelemetryDb } from './db.ts';

/** Frames go to listeners at most this often, however fast packets arrive (TLM-06: 1 Hz or slower). */
export const STREAM_INTERVAL_MS = 1000;

export type StreamEvent =
  | { readonly type: 'frame'; readonly timeMs: number; readonly values: Record<string, number> }
  | { readonly type: 'alarm'; readonly transition: Transition };

export type IngestResult = {
  readonly packets: number;
  readonly missed: number;
  readonly transitions: number;
};

export class UnknownApidError extends Error {
  override readonly name = 'UnknownApidError';
}

type Craft = {
  readonly dictionary: TelemetryDictionary;
  readonly engine: RuleEngine;
  readonly sequence: SequenceTracker;
  readonly listeners: Set<(e: StreamEvent) => void>;
  lastStreamedMs: number;
  /** The newest frame, sent to a listener as soon as it subscribes. */
  latest: { timeMs: number; values: Record<string, number> } | null;
};

export class TelemetryService {
  private readonly crafts = new Map<string, Craft>();
  private readonly db: TelemetryDb;

  constructor(db: TelemetryDb, dictionaries: readonly TelemetryDictionary[] = [KAKSHA_SIM_1]) {
    this.db = db;
    for (const d of dictionaries) {
      const parameters = d.packets.flatMap((p) => p.parameters);
      this.crafts.set(d.spacecraft, {
        dictionary: d,
        engine: new RuleEngine(parameters, d.combinedRules),
        sequence: new SequenceTracker(),
        listeners: new Set(),
        lastStreamedMs: 0,
        latest: null,
      });
    }
  }

  has(spacecraft: string): boolean {
    return this.crafts.has(spacecraft);
  }

  dictionary(spacecraft: string): TelemetryDictionary | undefined {
    return this.crafts.get(spacecraft)?.dictionary;
  }

  /** Decodes, checks and stores a buffer of packets. Throws PacketError or UnknownApidError on bad input. */
  async ingest(spacecraft: string, bytes: Uint8Array): Promise<IngestResult> {
    const craft = this.crafts.get(spacecraft);
    if (craft === undefined) throw new Error(`Unknown spacecraft ${spacecraft}`);
    const packets = decodePackets(bytes);
    const samples: { time: string; spacecraft: string; channel: string; value: number }[] = [];
    const transitions: Transition[] = [];
    const frames: { timeMs: number; values: Record<string, number> }[] = [];
    let missed = 0;
    for (const packet of packets) {
      const definition = craft.dictionary.packets.find((p) => p.apid === packet.apid);
      if (definition === undefined)
        throw new UnknownApidError(`APID ${packet.apid} is not in the dictionary`);
      const values = decodePayload(definition.parameters, packet.payload);
      const gap = craft.sequence.missedBefore(packet);
      if (gap > 0) {
        missed += gap;
        transitions.push(sequenceGap(packet.apid, gap, packet.timeMs));
      }
      transitions.push(...craft.engine.evaluate(packet.timeMs, values));
      const time = new Date(packet.timeMs).toISOString();
      for (const [channel, value] of Object.entries(values))
        samples.push({ time, spacecraft, channel, value });
      frames.push({ timeMs: packet.timeMs, values });
    }

    await this.db.transaction().execute(async (tx) => {
      for (let i = 0; i < samples.length; i += 5000) {
        await tx
          .insertInto('tm_samples')
          .values(samples.slice(i, i + 5000))
          .execute();
      }
      for (const t of transitions) await applyTransition(tx, spacecraft, t);
    });

    for (const t of transitions) for (const l of craft.listeners) l({ type: 'alarm', transition: t });
    const last = frames.at(-1);
    if (last !== undefined) craft.latest = last;
    const now = Date.now();
    if (last !== undefined && now - craft.lastStreamedMs >= STREAM_INTERVAL_MS) {
      craft.lastStreamedMs = now;
      for (const l of craft.listeners) l({ type: 'frame', ...last });
    }
    return { packets: packets.length, missed, transitions: transitions.length };
  }

  subscribe(spacecraft: string, listener: (e: StreamEvent) => void): () => void {
    const craft = this.crafts.get(spacecraft);
    if (craft === undefined) throw new Error(`Unknown spacecraft ${spacecraft}`);
    craft.listeners.add(listener);
    if (craft.latest !== null) listener({ type: 'frame', ...craft.latest });
    return () => craft.listeners.delete(listener);
  }
}

/**
 * Raises, escalates or clears the open alarm for (spacecraft, channel, rule). A sequence gap
 * is an event: stored cleared at once, still waiting for acknowledgement.
 */
async function applyTransition(db: TelemetryDb, spacecraft: string, t: Transition): Promise<void> {
  const at = new Date(t.timeMs).toISOString();
  if (t.severity === 'ok') {
    await db
      .updateTable('alarms')
      .set({ cleared_at: at })
      .where('spacecraft', '=', spacecraft)
      .where('channel', '=', t.channel)
      .where('rule', '=', t.rule)
      .where('cleared_at', 'is', null)
      .execute();
    return;
  }
  const row = {
    spacecraft,
    channel: t.channel,
    rule: t.rule,
    severity: t.severity,
    raised_at: at,
    cleared_at: t.rule === 'sequence-gap' ? at : null,
    value: t.value,
    message: t.message,
  };
  await db
    .insertInto('alarms')
    .values(row)
    .onConflict((oc) =>
      oc
        .columns(['spacecraft', 'channel', 'rule'])
        .where('cleared_at', 'is', null)
        .doUpdateSet({
          // The worst severity seen while the alarm is open.
          severity: sql`CASE WHEN alarms.severity = 'red' THEN 'red' ELSE excluded.severity END`,
          value: (eb) => eb.ref('excluded.value'),
          message: (eb) => eb.ref('excluded.message'),
        }),
    )
    .execute();
}
