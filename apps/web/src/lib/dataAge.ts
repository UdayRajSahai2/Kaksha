/**
 * How old the orbit data is, in words (spec EXP-04). The bands follow the measured drift of
 * low orbits below 500 km (packages/astro/staleness.ts): a median of 5 km at 3 days, 150 km at
 * 14 days, and no measurement beyond 30.
 */
import { STALENESS_MAX_AGE_DAYS } from '@kaksha/astro';

const DAY_MS = 86_400_000;
const FRESH_DAYS = 3;
const AGING_DAYS = 14;

export type DataAge = {
  readonly level: 'fresh' | 'aging' | 'old';
  readonly days: number;
  readonly text: string;
};

export function dataAge(epochMs: number, atMs: number): DataAge {
  const days = Math.abs(atMs - epochMs) / DAY_MS;
  const whole = Math.round(days);
  const span = days < 1 ? 'less than a day' : `${whole} day${whole === 1 ? '' : 's'}`;
  if (days <= FRESH_DAYS) return { level: 'fresh', days, text: `Orbit data is ${span} old.` };
  if (days <= AGING_DAYS)
    return {
      level: 'aging',
      days,
      text: `Orbit data is ${span} from this time. Low satellites may be tens of kilometres off or more.`,
    };
  return {
    level: 'old',
    days,
    text:
      days > STALENESS_MAX_AGE_DAYS
        ? `Orbit data is ${span} from this time, older than any age Kaksha has measured. Low satellites may be anywhere along their orbits; do not plan around these times.`
        : `Orbit data is ${span} from this time. Low satellites are typically hundreds of kilometres off; do not plan around these times.`,
  };
}
