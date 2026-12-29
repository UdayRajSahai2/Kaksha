import { NET_PRECISIONS } from '@kaksha/shared';
import { describe, expect, it } from 'vitest';
import { netDisplay, netHasPassed } from './tminus.ts';

const NOW = Date.parse('2026-11-21T10:00:00Z');

describe('netDisplay', () => {
  it('counts down to the second only when the NET is to the second', () => {
    expect(netDisplay('2026-11-23T12:34:56Z', 'SEC', NOW)).toMatchObject({
      countdown: 'T−2 d 02:34:56',
      when: '23 Nov 2026, 12:34 UTC',
    });
    expect(netDisplay('2026-11-21T10:05:30Z', 'MIN', NOW).countdown).toBe('T−00:05');
  });

  it('never shows less time left than there is (floors)', () => {
    expect(netDisplay('2026-11-21T10:00:59.999Z', 'MIN', NOW).countdown).toBe('T−00:00');
    expect(netDisplay('2026-11-21T10:01:00Z', 'MIN', NOW).countdown).toBe('T−00:01');
  });

  it('counts up after the NET', () => {
    expect(netDisplay('2026-11-21T09:47:00Z', 'MIN', NOW).countdown).toBe('T+00:13');
  });

  it('rounds an hour-precision NET to hours, then days', () => {
    expect(netDisplay('2026-11-21T15:00:00Z', 'HR', NOW)).toMatchObject({
      countdown: '~T−5 h',
      when: '21 Nov 2026, about 15:00 UTC',
    });
    expect(netDisplay('2026-11-26T10:00:00Z', 'HR', NOW).countdown).toBe('~T−5 d');
  });

  it('gives only a date or a period for coarser precisions, from LL2 placeholder NETs', () => {
    expect(netDisplay('2026-11-23T00:00:00Z', 'DAY', NOW)).toEqual({
      countdown: null,
      when: '23 Nov 2026',
      unit: 'day',
    });
    expect(netDisplay('2026-11-23T00:00:00Z', 'PM', NOW).when).toBe('23 Nov 2026, afternoon (local)');
    expect(netDisplay('2026-11-30T00:00:00Z', 'M', NOW).when).toBe('Nov 2026');
    expect(netDisplay('2026-12-31T00:00:00Z', 'Q4', NOW).when).toBe('Q4 2026');
    // Seen on LL2: a Q1 NET on 31 January, not the quarter's end. The label still says Q1.
    expect(netDisplay('2027-01-31T00:00:00Z', 'Q1', NOW).when).toBe('Q1 2027');
    expect(netDisplay('2026-12-31T00:00:00Z', 'Y', NOW).when).toBe('2026');
    expect(netDisplay('2026-12-31T00:00:00Z', 'H2', NOW).when).toBe('H2 2026');
    expect(netDisplay('2027-06-30T00:00:00Z', 'DEC', NOW).when).toBe('2020s');
  });

  it('claims only the date for a missing or unknown precision', () => {
    expect(netDisplay('2026-11-23T08:00:00Z', null, NOW)).toEqual({
      countdown: null,
      when: '23 Nov 2026 (precision not given)',
      unit: 'unknown',
    });
    expect(netDisplay('2026-11-23T08:00:00Z', 'NEW', NOW).countdown).toBeNull();
  });

  it('has a display for every precision LL2 publishes', () => {
    for (const abbrev of Object.keys(NET_PRECISIONS)) {
      expect(netDisplay('2026-12-31T00:00:00Z', abbrev, NOW).unit).not.toBe('unknown');
    }
  });
});

describe('netHasPassed', () => {
  const at = Date.parse('2026-12-29T12:00:00Z');
  it('compares a NET good to the day or better with the clock', () => {
    expect(netHasPassed('2026-12-29T11:59:00Z', 'MIN', at)).toBe(true);
    expect(netHasPassed('2026-12-29T12:01:00Z', 'MIN', at)).toBe(false);
    expect(netHasPassed('2026-12-01T00:00:00Z', 'DAY', at)).toBe(true);
  });
  it('waits for the end of the month when only the month is given', () => {
    expect(netHasPassed('2026-11-30T00:00:00Z', 'M', at)).toBe(true);
    expect(netHasPassed('2026-12-01T00:00:00Z', 'M', at)).toBe(false);
  });
  it('says nothing about a quarter, a year or an unknown precision', () => {
    expect(netHasPassed('2026-01-31T00:00:00Z', 'Q1', at)).toBe(false);
    expect(netHasPassed('2020-01-01T00:00:00Z', null, at)).toBe(false);
  });
});
