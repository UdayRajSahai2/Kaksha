/**
 * Manoeuvre detector v1 (spec HIST-02): finds steps in a satellite's mean semi-major axis
 * (orbit raise or lower) and inclination (plane change) across its element-set history.
 *
 * For each element set k, against the previous WINDOW differences:
 * 1. Baseline drift: the median rate of change (km/day or deg/day). Natural decay is drift,
 *    not a manoeuvre.
 * 2. Residual: the step from set k-1 to k minus drift x elapsed time.
 * 3. Noise: 1.4826 x the median absolute deviation (MAD) of the window's residuals, which
 *    estimates the standard deviation for Gaussian noise but ignores outliers; floored so a
 *    very quiet history does not turn rounding into a detection.
 * 4. Candidate: |residual| >= THRESHOLD x noise (a robust z-score).
 * 5. Persistence: the next PERSISTENCE sets must stay at the new level (within half the step),
 *    and the PERSISTENCE sets before the step must agree with the old level. A bad single fit
 *    jumps and comes back, which fails the first test going up and the second coming down.
 * Steps already detected are left out of later windows so they do not inflate the noise.
 *
 * Confidence: 'high' when persistent and |z| >= 2 x threshold; 'medium' when persistent;
 * 'low' when the history ends before persistence can be checked.
 *
 * The thresholds are starting values, measured on labelled cases (spec HIST-03,
 * docs/validation/manoeuvre-detector.md). Change them only with a new DETECTOR_VERSION.
 */
import { MAD_TO_SIGMA, median } from './stats.ts';

export const DETECTOR_VERSION = 'manoeuvre-v1';

export type ElementSample = {
  readonly epochMs: number;
  readonly semiMajorAxisKm: number;
  readonly inclinationDeg: number;
};

export type ManoeuvreKind = 'raise' | 'lower' | 'plane-change';
export type Confidence = 'low' | 'medium' | 'high';

export type ManoeuvreEvent = {
  readonly kind: ManoeuvreKind;
  /** Epoch of the last element set before the step. */
  readonly beforeEpochMs: number;
  /** Epoch of the first element set after it; the manoeuvre happened in between. */
  readonly afterEpochMs: number;
  /** The step beyond the baseline drift: km for raise and lower, degrees for a plane change. */
  readonly step: number;
  readonly robustZ: number;
  readonly confidence: Confidence;
};

export type DetectorOptions = {
  readonly window: number;
  readonly minHistory: number;
  readonly threshold: number;
  readonly persistence: number;
  /** Noise floors: below these the history is treated as this quiet, not quieter. */
  readonly floorAKm: number;
  readonly floorIDeg: number;
};

export const DEFAULT_DETECTOR_OPTIONS: DetectorOptions = {
  window: 20,
  minHistory: 8,
  threshold: 6,
  persistence: 2,
  floorAKm: 0.02,
  floorIDeg: 0.0005,
};

const MS_PER_DAY = 86_400_000;

type Channel = {
  readonly values: readonly number[];
  readonly floor: number;
  readonly up: ManoeuvreKind;
  readonly down: ManoeuvreKind;
};

function detectChannel(epochsMs: readonly number[], channel: Channel, o: DetectorOptions): ManoeuvreEvent[] {
  const { values } = channel;
  const events: ManoeuvreEvent[] = [];
  const flagged = new Set<number>();
  for (let k = 1; k < values.length; k++) {
    const window: number[] = [];
    for (let j = k - 1; j >= 1 && window.length < o.window; j--) if (!flagged.has(j)) window.push(j);
    if (window.length < o.minHistory) continue;

    const dt = (j: number) => ((epochsMs[j] ?? 0) - (epochsMs[j - 1] ?? 0)) / MS_PER_DAY;
    const step = (j: number) => (values[j] ?? 0) - (values[j - 1] ?? 0);
    const rate = median(window.map((j) => step(j) / Math.max(dt(j), 1e-6)));
    const residuals = window.map((j) => step(j) - rate * dt(j));
    const center = median(residuals);
    const noise = Math.max(MAD_TO_SIGMA * median(residuals.map((r) => Math.abs(r - center))), channel.floor);
    const residual = step(k) - rate * dt(k);
    const z = residual / noise;
    if (Math.abs(z) < o.threshold) continue;

    const tBefore = epochsMs[k - 1] ?? 0;
    const before = values[k - 1] ?? 0;
    let anchored = true;
    for (let p = 1; p <= o.persistence && k - 1 - p >= 0; p++) {
      const predicted =
        (values[k - 1 - p] ?? 0) + rate * ((tBefore - (epochsMs[k - 1 - p] ?? 0)) / MS_PER_DAY);
      if (Math.abs(before - predicted) >= Math.abs(residual) / 2) anchored = false;
    }
    if (!anchored) continue;

    const level = values[k] ?? 0;
    const tK = epochsMs[k] ?? 0;
    let checked = 0;
    let persistent = true;
    for (let p = 1; p <= o.persistence && k + p < values.length; p++) {
      const predicted = level + rate * (((epochsMs[k + p] ?? 0) - tK) / MS_PER_DAY);
      if (Math.abs((values[k + p] ?? 0) - predicted) >= Math.abs(residual) / 2) persistent = false;
      checked++;
    }
    if (!persistent) continue;
    flagged.add(k);
    events.push({
      kind: residual > 0 ? channel.up : channel.down,
      beforeEpochMs: epochsMs[k - 1] ?? 0,
      afterEpochMs: tK,
      step: residual,
      robustZ: z,
      confidence: checked < o.persistence ? 'low' : Math.abs(z) >= 2 * o.threshold ? 'high' : 'medium',
    });
  }
  return events;
}

/** Events in time order. `samples` must be ascending by epoch, one per epoch. */
export function detectManoeuvres(
  samples: readonly ElementSample[],
  options: DetectorOptions = DEFAULT_DETECTOR_OPTIONS,
): ManoeuvreEvent[] {
  const epochs = samples.map((s) => s.epochMs);
  const a = detectChannel(
    epochs,
    { values: samples.map((s) => s.semiMajorAxisKm), floor: options.floorAKm, up: 'raise', down: 'lower' },
    options,
  );
  const i = detectChannel(
    epochs,
    {
      values: samples.map((s) => s.inclinationDeg),
      floor: options.floorIDeg,
      up: 'plane-change',
      down: 'plane-change',
    },
    options,
  );
  return [...a, ...i].sort((x, y) => x.afterEpochMs - y.afterEpochMs);
}
