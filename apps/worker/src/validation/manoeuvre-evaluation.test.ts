import { describe, expect, it } from 'vitest';
import {
  type DetectedEvent,
  dayOfYearMs,
  type LabelWindow,
  MATCH_LAG_MS,
  matches,
  recall,
  unmatched,
} from './manoeuvre-evaluation.ts';
import { GPS_LABELS, ISS_LABELS } from './manoeuvre-labels.ts';

const H = 3_600_000;
const label: LabelWindow = { noradId: 1, startMs: 100 * H, endMs: 106 * H, id: 'test' };
const event = (beforeH: number, afterH: number, noradId = 1): DetectedEvent => ({
  noradId,
  beforeEpochMs: beforeH * H,
  afterEpochMs: afterH * H,
  confidence: 'high',
});

describe('dayOfYearMs', () => {
  it('reads NANU day-of-year times, leap years included', () => {
    // NANU 2025002: START JDAY 009 1004 ZULU = 09 JAN 2025.
    expect(new Date(dayOfYearMs(2025, '009/1004')).toISOString()).toBe('2025-01-09T10:04:00.000Z');
    // 2024 is a leap year: JDAY 320 = 15 NOV 2024 (NANU 2024052 prints that date).
    expect(new Date(dayOfYearMs(2024, '320/0232')).toISOString()).toBe('2024-11-15T02:32:00.000Z');
    expect(() => dayOfYearMs(2025, '9/1004')).toThrow();
  });
});

describe('matches', () => {
  it('accepts an event whose bracket spans the burn, or lags it by up to two days', () => {
    expect(matches(event(90, 110), label)).toBe(true);
    expect(matches(event(104, 120), label)).toBe(true);
    expect(matches(event(106 + 47, 106 + 60), label)).toBe(true);
    expect(matches(event(106 + MATCH_LAG_MS / H + 1, 200), label)).toBe(false);
  });

  it('rejects an event entirely before the burn, or on another object', () => {
    expect(matches(event(80, 99), label)).toBe(false);
    expect(matches(event(90, 110, 2), label)).toBe(false);
  });
});

describe('recall and false positives', () => {
  const epochs = new Map([[1, Array.from({ length: 40 }, (_, i) => i * 6 * H)]]);

  it('scores only labels with enough history either side', () => {
    const late: LabelWindow = { ...label, startMs: 230 * H, endMs: 232 * H, id: 'late' };
    const r = recall([label, late], [event(96, 108)], epochs);
    expect(r).toMatchObject({ labels: 2, scoreable: 1, found: 1, foundHigh: 1 });
  });

  it('counts detections that match no label as false positives, within the window', () => {
    const fp = unmatched(
      [event(96, 108), event(180, 186), event(10, 12, 3)],
      [label],
      new Set([1]),
      0,
      1000 * H,
    );
    expect(fp.map((e) => e.afterEpochMs / H)).toEqual([186]);
  });
});

describe('labels', () => {
  it('are in the Space-Track history window and ordered', () => {
    const lo = Date.parse('2024-11-15T00:00:00Z');
    const hi = Date.parse('2026-11-15T23:59:59Z');
    for (const l of GPS_LABELS) {
      const start = dayOfYearMs(l.year, l.start);
      expect(start).toBeGreaterThanOrEqual(lo);
      expect(start).toBeLessThanOrEqual(hi);
      expect(dayOfYearMs(l.year, l.end)).toBeGreaterThan(start);
    }
    for (const l of ISS_LABELS) expect(Date.parse(`${l.date}T00:00:00Z`)).toBeGreaterThanOrEqual(lo);
    expect(GPS_LABELS).toHaveLength(49);
  });
});
