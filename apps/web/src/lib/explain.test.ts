import { describe, expect, it } from 'vitest';
import { dataAge } from './dataAge.ts';
import { heightText, lapText, motionText, type OrbitFacts, whereText } from './story.ts';

const DAY_MS = 86_400_000;
const iss: OrbitFacts = {
  orbitClass: 'LEO',
  altKm: 417.6,
  speedKmS: 7.662,
  periodMin: 92.9,
  sunlit: false,
  overLand: false,
};

describe('story', () => {
  it('says where a satellite is, over what, and whether it is lit', () => {
    expect(whereText(iss)).toBe('418 km above the sea, in the Earth’s shadow.');
  });
  it('turns speed and period into laps a day', () => {
    expect(motionText(iss)).toBe(
      'It covers 7.7 km every second and circles the Earth in 93 minutes, about 16 laps a day.',
    );
    expect(motionText({ ...iss, speedKmS: 3.9, periodMin: 718 })).toContain(
      '12.0 hours, about 2.0 laps a day',
    );
    expect(motionText({ ...iss, orbitClass: 'HEO', speedKmS: 1.2, periodMin: 3809 })).toContain(
      'one lap every 2.6 days',
    );
    expect(motionText({ ...iss, orbitClass: 'GEO', speedKmS: 3.07, periodMin: 1436 })).toContain(
      'barely moves',
    );
  });
  it('switches from minutes to hours at three hours', () => {
    expect([lapText(179), lapText(180)]).toEqual(['179 minutes', '3.0 hours']);
  });
  it('describes elevations', () => {
    expect([80, 60, 30, 12].map(heightText)).toEqual([
      'almost overhead',
      'high in the sky',
      'about halfway up',
      'low, near the horizon',
    ]);
  });
});

describe('dataAge', () => {
  const level = (days: number) => dataAge(0, days * DAY_MS).level;
  it('is fresh to 3 days, aging to 14, then old, looking either way in time', () => {
    expect([level(0.2), level(3), level(3.1), level(14), level(14.1), level(-20)]).toEqual([
      'fresh',
      'fresh',
      'aging',
      'aging',
      'old',
      'old',
    ]);
  });
  it('says so when the age is beyond what was measured', () => {
    expect(dataAge(0, 20 * DAY_MS).text).not.toContain('measured');
    expect(dataAge(0, 38 * DAY_MS).text).toContain('38 days from this time, older than any age');
  });
});
