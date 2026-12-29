/**
 * The one store (spec WEB-01): time, selection, filters and ground station. Every view
 * subscribes to the slices it needs, so a change in one view shows in all of them.
 *
 * Time: simulation time runs as anchorSimMs + (wall now - anchorWallMs) * rate while playing.
 * Read it with simTimeMs(state, Date.now()); changing rate or pausing re-anchors.
 */
import type { OrbitClass } from '@kaksha/astro';
import { create } from 'zustand';

export type Station = {
  readonly name: string;
  readonly latDeg: number;
  readonly lonDeg: number;
  readonly heightKm: number;
  readonly maskDeg: number;
};

/** Playback rates, sim seconds per wall second. */
export const RATES = [1, 10, 60, 600, 3600] as const;
export type Rate = (typeof RATES)[number];

type TimeState = {
  readonly anchorSimMs: number;
  readonly anchorWallMs: number;
  readonly playing: boolean;
  readonly rate: Rate;
};

export type KakshaState = TimeState & {
  readonly selectedNoradId: number | null;
  readonly visibleClasses: ReadonlySet<OrbitClass>;
  readonly station: Station;
  setTime: (simMs: number) => void;
  stepTime: (deltaMs: number) => void;
  togglePlay: () => void;
  setRate: (rate: Rate) => void;
  goLive: () => void;
  select: (noradId: number | null) => void;
  toggleClass: (orbitClass: OrbitClass) => void;
  showClasses: (orbitClasses: readonly OrbitClass[]) => void;
  setStation: (station: Station) => void;
};

export function simTimeMs(state: TimeState, wallMs: number): number {
  return state.playing ? state.anchorSimMs + (wallMs - state.anchorWallMs) * state.rate : state.anchorSimMs;
}

const STATION_KEY = 'kaksha-ground-station';
/** The workbench's earlier key, with the fields as strings; read once if the new key is empty. */
const LEGACY_STATION_KEY = 'kaksha-station';
const DEFAULT_STATION: Station = {
  name: 'Bengaluru',
  latDeg: 12.9716,
  lonDeg: 77.5946,
  heightKm: 0.92,
  maskDeg: 10,
};

/** Ground stations stay in the browser (docs/SAFETY_REVIEW.md, privacy). */
function loadStation(): Station {
  try {
    const saved: unknown = JSON.parse(
      localStorage.getItem(STATION_KEY) ?? localStorage.getItem(LEGACY_STATION_KEY) ?? 'null',
    );
    if (saved && typeof saved === 'object') {
      const s = saved as Record<string, unknown>;
      const station: Station = {
        name: typeof s.name === 'string' ? s.name : DEFAULT_STATION.name,
        latDeg: Number(s.latDeg),
        lonDeg: Number(s.lonDeg),
        heightKm: Number(s.heightKm),
        maskDeg: Number(s.maskDeg),
      };
      const valid =
        Math.abs(station.latDeg) <= 90 &&
        Math.abs(station.lonDeg) <= 180 &&
        Number.isFinite(station.heightKm) &&
        Number.isFinite(station.maskDeg);
      if (valid) return station;
    }
  } catch {
    // Unreadable or blocked storage: fall back to the default station.
  }
  return DEFAULT_STATION;
}

export const useKaksha = create<KakshaState>()((set, get) => {
  const reanchor = (patch: Partial<TimeState>) => {
    const now = Date.now();
    set({ anchorSimMs: simTimeMs(get(), now), anchorWallMs: now, ...patch });
  };
  return {
    // Opens at the present, paused: time playback is never forced on (docs/CRAFT_REVIEW.md).
    anchorSimMs: Date.now(),
    anchorWallMs: Date.now(),
    playing: false,
    rate: 1,
    selectedNoradId: null,
    visibleClasses: new Set<OrbitClass>(['LEO', 'MEO', 'GEO', 'HEO']),
    station: loadStation(),
    setTime: (simMs) => set({ anchorSimMs: simMs, anchorWallMs: Date.now() }),
    stepTime: (deltaMs) => {
      const now = Date.now();
      set({ anchorSimMs: simTimeMs(get(), now) + deltaMs, anchorWallMs: now });
    },
    togglePlay: () => reanchor({ playing: !get().playing }),
    setRate: (rate) => reanchor({ rate }),
    goLive: () => set({ anchorSimMs: Date.now(), anchorWallMs: Date.now(), playing: true, rate: 1 }),
    select: (noradId) => set({ selectedNoradId: noradId }),
    toggleClass: (orbitClass) => {
      const next = new Set(get().visibleClasses);
      if (next.has(orbitClass)) next.delete(orbitClass);
      else next.add(orbitClass);
      set({ visibleClasses: next });
    },
    showClasses: (orbitClasses) => set({ visibleClasses: new Set(orbitClasses) }),
    setStation: (station) => {
      try {
        localStorage.setItem(STATION_KEY, JSON.stringify(station));
      } catch {
        // Storage blocked: the station still applies for this visit.
      }
      set({ station });
    },
  };
});
