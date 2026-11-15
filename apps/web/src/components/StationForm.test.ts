import { describe, expect, it } from 'vitest';
import { parseStation } from './StationForm.tsx';

const ok = { name: 'Bengaluru', latDeg: '12.9716', lonDeg: '77.5946', heightKm: '0.92', maskDeg: '10' };

describe('parseStation', () => {
  it('accepts a valid station', () => {
    expect(parseStation(ok)).toEqual({
      name: 'Bengaluru',
      latDeg: 12.9716,
      lonDeg: 77.5946,
      heightKm: 0.92,
      maskDeg: 10,
    });
  });

  it.each([
    ['the north pole', { latDeg: '90' }],
    ['the antimeridian', { lonDeg: '-180' }],
    ['a station below sea level', { heightKm: '-0.4' }],
    ['a zero mask', { maskDeg: '0' }],
  ])('accepts %s', (_, change) => {
    expect(typeof parseStation({ ...ok, ...change })).toBe('object');
  });

  it.each([
    ['latitude above 90', { latDeg: '90.01' }, /Latitude/],
    ['an empty latitude', { latDeg: ' ' }, /Latitude/],
    ['longitude beyond 180', { lonDeg: '181' }, /Longitude/],
    ['a height of 10 km', { heightKm: '10' }, /Height/],
    ['an empty height', { heightKm: '' }, /Height/],
    ['a mask above 60', { maskDeg: '61' }, /Mask/],
    ['text in a number field', { maskDeg: 'ten' }, /Mask/],
  ])('rejects %s', (_, change, message) => {
    expect(parseStation({ ...ok, ...change })).toMatch(message);
  });

  it('names an unnamed station', () => {
    expect(parseStation({ ...ok, name: '  ' })).toMatchObject({ name: 'Station' });
  });
});
