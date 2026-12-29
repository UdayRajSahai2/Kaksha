/** Says how old the orbit data is when that matters (spec EXP-04); silent while it is fresh. */
import { dataAge } from '../lib/dataAge.ts';
import { Icon } from './Icon.tsx';

export function DataAgeNote({ epochMs, atMs }: { readonly epochMs: number; readonly atMs: number }) {
  const age = dataAge(epochMs, atMs);
  if (age.level === 'fresh') return null;
  return (
    <p className="notice notice--warn" role="status">
      <Icon name="limits" />
      <span>
        <strong>{age.level === 'old' ? 'Old data. ' : 'Aging data. '}</strong>
        {age.text}
      </span>
    </p>
  );
}
