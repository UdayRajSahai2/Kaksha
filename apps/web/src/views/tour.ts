/**
 * The guided tour of the globe (spec EXP-03): each step says one true thing and sets the real
 * controls (filters, selection, camera) to show it, so a visitor also learns where they are.
 */
import type { OrbitClass } from '@kaksha/astro';

/** What the camera looks down on: a place, the selected object, the day-night line, or beside the Moon. */
export type TourAim = 'station' | 'selected' | 'terminator' | 'north' | 'beside-moon';

export type TourStep = {
  readonly title: string;
  readonly body: string;
  readonly classes: readonly OrbitClass[];
  readonly noradId: number | null;
  readonly aim: TourAim;
  /** Camera distance from the Earth's centre, thousand km. */
  readonly distanceUnits: number;
};

const ALL: readonly OrbitClass[] = ['LEO', 'MEO', 'GEO', 'HEO'];

export const TOUR: readonly TourStep[] = [
  {
    title: 'Every dot is a real object',
    body: 'Each one is tracked from the ground: working satellites, dead ones, old rocket stages and debris. Kaksha takes its published orbit and computes where it is at the time shown below. The dots are far larger than the objects; at true size you would see none.',
    classes: ALL,
    noradId: null,
    aim: 'station',
    distanceUnits: 26,
  },
  {
    title: 'Most of them hug the Earth',
    body: 'This is low Earth orbit, below 2,000 km. To stay up here an object must cover roughly 7 to 8 km every second, so one lap takes about 90 minutes to 2 hours.',
    classes: ['LEO'],
    noradId: null,
    aim: 'station',
    distanceUnits: 17,
  },
  {
    title: 'One of them has people aboard',
    body: 'The ring marks the International Space Station, and the line is its orbit. The faint sphere around it, when there is one, is how far off the position may be: Kaksha measured that from a year of orbit history.',
    classes: ALL,
    noradId: 25544,
    aim: 'selected',
    distanceUnits: 18,
  },
  {
    title: 'A ring that seems to stand still',
    body: 'At 35,786 km, one lap takes exactly as long as one turn of the Earth. A satellite here hangs over one spot on the equator, which is why a TV dish never has to move. You are looking down on the North Pole.',
    classes: ['GEO'],
    noradId: null,
    aim: 'north',
    distanceUnits: 135,
  },
  {
    title: 'Day and night, right now',
    body: 'The bright half is where the Sun is up at the time shown. On the dark side you see city lights, from a NASA image. A satellite is easiest to see from a place just inside the dark edge, while it is still in sunlight itself.',
    classes: [],
    noradId: null,
    aim: 'terminator',
    distanceUnits: 20,
  },
  {
    title: 'And this is how far the Moon is',
    body: 'The Earth and the Moon at their true sizes and true distance, about 30 Earths apart. Every satellite you just saw fits in the small space around the Earth. Behind them are real stars, in their real places.',
    classes: ALL,
    noradId: null,
    aim: 'beside-moon',
    distanceUnits: 700,
  },
];
