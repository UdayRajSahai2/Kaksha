/**
 * Week 13 acceptance: injected faults raise the expected alarms (spec TLM-02 to TLM-05).
 * The simulator's packets go through the same path as on the ground: CCSDS encode, decode,
 * sequence check, dictionary decode, rules. Expectations were written before the first run.
 */
import {
  decodePackets,
  decodePayload,
  encodePacket,
  encodePayload,
  KAKSHA_SIM_1,
  RuleEngine,
  SequenceTracker,
  sequenceGap,
  type Transition,
} from '@kaksha/shared/telemetry';
import { describe, expect, it } from 'vitest';
import { demoScenario, simulate } from './model.ts';

const START = Date.parse('2026-11-15T00:00:00Z');
const H = 3_600_000;
const hk =
  KAKSHA_SIM_1.packets[0] ??
  (() => {
    throw new Error('no housekeeping packet');
  })();

function runScenario(durationS: number) {
  const engine = new RuleEngine(hk.parameters, KAKSHA_SIM_1.combinedRules);
  const sequence = new SequenceTracker();
  const transitions: Transition[] = [];
  let received = 0;
  for (const frame of simulate(START, durationS, demoScenario(START), 7)) {
    if (frame.dropped) continue;
    const bytes = encodePacket({
      apid: hk.apid,
      sequenceCount: frame.sequenceCount,
      timeMs: frame.timeMs,
      payload: encodePayload(hk.parameters, frame.values),
    });
    for (const packet of decodePackets(bytes)) {
      received++;
      const missed = sequence.missedBefore(packet);
      if (missed > 0) transitions.push(sequenceGap(packet.apid, missed, packet.timeMs));
      transitions.push(...engine.evaluate(packet.timeMs, decodePayload(hk.parameters, packet.payload)));
    }
  }
  return { transitions, received };
}

describe('KAKSHA-SIM-1 demo scenario', () => {
  const { transitions, received } = runScenario(8 * 3600);
  const raised = transitions.filter((t) => t.severity !== 'ok');
  const first = (channel: string, rule: string, severity?: string) =>
    raised.find(
      (t) => t.channel === channel && t.rule === rule && (severity === undefined || t.severity === severity),
    );
  const hoursOf = (t: Transition | undefined) => (t === undefined ? Number.NaN : (t.timeMs - START) / H);

  it('delivers every packet except the 20 dropped on the link', () => {
    expect(received).toBe(8 * 3600 - 20);
  });

  it('is quiet for the clean first hour', () => {
    expect(raised.filter((t) => t.timeMs < START + H)).toEqual([]);
  });

  it('reports the 20 lost packets as a sequence gap', () => {
    const gap = first('APID_100', 'sequence-gap');
    expect(gap?.value).toBe(20);
    expect(hoursOf(gap)).toBeCloseTo(1 + 20 / 3600, 6);
  });

  it('catches the battery temperature spike by limit, rate and z-score within seconds', () => {
    for (const rule of ['limit', 'rate', 'z-score']) {
      const hit = first('BATT_TEMP_C', rule);
      expect(hit, rule).toBeDefined();
      expect(((hit?.timeMs ?? 0) - (START + 2 * H)) / 1000, rule).toBeLessThanOrEqual(5);
    }
    expect(first('BATT_TEMP_C', 'limit')?.severity).toBe('red');
  });

  it('catches the stuck panel sensor with the combined rule while it is stuck', () => {
    const hit = first('PANEL_TEMP_C', 'PANEL_TEMP_NOT_FOLLOWING_SUN');
    expect(hoursOf(hit)).toBeGreaterThan(3);
    expect(hoursOf(hit)).toBeLessThan(4.5);
  });

  it('shows the battery degradation as low charge and low voltage, red, after it starts', () => {
    expect(hoursOf(first('BATT_SOC_PCT', 'limit', 'red'))).toBeGreaterThan(4);
    expect(hoursOf(first('BATT_VOLTAGE_V', 'limit', 'red'))).toBeGreaterThan(4);
  });

  it('flags the time-tagged switch to SAFE mode at its time', () => {
    expect(hoursOf(first('MODE', 'limit'))).toBeCloseTo(7, 6);
  });

  it('raises nothing outside the expected channels and rules', () => {
    const expected = new Set([
      'APID_100/sequence-gap',
      'BATT_TEMP_C/limit',
      'BATT_TEMP_C/rate',
      'BATT_TEMP_C/z-score',
      'PANEL_TEMP_C/PANEL_TEMP_NOT_FOLLOWING_SUN',
      // When the stuck sensor recovers, the reading jumps to the real temperature.
      'PANEL_TEMP_C/rate',
      'BATT_SOC_PCT/limit',
      'BATT_VOLTAGE_V/limit',
      'MODE/limit',
    ]);
    const unexpected = [...new Set(raised.map((t) => `${t.channel}/${t.rule}`))].filter(
      (k) => !expected.has(k),
    );
    expect(unexpected).toEqual([]);
  });
});
