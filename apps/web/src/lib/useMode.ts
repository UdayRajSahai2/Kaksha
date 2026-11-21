import { useCallback, useState } from 'react';

export type Mode = 'light' | 'dark';
const KEY = 'kaksha-mode';

function stored(): Mode | null {
  try {
    const value = localStorage.getItem(KEY);
    return value === 'light' || value === 'dark' ? value : null;
  } catch {
    return null;
  }
}

/**
 * The colour mode in effect: the visitor's choice if made, else dark. The console is dark
 * first, like an operations room; daylight is one click away and remembered.
 */
export function useMode(): { mode: Mode; toggle: () => void } {
  const [chosen, setChosen] = useState<Mode | null>(() => {
    const s = stored();
    if (s !== null) document.documentElement.dataset.mode = s;
    return s;
  });
  const mode = chosen ?? 'dark';

  const toggle = useCallback(() => {
    const next: Mode = mode === 'dark' ? 'light' : 'dark';
    document.documentElement.dataset.mode = next;
    try {
      localStorage.setItem(KEY, next);
    } catch {
      // Private windows may refuse storage; the choice then lasts for this visit.
    }
    setChosen(next);
  }, [mode]);

  return { mode, toggle };
}
