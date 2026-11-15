import { describe, expect, it } from 'vitest';
import { decodePackets, encodePacket, PacketError, SEQUENCE_COUNT_MODULO, SequenceTracker } from './ccsds.ts';
import { decodePayload, encodePayload, KAKSHA_SIM_1 } from './dictionary.ts';
import { RuleEngine, type Transition } from './rules.ts';

const hk =
  KAKSHA_SIM_1.packets[0] ??
  (() => {
    throw new Error('dictionary has no packets');
  })();
const T0 = Date.parse('2026-11-15T00:00:00Z');

describe('CCSDS Space Packet', () => {
  it('writes the primary header bits as CCSDS 133.0-B-2 lays them out', () => {
    const packet = encodePacket({
      apid: 100,
      sequenceCount: 5,
      timeMs: T0 + 500,
      payload: new Uint8Array([1, 2, 3]),
    });
    // Version 000, type 0, secondary header 1, APID 100 = 0000 1000 0110 0100.
    expect([...packet.slice(0, 2)]).toEqual([0x08, 0x64]);
    // Sequence flags 11, count 5.
    expect([...packet.slice(2, 4)]).toEqual([0xc0, 0x05]);
    // Data field: 6 octets of time + 3 of payload = 9, written as 8.
    expect([...packet.slice(4, 6)]).toEqual([0x00, 0x08]);
    expect(packet.length).toBe(15);
    // CUC: whole seconds, then half a second as 0x8000 of 2^16.
    expect(new DataView(packet.buffer).getUint32(6)).toBe(T0 / 1000);
    expect([...packet.slice(10, 12)]).toEqual([0x80, 0x00]);
  });

  it('round-trips several packets in one buffer, time to the millisecond', () => {
    const a = encodePacket({
      apid: 100,
      sequenceCount: 16_383,
      timeMs: T0 + 123,
      payload: new Uint8Array([9]),
    });
    const b = encodePacket({
      apid: 7,
      sequenceCount: 16_384,
      timeMs: T0 + 1_999,
      payload: new Uint8Array([]),
    });
    const both = new Uint8Array([...a, ...b]);
    const decoded = decodePackets(both);
    expect(decoded.map((p) => [p.apid, p.sequenceCount, p.timeMs, [...p.payload]])).toEqual([
      [100, 16_383, T0 + 123, [9]],
      [7, 0, T0 + 1_999, []],
    ]);
  });

  it('rejects truncated, telecommand and wrong-version packets', () => {
    const good = encodePacket({ apid: 1, sequenceCount: 0, timeMs: T0, payload: new Uint8Array([1, 2]) });
    expect(() => decodePackets(good.slice(0, good.length - 1))).toThrow(PacketError);
    const tc = good.slice();
    tc[0] = (tc[0] ?? 0) | 0x10;
    expect(() => decodePackets(tc)).toThrow(/telecommand/);
    const v1 = good.slice();
    v1[0] = (v1[0] ?? 0) | 0x20;
    expect(() => decodePackets(v1)).toThrow(/version/);
  });

  it('counts missing packets per APID across the 14-bit wrap', () => {
    const t = new SequenceTracker();
    expect(t.missedBefore({ apid: 100, sequenceCount: SEQUENCE_COUNT_MODULO - 2 })).toBe(0);
    expect(t.missedBefore({ apid: 100, sequenceCount: SEQUENCE_COUNT_MODULO - 1 })).toBe(0);
    expect(t.missedBefore({ apid: 7, sequenceCount: 40 })).toBe(0);
    expect(t.missedBefore({ apid: 100, sequenceCount: 3 })).toBe(3);
  });
});

describe('dictionary', () => {
  it('round-trips engineering values through the payload at the dictionary resolution', () => {
    const values = {
      MODE: 1,
      SUN_PRESENT: 0,
      SA_CURRENT_A: 2.9876,
      LOAD_CURRENT_A: 1.4,
      BATT_VOLTAGE_V: 31.2345,
      BATT_SOC_PCT: 87.654,
      PANEL_TEMP_C: -34.567,
      BATT_TEMP_C: 18.02,
      ATT_RATE_DPS: 0.01234,
    };
    const back = decodePayload(hk.parameters, encodePayload(hk.parameters, values));
    for (const p of hk.parameters)
      expect(
        Math.abs((back[p.name] ?? 0) - ((values as Record<string, number>)[p.name] ?? Number.NaN)),
      ).toBeLessThanOrEqual(p.scale / 2 + 1e-12);
  });

  it('refuses a payload of the wrong length', () => {
    expect(() => decodePayload(hk.parameters, new Uint8Array(3))).toThrow(RangeError);
  });
});

describe('RuleEngine', () => {
  const nominal = (i: number) => ({
    MODE: 1,
    SUN_PRESENT: i % 600 < 300 ? 1 : 0,
    SA_CURRENT_A: 3,
    LOAD_CURRENT_A: 1.4,
    BATT_VOLTAGE_V: 32,
    BATT_SOC_PCT: 95,
    PANEL_TEMP_C: 20 + 0.05 * Math.sin(i),
    BATT_TEMP_C: 18 + 0.05 * Math.sin(i * 1.3),
    ATT_RATE_DPS: 0.01 + 0.002 * Math.sin(i * 0.7),
  });
  const run = (frames: (i: number) => Record<string, number>, n: number) => {
    const engine = new RuleEngine(hk.parameters, KAKSHA_SIM_1.combinedRules);
    const out: Transition[] = [];
    for (let i = 0; i < n; i++) out.push(...engine.evaluate(T0 + i * 1000, frames(i)));
    return out;
  };

  it('is quiet on nominal data', () => {
    expect(run(nominal, 3000)).toEqual([]);
  });

  it('raises red below the red limit, then clears, once each', () => {
    const t = run((i) => ({ ...nominal(i), BATT_VOLTAGE_V: i >= 100 && i < 110 ? 27.5 : 32 }), 200);
    expect(
      t
        .filter((x) => x.channel === 'BATT_VOLTAGE_V')
        .map((x) => [x.rule, x.severity, (x.timeMs - T0) / 1000]),
    ).toEqual([
      ['limit', 'red', 100],
      ['limit', 'ok', 110],
    ]);
  });

  it('flags a jump by rate of change and z-score, and an enumerated state', () => {
    const t = run(
      (i) => ({
        ...nominal(i),
        BATT_TEMP_C: i === 400 ? 26 : nominal(i).BATT_TEMP_C,
        MODE: i >= 500 ? 0 : 1,
      }),
      600,
    );
    const rules = t.filter((x) => x.severity !== 'ok').map((x) => `${x.channel}/${x.rule}`);
    expect(rules).toEqual(['BATT_TEMP_C/rate', 'BATT_TEMP_C/z-score', 'MODE/limit']);
  });

  it('flags a temperature that does not follow the Sun (combined rule)', () => {
    const t = run((i) => ({ ...nominal(i), PANEL_TEMP_C: i >= 1000 ? 20 : nominal(i).PANEL_TEMP_C }), 1700);
    const hit = t.find((x) => x.rule === 'PANEL_TEMP_NOT_FOLLOWING_SUN' && x.severity === 'yellow');
    expect(hit).toBeDefined();
    // Stuck from 1000 s; the Sun changes at 1200 s; the 300 s window can include a few earlier
    // samples that happen to sit within 0.05 degC of the stuck value.
    const atS = ((hit?.timeMs ?? 0) - T0) / 1000;
    expect(atS).toBeGreaterThanOrEqual(1200);
    expect(atS).toBeLessThanOrEqual(1400);
  });
});
