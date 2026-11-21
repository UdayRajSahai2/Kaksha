/**
 * Chooses the ground station in the store (spec WEB-01), which every view uses: a preset city
 * from the dropdown, or Custom, which shows the coordinate fields. Typing edits a draft; each
 * valid draft is saved to the store and to this browser only (never the server).
 */
import { useState } from 'react';
import { PRESET_STATIONS, presetFor, REGIONS } from '../lib/stations.ts';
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

const CUSTOM = 'custom';

const POSITION_FIELDS = [
  ['name', 'Name', 'text'],
  ['latDeg', 'Latitude (°, north +)', 'decimal'],
  ['lonDeg', 'Longitude (°, east +)', 'decimal'],
  ['heightKm', 'Height (km)', 'decimal'],
] as const;

export function StationForm() {
  const { station, setStation } = useKaksha();
  const [draft, setDraft] = useState<Draft>(() => toDraft(station));
  const [choice, setChoice] = useState(() => presetFor(station)?.name ?? CUSTOM);
  const parsed = parseStation(draft);

  const apply = (next: Draft) => {
    setDraft(next);
    const valid = parseStation(next);
    if (typeof valid !== 'string') setStation(valid);
  };

  const update = (field: keyof Draft) => (e: React.ChangeEvent<HTMLInputElement>) =>
    apply({ ...draft, [field]: e.target.value });

  const choose = (e: React.ChangeEvent<HTMLSelectElement>) => {
    setChoice(e.target.value);
    const preset = PRESET_STATIONS.find((p) => p.name === e.target.value);
    if (preset === undefined) return;
    apply({
      ...draft,
      name: preset.name,
      latDeg: String(preset.latDeg),
      lonDeg: String(preset.lonDeg),
      heightKm: String(preset.heightKm),
    });
  };

  const field = (name: keyof Draft, label: string, mode: string) => (
    <div key={name} className="field">
      <label className="field__label" htmlFor={`station-${name}`}>
        {label}
      </label>
      <input
        id={`station-${name}`}
        className="input"
        inputMode={mode === 'decimal' ? 'decimal' : 'text'}
        autoComplete="off"
        value={draft[name]}
        onChange={update(name)}
        aria-invalid={typeof parsed === 'string' && name !== 'name'}
      />
    </div>
  );

  return (
    <div className="panel__body">
      <fieldset className="fieldset station-grid">
        <legend className="field__label">Ground station (kept in this browser only)</legend>
        <div className="field station-grid__pick">
          <label className="field__label" htmlFor="station-preset">
            Station
          </label>
          <select id="station-preset" className="input" value={choice} onChange={choose}>
            {REGIONS.map((region) => (
              <optgroup key={region} label={region}>
                {PRESET_STATIONS.filter((p) => p.region === region).map((p) => (
                  <option key={p.name} value={p.name}>
                    {p.name}
                  </option>
                ))}
              </optgroup>
            ))}
            <option value={CUSTOM}>Custom coordinates…</option>
          </select>
        </div>
        {field('maskDeg', 'Elevation mask (°)', 'decimal')}
        {choice === CUSTOM ? POSITION_FIELDS.map(([name, label, mode]) => field(name, label, mode)) : null}
      </fieldset>
      <p className="field__hint">
        {choice === CUSTOM
          ? 'WGS-84 position of your antenna.'
          : `${draft.latDeg}°, ${draft.lonDeg}°, ${draft.heightKm} km: the approximate city centre. Choose Custom for an exact antenna position.`}
      </p>
      {typeof parsed === 'string' && (
        <p className="field__error" role="alert">
          {parsed} Passes use the last valid station until this is fixed.
        </p>
      )}
    </div>
  );
}
