/**
 * Edits the ground station in the store (spec WEB-01), which every view uses. Typing edits a
 * draft; each valid draft is saved to the store and to this browser only (never the server).
 */
import { useState } from 'react';
import { type Station, useKaksha } from '../state/store.ts';

type Draft = { name: string; latDeg: string; lonDeg: string; heightKm: string; maskDeg: string };

const toDraft = (s: Station): Draft => ({
  name: s.name,
  latDeg: String(s.latDeg),
  lonDeg: String(s.lonDeg),
  heightKm: String(s.heightKm),
  maskDeg: String(s.maskDeg),
});

/** A Station, or a message saying which field is wrong and what is allowed. */
export function parseStation(d: Draft): Station | string {
  const lat = Number(d.latDeg);
  const lon = Number(d.lonDeg);
  const h = Number(d.heightKm);
  const mask = Number(d.maskDeg);
  if (d.latDeg.trim() === '' || !Number.isFinite(lat) || Math.abs(lat) > 90)
    return 'Latitude must be between −90 and 90 degrees.';
  if (d.lonDeg.trim() === '' || !Number.isFinite(lon) || Math.abs(lon) > 180)
    return 'Longitude must be between −180 and 180 degrees.';
  if (d.heightKm.trim() === '' || !Number.isFinite(h) || h < -0.5 || h > 9)
    return 'Height must be between −0.5 and 9 km.';
  if (d.maskDeg.trim() === '' || !Number.isFinite(mask) || mask < 0 || mask > 60)
    return 'Mask must be between 0 and 60 degrees.';
  return { name: d.name.trim() || 'Station', latDeg: lat, lonDeg: lon, heightKm: h, maskDeg: mask };
}

const FIELDS = [
  ['name', 'Name', 'text'],
  ['latDeg', 'Latitude (°, north +)', 'decimal'],
  ['lonDeg', 'Longitude (°, east +)', 'decimal'],
  ['heightKm', 'Height (km)', 'decimal'],
  ['maskDeg', 'Elevation mask (°)', 'decimal'],
] as const;

export function StationForm() {
  const { station, setStation } = useKaksha();
  const [draft, setDraft] = useState<Draft>(() => toDraft(station));
  const parsed = parseStation(draft);

  const update = (field: keyof Draft) => (e: React.ChangeEvent<HTMLInputElement>) => {
    const next = { ...draft, [field]: e.target.value };
    setDraft(next);
    const valid = parseStation(next);
    if (typeof valid !== 'string') setStation(valid);
  };

  return (
    <div className="panel__body">
      <fieldset className="fieldset station-grid">
        <legend className="field__label">Ground station, WGS-84 (stored in this browser only)</legend>
        {FIELDS.map(([field, label, mode]) => (
          <div key={field} className="field">
            <label className="field__label" htmlFor={`station-${field}`}>
              {label}
            </label>
            <input
              id={`station-${field}`}
              className="input"
              inputMode={mode === 'decimal' ? 'decimal' : 'text'}
              autoComplete="off"
              value={draft[field]}
              onChange={update(field)}
              aria-invalid={typeof parsed === 'string' && field !== 'name'}
            />
          </div>
        ))}
      </fieldset>
      {typeof parsed === 'string' && (
        <p className="field__error" role="alert">
          {parsed} Passes use the last valid station until this is fixed.
        </p>
      )}
    </div>
  );
}
