/**
 * Starts the propagation worker pool for a set of element sets and keeps a snapshot coming at
 * 10 Hz for the view time (spec WEB-04). Shared by the globe and the Industry map, so both draw
 * the same positions.
 */
import type { ElementSet } from '@kaksha/shared';
import { useEffect, useState } from 'react';
import { simTimeMs, useKaksha } from '../state/store.ts';
import { SnapshotEngine } from './engine.ts';
import { PropagationPool } from './pool.ts';

/** Propagation rate: 10 Hz (spec WEB-04). */
const PROPAGATE_EVERY_MS = 100;

export type Catalogue = {
  readonly engine: SnapshotEngine;
  readonly classes: Uint8Array;
  readonly workerCount: number;
};

export function useCatalogue(items: readonly ElementSet[] | undefined): Catalogue | null {
  const [catalogue, setCatalogue] = useState<Catalogue | null>(null);
  useEffect(() => {
    if (items === undefined) return;
    let pool: PropagationPool | null = null;
    let cancelled = false;
    void PropagationPool.start(items).then((started) => {
      pool = started.pool;
      if (cancelled) {
        pool.stop();
        return;
      }
      setCatalogue({
        engine: new SnapshotEngine(started.pool),
        classes: started.classes,
        workerCount: started.pool.workers,
      });
    });
    return () => {
      cancelled = true;
      pool?.stop();
      setCatalogue(null);
    };
  }, [items]);

  // Keep a snapshot just ahead of the drawn time while playing, so the globe interpolates
  // between two real ones instead of extrapolating.
  useEffect(() => {
    if (catalogue === null) return;
    const id = window.setInterval(() => {
      const s = useKaksha.getState();
      const ahead = s.playing ? PROPAGATE_EVERY_MS : 0;
      catalogue.engine.request(Math.round(simTimeMs(s, Date.now() + ahead)));
    }, PROPAGATE_EVERY_MS);
    return () => window.clearInterval(id);
  }, [catalogue]);
  return catalogue;
}
