import { describe, expect, it } from 'vitest';
import { FETCHED_AT_MS, omm } from '../__fixtures__/omm.ts';
import { type RejectReason, validateOmm } from './validate-omm.ts';

function reasonFor(overrides: Record<string, unknown>): RejectReason | null {
  const result = validateOmm(omm(overrides), FETCHED_AT_MS);
  return result.ok ? null : result.reject.reason;
}

// TLE pair from the Vallado et al. (2006) SGP4 verification set, case 00005, whose
// checksums are valid; the same lines appear in packages/astro's fixtures.
const VALID_LINE1 = '1 00005U 58002B   00179.78495062  .00000023  00000-0  28098-4 0  4753';
const VALID_LINE2 = '2 00005  34.2682 348.7242 1859667 331.7664  19.3264 10.82419157413667';

describe('validateOmm', () => {
  it('accepts a well-formed record and keeps the epoch to the microsecond', () => {
    const result = validateOmm(omm(), FETCHED_AT_MS);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.epochIso).toBe('2026-11-12T04:11:25.732896Z');
    expect(result.value.noradId).toBe(90001);
    expect(result.value.meanMotionRevDay).toBe(15.5);
    expect(result.value.tleLine1).toBeNull();
  });

  it('accepts 6-digit catalogue numbers, which have no TLE', () => {
    expect(reasonFor({ NORAD_CAT_ID: 100_123 })).toBeNull();
  });

  it('accepts an epoch that already ends in Z without doubling it', () => {
    const result = validateOmm(omm({ EPOCH: '2026-11-12T04:11:25Z' }), FETCHED_AT_MS);
    expect(result.ok && result.value.epochIso).toBe('2026-11-12T04:11:25Z');
  });

  it('accepts missing optional fields (name, element set number)', () => {
    expect(reasonFor({ OBJECT_NAME: undefined, ELEMENT_SET_NO: undefined })).toBeNull();
  });

  it.each<[string, Record<string, unknown>, RejectReason]>([
    ['a missing mean motion', { MEAN_MOTION: undefined }, 'schema'],
    ['a numeric field sent as a string', { ECCENTRICITY: '0.0007' }, 'schema'],
    ['a fractional catalogue number', { NORAD_CAT_ID: 25544.5 }, 'schema'],
    ['an epoch with an offset', { EPOCH: '2026-11-12T04:11:25+05:30' }, 'epoch-format'],
    ['a calendar-invalid epoch', { EPOCH: '2026-02-30T00:00:00' }, 'epoch-format'],
    ['an epoch before Sputnik', { EPOCH: '1950-01-01T00:00:00' }, 'epoch-too-early'],
    [
      'a LEO epoch more than one period after the download',
      { EPOCH: '2026-11-12T09:33:00' },
      'epoch-in-future',
    ],
    [
      'a deep-space epoch more than one period ahead',
      { MEAN_MOTION: 0.5, EPOCH: '2026-11-14T08:00:01' },
      'epoch-in-future',
    ],
    ['negative eccentricity', { ECCENTRICITY: -0.001 }, 'eccentricity-out-of-range'],
    ['eccentricity of 1 (not an orbit)', { ECCENTRICITY: 1 }, 'eccentricity-out-of-range'],
    ['zero mean motion', { MEAN_MOTION: 0 }, 'mean-motion-not-positive'],
    ['inclination over 180 degrees', { INCLINATION: 181 }, 'inclination-out-of-range'],
    ['a TLE line with a bad checksum', { TLE_LINE1: `${VALID_LINE1.slice(0, 68)}0` }, 'tle-checksum'],
  ])('rejects %s', (_, overrides, reason) => {
    expect(reasonFor(overrides)).toBe(reason);
  });

  it('allows a LEO epoch up to one period (92.9 min at 15.5 rev/day) after the download', () => {
    expect(reasonFor({ EPOCH: '2026-11-12T09:32:50' })).toBeNull();
  });

  it('allows a deep-space epoch less than one period ahead, as CelesTrak publishes for CXO', () => {
    // 0.378 rev/day: period 2.65 days; 20 h ahead is inside it.
    expect(reasonFor({ MEAN_MOTION: 0.378, ECCENTRICITY: 0.76, EPOCH: '2026-11-13T04:00:00' })).toBeNull();
  });

  it('accepts TLE lines whose checksums are valid', () => {
    expect(reasonFor({ TLE_LINE1: VALID_LINE1, TLE_LINE2: VALID_LINE2 })).toBeNull();
  });

  it('rejects elements SGP4 cannot initialise', () => {
    // Mean motion of 0.0001 rev/day puts the semi-major axis far outside SGP4's model.
    const result = validateOmm(omm({ MEAN_MOTION: 0.0001, ECCENTRICITY: 0.99 }), FETCHED_AT_MS);
    expect(result.ok ? null : result.reject.reason).toBe('sgp4-init');
  });

  it('keeps the catalogue number and epoch text on a reject when they could be read', () => {
    const result = validateOmm(omm({ ECCENTRICITY: 2 }), FETCHED_AT_MS);
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.reject).toMatchObject({ noradId: 90001, epochText: '2026-11-12T04:11:25.732896' });
  });

  it('rejects a value that is not an object', () => {
    const result = validateOmm('not a record', FETCHED_AT_MS);
    expect(result.ok ? null : result.reject).toMatchObject({ reason: 'schema', noradId: null });
  });
});
