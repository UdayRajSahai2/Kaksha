/** The shell every view shares: wordmark, navigation, Known limits, light and dark mode. */
import type { ReactNode } from 'react';
import { NavLink } from 'react-router';
import { Icon } from '../components/Icon.tsx';
import { Mark } from '../components/Mark.tsx';
import type { Mode } from '../lib/useMode.ts';

type Props = { readonly mode: Mode; readonly onToggleMode: () => void; readonly children: ReactNode };

export function Layout({ mode, onToggleMode, children }: Props) {
  const next = mode === 'dark' ? 'Light mode' : 'Dark mode';
  return (
    <>
      <header className="topbar">
        <div className="container topbar__inner">
          <NavLink className="wordmark" to="/" aria-label="Kaksha, globe">
            <Mark size={28} />
            kaksha
          </NavLink>
          <nav className="topbar__nav" aria-label="Views">
            <div className="nav-track">
              <NavLink className="topbar__link" to="/" end>
                <Icon name="globe" />
                Globe
              </NavLink>
              <NavLink className="topbar__link" to="/passes">
                <Icon name="satellite" />
                Passes
              </NavLink>
              <NavLink className="topbar__link" to="/conjunctions">
                <Icon name="conjunction" />
                Conjunctions
              </NavLink>
              <NavLink className="topbar__link" to="/telemetry">
                <Icon name="telemetry" />
                Telemetry
              </NavLink>
              <NavLink className="topbar__link" to="/solar">
                <Icon name="planet" />
                Beyond Earth
              </NavLink>
              <NavLink className="topbar__link" to="/industry">
                <Icon name="industry" />
                Industry
              </NavLink>
              <NavLink className="topbar__link" to="/workbench">
                <Icon name="workbench" />
                Workbench
              </NavLink>
            </div>
          </nav>
          <div className="topbar__end">
            <NavLink className="topbar__link" to="/help">
              <Icon name="info" />
              Help
            </NavLink>
            <NavLink className="topbar__link" to="/limits">
              <Icon name="limits" />
              Known limits
            </NavLink>
            <NavLink className="topbar__link" to="/sources">
              <Icon name="sources" />
              Data sources
            </NavLink>
            <button
              type="button"
              className="btn btn--ghost btn--icon"
              onClick={onToggleMode}
              aria-label={next}
              title={next}
            >
              <Icon name={mode === 'dark' ? 'sun' : 'moon'} />
            </button>
          </div>
        </div>
      </header>
      {children}
    </>
  );
}
