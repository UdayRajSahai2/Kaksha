/// <reference lib="webworker" />
/**
 * One propagation worker: holds a slice of the catalogue, propagates it on request and
 * transfers the result buffers back (spec WEB-02). The pool in pool.ts owns up to 3 of these.
 */
import type { ElementSet } from '@kaksha/shared';
import { type Catalog, loadCatalog, propagateInto } from './propagation.ts';

export type WorkerRequest =
  | { readonly kind: 'load'; readonly elements: readonly ElementSet[] }
  | { readonly kind: 'propagate'; readonly requestId: number; readonly tUtcMs: number };

export type WorkerResponse =
  | { readonly kind: 'loaded'; readonly classes: Uint8Array }
  | {
      readonly kind: 'propagated';
      readonly requestId: number;
      readonly tUtcMs: number;
      readonly posEcefKm: Float32Array;
      readonly latLonDeg: Float32Array;
      readonly elapsedMs: number;
    };

declare const self: DedicatedWorkerGlobalScope;
let catalog: Catalog | null = null;

self.onmessage = (event: MessageEvent<WorkerRequest>) => {
  const request = event.data;
  if (request.kind === 'load') {
    catalog = loadCatalog(request.elements);
    const response: WorkerResponse = { kind: 'loaded', classes: catalog.classes };
    self.postMessage(response);
    return;
  }
  if (catalog === null) return;
  const started = performance.now();
  const n = catalog.satellites.length;
  const posEcefKm = new Float32Array(n * 3);
  const latLonDeg = new Float32Array(n * 2);
  propagateInto(catalog, request.tUtcMs, posEcefKm, latLonDeg);
  const response: WorkerResponse = {
    kind: 'propagated',
    requestId: request.requestId,
    tUtcMs: request.tUtcMs,
    posEcefKm,
    latLonDeg,
    elapsedMs: performance.now() - started,
  };
  self.postMessage(response, [posEcefKm.buffer, latLonDeg.buffer]);
};
