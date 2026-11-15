/**
 * Keeps the two latest propagated snapshots and serves interpolated positions to the
 * renderers (spec WEB-04). The globe reads positionsAt() every frame; the map reads latest.
 */
import { interpolatePositions, interpolationAlpha } from './interpolate.ts';
import type { PropagationPool, Snapshot } from './pool.ts';

export class SnapshotEngine {
  private previous: Snapshot | null = null;
  private current: Snapshot | null = null;
  private inFlight = false;
  private readonly listeners = new Set<(snapshot: Snapshot) => void>();

  private readonly pool: PropagationPool;

  constructor(pool: PropagationPool) {
    this.pool = pool;
  }

  get latest(): Snapshot | null {
    return this.current;
  }

  /** Requests a snapshot at `tUtcMs` unless one is already on its way or already there. */
  request(tUtcMs: number): void {
    if (this.inFlight || this.current?.tUtcMs === tUtcMs) return;
    this.inFlight = true;
    void this.pool.propagate(tUtcMs).then((snapshot) => {
      this.previous = this.current;
      this.current = snapshot;
      this.inFlight = false;
      for (const listener of this.listeners) listener(snapshot);
    });
  }

  subscribe(listener: (snapshot: Snapshot) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  /** Writes positions at `tUtcMs` (km, Earth-fixed) into `out`; false before the first snapshot. */
  positionsAt(tUtcMs: number, out: Float32Array): boolean {
    const b = this.current;
    if (b === null) return false;
    const a = this.previous;
    if (a === null || a.posEcefKm.length !== out.length) {
      out.set(b.posEcefKm);
      return true;
    }
    interpolatePositions(a.posEcefKm, b.posEcefKm, interpolationAlpha(a.tUtcMs, b.tUtcMs, tUtcMs), out);
    return true;
  }
}
