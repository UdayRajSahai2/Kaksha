/**
 * The shell every view shares: wordmark, the six places a visitor explores, and a "More" menu
 * with the engineering views, the reference pages (LIM-01, LIM-02, WEB-14) and the colour mode.
 */
import { type ReactNode, useEffect, useRef } from 'react';
import { NavLink, useLocation } from 'react-router';
import { Icon, type IconName } from '../components/Icon.tsx';
import { Mark } from '../components/Mark.tsx';
import type { Mode } from '../lib/useMode.ts';

type Props = { readonly mode: Mode; readonly onToggleMode: () => void; readonly children: ReactNode };
type Item = { readonly to: string; readonly icon: IconName; readonly label: string };

const EXPLORE: readonly Item[] = [
  { to: '/', icon: 'globe', label: 'Globe' },
  { to: '/sky', icon: 'sky', label: 'Your sky' },
  { to: '/passes', icon: 'satellite', label: 'Passes' },
  { to: '/conjunctions', icon: 'conjunction', label: 'Close approaches' },
  { to: '/solar', icon: 'planet', label: 'Beyond Earth' },
  { to: '/industry', icon: 'rocket', label: 'Launches' },
];
const MORE: readonly (Item & { readonly note: string })[] = [
  { to: '/help', icon: 'info', label: 'Help', note: 'Every page and control explained' },
  { to: '/limits', icon: 'limits', label: 'Known limits', note: 'What the numbers leave out' },
  { to: '/sources', icon: 'sources', label: 'Data sources', note: 'Where everything comes from' },
  { to: '/workbench', icon: 'workbench', label: 'Workbench', note: 'Check the orbit maths yourself' },
  { to: '/telemetry', icon: 'telemetry', label: 'Telemetry', note: 'A simulated spacecraft and its alarms' },
];

function MoreMenu() {
  const ref = useRef<HTMLDetailsElement>(null);
  const { pathname } = useLocation();
  const inside = MORE.some((m) => m.to === pathname);

  // biome-ignore lint/correctness/useExhaustiveDependencies: a new page closes the menu.
  useEffect(() => {
    if (ref.current) ref.current.open = false;
  }, [pathname]);

  useEffect(() => {
    const close = (e: PointerEvent | KeyboardEvent) => {
      const menu = ref.current;
      if (!menu?.open) return;
      if (e instanceof KeyboardEvent) {
        if (e.key !== 'Escape') return;
        menu.querySelector('summary')?.focus();
      } else if (menu.contains(e.target as Node)) return;
      menu.open = false;
    };
    window.addEventListener('pointerdown', close);
    window.addEventListener('keydown', close);
    return () => {
      window.removeEventListener('pointerdown', close);
      window.removeEventListener('keydown', close);
    };
  }, []);

  return (
    <details ref={ref} className="more">
      <summary className="topbar__link" aria-current={inside ? 'page' : undefined}>
        More
        <Icon name="down" />
      </summary>
      <nav className="more__menu" aria-label="Reference and engineering">
        {MORE.map((m) => (
          <NavLink key={m.to} className="more__item" to={m.to}>
            <Icon name={m.icon} size={18} />
            <span>
              {m.label}
              <small>{m.note}</small>
            </span>
          </NavLink>
        ))}
      </nav>
    </details>
  );
}

export function Layout({ mode, onToggleMode, children }: Props) {
  const next = mode === 'dark' ? 'Light mode' : 'Dark mode';
  return (
    <>
      <a className="skip-link" href="#main">
        Skip to the page
      </a>
      <header className="topbar">
        <div className="container topbar__inner">
          <NavLink className="wordmark" to="/" aria-label="Kaksha, globe">
            <Mark size={28} />
            kaksha
          </NavLink>
          <nav className="topbar__nav" aria-label="Views">
            <div className="nav-track">
              {EXPLORE.map((e) => (
                <NavLink key={e.to} className="topbar__link" to={e.to} end={e.to === '/'}>
                  <Icon name={e.icon} />
                  {e.label}
                </NavLink>
              ))}
            </div>
          </nav>
          <div className="topbar__end">
            <MoreMenu />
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
