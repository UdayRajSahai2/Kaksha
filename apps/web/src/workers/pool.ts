/**
 * The propagation worker pool (spec WEB-02). Element sets are split into contiguous slices,
 * one per worker, sent once; each propagation request returns one merged snapshot.
 * At most 3 workers: the dev laptop has 4 cores and the main thread needs one.
 */
import type { ElementSet } from '@kaksha/shared';
import type { WorkerRequest, WorkerResponse } from './propagation.worker.ts';

export type Snapshot = {
  readonly tUtcMs: number;
  /** x, y, z per object, km, Earth-fixed (pseudo Earth-fixed: GMST rotation only). */
  readonly posEcefKm: Float32Array;
  /** Geodetic latitude, longitude per object, degrees. */
  readonly latLonDeg: Float32Array;
  /** Wall time of the slowest worker, for the performance readout. */
  readonly elapsedMs: number;
};

const MAX_WORKERS = 3;

type Slice = { readonly worker: Worker; readonly start: number; readonly count: number };

export class PropagationPool {
  readonly count: number;
  private readonly slices: Slice[];
  private nextRequestId = 0;

  private constructor(count: number, slices: Slice[]) {
    this.count = count;
    this.slices = slices;
  }

  /** Starts the workers and loads the catalogue; resolves with each object's orbit class index. */
  static async start(
    elements: readonly ElementSet[],
  ): Promise<{ pool: PropagationPool; classes: Uint8Array }> {
    const workerCount = Math.max(1, Math.min(MAX_WORKERS, (navigator.hardwareConcurrency || 2) - 1));
    const size = Math.max(1, Math.ceil(elements.length / workerCount));
    const slices: Slice[] = [];
    for (let start = 0; start === 0 || start < elements.length; start += size) {
      const worker = new Worker(new URL('./propagation.worker.ts', import.meta.url), { type: 'module' });
      slices.push({ worker, start, count: Math.max(0, Math.min(size, elements.length - start)) });
    }
    const classes = new Uint8Array(elements.length);
    await Promise.all(
      slices.map(
        (slice) =>
          new Promise<void>((resolve, reject) => {
            slice.worker.onerror = (event) => reject(new Error(event.message));
            slice.worker.onmessage = (event: MessageEvent<WorkerResponse>) => {
              if (event.data.kind !== 'loaded') return;
              classes.set(event.data.classes, slice.start);
              resolve();
            };
            const request: WorkerRequest = {
              kind: 'load',
              elements: elements.slice(slice.start, slice.start + slice.count),
            };
            slice.worker.postMessage(request);
          }),
      ),
    );
    return { pool: new PropagationPool(elements.length, slices), classes };
  }

  propagate(tUtcMs: number): Promise<Snapshot> {
    const requestId = this.nextRequestId++;
    const posEcefKm = new Float32Array(this.count * 3);
    const latLonDeg = new Float32Array(this.count * 2);
    let elapsedMs = 0;
    return Promise.all(
      this.slices.map(
        (slice) =>
          new Promise<void>((resolve) => {
            const onMessage = (event: MessageEvent<WorkerResponse>) => {
              const data = event.data;
              if (data.kind !== 'propagated' || data.requestId !== requestId) return;
              slice.worker.removeEventListener('message', onMessage);
              posEcefKm.set(data.posEcefKm, slice.start * 3);
              latLonDeg.set(data.latLonDeg, slice.start * 2);
              elapsedMs = Math.max(elapsedMs, data.elapsedMs);
              resolve();
            };
            slice.worker.addEventListener('message', onMessage);
            const request: WorkerRequest = { kind: 'propagate', requestId, tUtcMs };
            slice.worker.postMessage(request);
          }),
      ),
    ).then(() => ({ tUtcMs, posEcefKm, latLonDeg, elapsedMs }));
  }

  get workers(): number {
    return this.slices.length;
  }

  stop(): void {
    for (const slice of this.slices) slice.worker.terminate();
  }
}
