/**
 * A satellite's numbers as sentences (spec EXP-02). Every figure is computed from the same
 * SGP4 state the panel shows; nothing here is looked up or guessed.
 */
import type { OrbitClass } from '@kaksha/astro';
import { fixed } from './format.ts';

const MINUTES_PER_DAY = 1440;

export type OrbitFacts = {
  readonly orbitClass: OrbitClass;
  readonly altKm: number;
  /** Inertial speed (TEME). */
  readonly speedKmS: number;
  readonly periodMin: number;
  readonly sunlit: boolean;
  readonly overLand: boolean;
};

export function lapText(periodMin: number): string {
  if (periodMin < 180) return `${fixed(periodMin, 0)} minutes`;
  return `${fixed(periodMin / 60, 1)} hours`;
}

export function whereText(f: OrbitFacts): string {
  const light = f.sunlit ? 'in sunlight' : 'in the Earth’s shadow';
  return `${Math.round(f.altKm).toLocaleString('en')} km above ${f.overLand ? 'land' : 'the sea'}, ${light}.`;
}

export function motionText(f: OrbitFacts): string {
  if (f.orbitClass === 'GEO')
    return `It covers ${fixed(f.speedKmS, 1)} km every second, in step with the turning Earth, so from the ground it barely moves.`;
  const laps = MINUTES_PER_DAY / f.periodMin;
  const daily =
    laps >= 1.5
      ? `about ${fixed(laps, laps < 10 ? 1 : 0)} laps a day`
      : `one lap every ${fixed(1 / laps, 1)} days`;
  return laps >= 1.5
    ? `It covers ${fixed(f.speedKmS, 1)} km every second and circles the Earth in ${lapText(f.periodMin)}, ${daily}.`
    : `It covers ${fixed(f.speedKmS, 1)} km every second, ${daily}.`;
}

/** How high in the sky an elevation is, in words. */
export function heightText(elevationDeg: number): string {
  if (elevationDeg >= 75) return 'almost overhead';
  if (elevationDeg >= 50) return 'high in the sky';
  if (elevationDeg >= 25) return 'about halfway up';
  return 'low, near the horizon';
}

/** Well-known satellites offered as a starting point; shown only when the catalogue holds them. */
export const NOTABLE = [
  {
    noradId: 25544,
    name: 'Space Station',
    note: 'The International Space Station, crewed since November 2000.',
  },
  {
    noradId: 48274,
    name: 'Tiangong',
    note: 'China’s crewed space station; this is its core module, Tianhe.',
  },
  { noradId: 20580, name: 'Hubble', note: 'The Hubble Space Telescope, in orbit since April 1990.' },
  { noradId: 25867, name: 'Chandra', note: 'An X-ray observatory on a long oval orbit, launched in 1999.' },
  {
    noradId: 5,
    name: 'Vanguard 1',
    note: 'Launched in March 1958: the oldest human-made object still in orbit.',
  },
] as const;
