import { describe, expect, it } from 'vitest';
import { withError } from './format.ts';

describe('withError', () => {
  it('keeps every place while the error is under half a unit in the last one', () => {
    expect(withError(5.31749, 0.0004, 3)).toBe('5.317');
    expect(withError(24.1234, 0, 2)).toBe('24.12');
  });

  it('drops places as the error grows and marks the value', () => {
    // Juno near perijove: 605,000 km is 0.004 au; speed off by 14.7 km/s.
    expect(withError(5.31749, 0.004, 3)).toBe('≈5.32');
    expect(withError(41.37, 14.7, 2)).toBe('≈41');
    expect(withError(0.39712, 0.0016, 3)).toBe('≈0.40');
  });
});
