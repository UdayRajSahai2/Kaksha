/**
 * Eclipse entry and exit against Skyfield (spec ECL-01, week 9 "eclipse times validated against
 * a reference"). Reference from notebooks/skyfield_crosscheck.py: four LEO verification cases,
 * one day each, Skyfield's is_sunlit with the JPL DE421 Sun, transitions found by find_discrete.
 *
 * The models differ on purpose, so the tolerance covers the difference: Kaksha uses a cylinder
 * of the equatorial radius and a low-precision Sun series (0.01 deg); Skyfield tests the line
 * from the satellite to the Sun's centre against a sphere, with DE421. Both put the boundary at
 * the Sun's centre, not the penumbra edges. Tolerance, fixed before the first run: 5 s per
 * transition, and the same number of transitions.
 */
import { describe, expect, it } from 'vitest';
import reference from './__fixtures__/skyfield/skyfield-eclipses.json' with { type: 'json' };
import { eclipseIntervals } from './eclipse.ts';
import { satelliteFromTle } from './sgp4.ts';
import { utcMs } from './time.ts';

const TOLERANCE_S = 5;

type Transition = { readonly kind: 'entry' | 'exit'; readonly tUtcMs: number };

function kakshaTransitions(c: (typeof reference.cases)[number]): Transition[] {
  const sat = satelliteFromTle(c.line1, c.line2);
  const intervals = eclipseIntervals(sat, utcMs(c.fromUtcMs), utcMs(c.toUtcMs), 30, 1);
  const out: Transition[] = [];
  for (const i of intervals) {
    if (i.entry !== null) out.push({ kind: 'entry', tUtcMs: Number(i.entry) });
    if (i.exit !== null) out.push({ kind: 'exit', tUtcMs: Number(i.exit) });
  }
  return out;
}

const errorsS: number[] = [];

describe.each(reference.cases.map((c) => [c.satnum, c] as const))('case %i', (_, c) => {
  it(`matches Skyfield's shadow entries and exits within ${TOLERANCE_S} s`, () => {
    const ours = kakshaTransitions(c);
    expect(ours.map((t) => t.kind)).toEqual(c.transitions.map((t) => t.kind));
    ours.forEach((t, i) => {
      const errS = Math.abs(t.tUtcMs - (c.transitions[i]?.tUtcMs ?? Number.NaN)) / 1000;
      errorsS.push(errS);
      expect(errS).toBeLessThan(TOLERANCE_S);
    });
  });
});

describe('summary', () => {
  // Measured 12 November 2026: 123 transitions, max 0.27 s, median 0.09 s, RMS 0.12 s
  // (docs/validation/eclipse-crosscheck.md).
  it('compared every Skyfield transition', () => {
    expect(errorsS.length).toBe(reference.cases.reduce((n, c) => n + c.transitions.length, 0));
  });
});
