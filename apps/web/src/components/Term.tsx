/**
 * A term with its plain-language meaning one tap away (spec EXP-02). A real button and the
 * browser's own popover, so it works by keyboard and touch, closes with Escape, and is never
 * clipped by a table or a panel.
 */
import { type ReactNode, type ToggleEvent, useId, useRef } from 'react';
import { GLOSSARY, type GlossaryTerm } from '../lib/glossary.ts';

const EDGE_PX = 12;
const GAP_PX = 8;

export function Term({ term, children }: { readonly term: GlossaryTerm; readonly children?: ReactNode }) {
  const id = useId();
  const buttonRef = useRef<HTMLButtonElement>(null);
  const place = (e: ToggleEvent<HTMLSpanElement>) => {
    const at = buttonRef.current?.getBoundingClientRect();
    if (e.newState !== 'open' || !at) return;
    const tip = e.currentTarget;
    const left = Math.min(Math.max(EDGE_PX, at.left), window.innerWidth - tip.offsetWidth - EDGE_PX);
    const below = at.bottom + GAP_PX;
    const fits = below + tip.offsetHeight < window.innerHeight - EDGE_PX;
    tip.style.left = `${left}px`;
    tip.style.top = `${fits ? below : Math.max(EDGE_PX, at.top - GAP_PX - tip.offsetHeight)}px`;
  };
  return (
    <>
      <button ref={buttonRef} type="button" className="term" popoverTarget={id}>
        {children ?? term}
      </button>
      <span id={id} popover="auto" role="note" className="term__tip" onToggle={place}>
        <strong>{children ?? term}</strong>
        {GLOSSARY[term]}
      </span>
    </>
  );
}
