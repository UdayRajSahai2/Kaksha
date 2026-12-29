/** A small, to-scale-by-order picture of where an orbit class lies: the Earth, and its ring. */
import type { OrbitClass } from '@kaksha/astro';

const RING: Record<OrbitClass, { rx: number; ry: number; cx: number }> = {
  LEO: { rx: 11, ry: 11, cx: 32 },
  MEO: { rx: 19, ry: 19, cx: 32 },
  GEO: { rx: 27, ry: 27, cx: 32 },
  HEO: { rx: 25, ry: 13, cx: 41 },
};

export function OrbitMark({ orbitClass }: { readonly orbitClass: OrbitClass }) {
  const r = RING[orbitClass];
  return (
    <svg viewBox="0 0 68 64" width="68" height="64" aria-hidden="true" className="orbit-mark">
      <circle cx="32" cy="32" r="7" className="orbit-mark__earth" />
      <ellipse
        cx={r.cx}
        cy="32"
        rx={r.rx}
        ry={r.ry}
        className={`orbit-mark__ring orbit-mark__ring--${orbitClass.toLowerCase()}`}
      />
    </svg>
  );
}
