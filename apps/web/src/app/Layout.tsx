/** The shell every view shares: wordmark, navigation, Known limits, light and dark mode. */
import type { ReactNode } from 'react';
import { NavLink } from 'react-router';
import { Mark } from '../components/Mark.tsx';
import type { Mode } from '../lib/useMode.ts';

type Props = { readonly mode: Mode; readonly onToggleMode: () => void; readonly children: ReactNode };

export function Layout({ mode, onToggleMode, children }: Props) {
  return (
    <>
      <header className="topbar">
        <div className="container topbar__inner">
          <NavLink className="wordmark" to="/" aria-label="Kaksha, globe">
            <Mark size={28} />
            kaksha
          </NavLink>
          <nav className="topbar__nav" aria-label="Views">
            <NavLink className="topbar__link" to="/" end>
              Globe
            </NavLink>
            <NavLink className="topbar__link" to="/passes">
              Passes
            </NavLink>
            <NavLink className="topbar__link" to="/conjunctions">
              Conjunctions
            </NavLink>
            <NavLink className="topbar__link" to="/telemetry">
              Telemetry
            </NavLink>
            <NavLink className="topbar__link" to="/solar">
              Beyond Earth
            </NavLink>
            <NavLink className="topbar__link" to="/workbench">
              Workbench
            </NavLink>
          </nav>
          <div className="topbar__end">
            <NavLink className="topbar__link" to="/limits">
              Known limits
            </NavLink>
            <NavLink className="topbar__link" to="/sources">
              Data sources
            </NavLink>
            <button type="button" className="btn" onClick={onToggleMode}>
              {mode === 'dark' ? 'Light mode' : 'Dark mode'}
            </button>
          </div>
        </div>
      </header>
      {children}
    </>
  );
}
