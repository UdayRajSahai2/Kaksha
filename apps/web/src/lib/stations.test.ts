import { describe, expect, it } from 'vitest';
import { parseStation } from '../components/StationForm.tsx';
import { PRESET_STATIONS, presetFor, REGIONS } from './stations.ts';

describe('preset stations', () => {
  it('are all valid stations with unique names, in a known region', () => {
    const names = new Set(PRESET_STATIONS.map((p) => p.name));
    expect(names.size).toBe(PRESET_STATIONS.length);
    for (const p of PRESET_STATIONS) {
      expect(REGIONS).toContain(p.region);
      const parsed = parseStation({
        name: p.name,
        latDeg: String(p.latDeg),
        lonDeg: String(p.lonDeg),
        heightKm: String(p.heightKm),
        maskDeg: '10',
      });
      expect(typeof parsed, p.name).toBe('object');
    }
  });

  it('recognise the old default Bengaluru station, and treat anything else as custom', () => {
    expect(presetFor({ name: 'Bengaluru', latDeg: 12.9716, lonDeg: 77.5946 })?.name).toBe('Bengaluru');
    expect(presetFor({ name: 'Home', latDeg: 12.97, lonDeg: 77.59 })).toBeUndefined();
    expect(presetFor({ name: 'Bengaluru', latDeg: 13.2, lonDeg: 77.59 })).toBeUndefined();
  });
});
