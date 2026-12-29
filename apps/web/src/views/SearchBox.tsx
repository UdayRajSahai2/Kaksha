/** Find a satellite by catalogue number or name (API search) and select it. */
import { useEffect, useId, useState } from 'react';
import { useSatelliteSearch } from '../app/api.ts';
import { Icon } from '../components/Icon.tsx';
import { useKaksha } from '../state/store.ts';

const DEBOUNCE_MS = 250;

/** `onSelect` replaces plain selection, for a view that also moves its camera. */
export function SearchBox({ onSelect }: { readonly onSelect?: (noradId: number) => void }) {
  const id = useId();
  const [text, setText] = useState('');
  const [q, setQ] = useState('');
  const select = useKaksha((s) => s.select);
  useEffect(() => {
    const timer = window.setTimeout(() => setQ(text.trim()), DEBOUNCE_MS);
    return () => window.clearTimeout(timer);
  }, [text]);
  const search = useSatelliteSearch(q);

  return (
    <div className="field">
      <label className="field__label" htmlFor={id}>
        Find a satellite
      </label>
      <div className="input-search">
        <Icon name="search" />
        <input
          id={id}
          className="input"
          type="search"
          placeholder="Name or number, e.g. ISS or 25544"
          value={text}
          onChange={(e) => setText(e.target.value)}
          autoComplete="off"
        />
      </div>
      {q !== '' && (
        <ul className="results" aria-label="Search results">
          {search.isError && <li className="field__error">Search failed: {search.error.message}</li>}
          {search.data?.items.length === 0 && (
            <li className="panel__meta">No match in the latest element sets.</li>
          )}
          {search.data?.items.map((item) => (
            <li key={item.noradId}>
              <button
                type="button"
                className="results__item"
                onClick={() => {
                  (onSelect ?? select)(item.noradId);
                  setText('');
                }}
              >
                <span>{item.objectName ?? 'Unnamed object'}</span>
                <span className="measured panel__meta">{item.noradId}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
