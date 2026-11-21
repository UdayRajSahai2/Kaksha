import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { type Detail, detailParam, parseDetail } from './detail.ts';

describe('parseDetail', () => {
  it('reads each kind of panel', () => {
    expect(parseDetail('launch:0b1c2d3e-0000-4000-8000-00000000000a')).toEqual({
      kind: 'launch',
      id: '0b1c2d3e-0000-4000-8000-00000000000a',
    });
    expect(parseDetail('site:12')).toEqual({ kind: 'site', id: 12 });
    expect(parseDetail('vehicle:164')).toEqual({ kind: 'vehicle', id: 164 });
    expect(parseDetail('satellite:25544')).toEqual({ kind: 'satellite', noradId: 25544 });
    expect(parseDetail('owner:PRC')).toEqual({ kind: 'owner', code: 'PRC' });
  });

  it('opens nothing for a malformed or unknown parameter', () => {
    for (const bad of [
      null,
      '',
      'launch',
      'launch:nope',
      'site:0',
      'site:-3',
      'site:1.5',
      'owner:us',
      'x:1',
    ]) {
      expect(parseDetail(bad)).toBeNull();
    }
  });

  it('round-trips every panel through its parameter', () => {
    const detail: fc.Arbitrary<Detail> = fc.oneof(
      fc.uuid({ version: 4 }).map((id) => ({ kind: 'launch' as const, id })),
      fc.integer({ min: 1, max: 999_999_999 }).map((id) => ({ kind: 'site' as const, id })),
      fc.integer({ min: 1, max: 999_999_999 }).map((id) => ({ kind: 'vehicle' as const, id })),
      fc.integer({ min: 1, max: 999_999_999 }).map((noradId) => ({ kind: 'satellite' as const, noradId })),
      fc.stringMatching(/^[A-Z0-9]{1,6}$/).map((code) => ({ kind: 'owner' as const, code })),
    );
    fc.assert(
      fc.property(detail, (d) => {
        expect(parseDetail(detailParam(d))).toEqual(d);
      }),
    );
  });
});
