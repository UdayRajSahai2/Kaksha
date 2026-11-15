/**
 * Manoeuvre detector against labelled manoeuvres (spec HIST-03). Pure: the CLI in
 * validate-manoeuvres.ts loads events and histories and prints the result.
 *
 * Rules, fixed before the first run:
 * - A label is a UTC window [startMs, endMs] (the burn, or the day for day-only ISS labels).
 * - A detected event (manoeuvre between beforeEpoch and afterEpoch) matches a label on the same
 *   object if afterEpoch >= startMs and beforeEpoch <= endMs + MATCH_LAG. The lag allows the
 *   first element set after a burn to still be a pre-burn fit.
 * - A label is scoreable only if the object has at least MIN_SETS_BEFORE element sets before
 *   it and MIN_SETS_AFTER after it (the detector needs a baseline and persistence).
 * - Recall = matched scoreable labels / scoreable labels, overall and for 'high' confidence.
 * - False positives: on GPS, detections that match no label (NANUs announce every GPS
 *   manoeuvre); on rocket bodies and debris, every detection (they cannot manoeuvre).
 */

export const MATCH_LAG_MS = 2 * 86_400_000;
export const MIN_SETS_BEFORE = 8;
export const MIN_SETS_AFTER = 3;

export type LabelWindow = {
  readonly noradId: number;
  readonly startMs: number;
  readonly endMs: number;
  readonly id: string;
};

export type DetectedEvent = {
  readonly noradId: number;
  readonly beforeEpochMs: number;
  readonly afterEpochMs: number;
  readonly confidence: 'low' | 'medium' | 'high';
};

/** "JJJ/HHMM" day-of-year and UTC time in a year, to UTC milliseconds. */
export function dayOfYearMs(year: number, jjjHhmm: string): number {
  const m = /^(\d{3})\/(\d{2})(\d{2})$/.exec(jjjHhmm);
  if (m === null) throw new Error(`Not JJJ/HHMM: ${jjjHhmm}`);
  const [, day, hour, minute] = m.map(Number) as [number, number, number, number];
  return Date.UTC(year, 0, day, hour, minute);
}

export function matches(event: DetectedEvent, label: LabelWindow, lagMs = MATCH_LAG_MS): boolean {
  return (
    event.noradId === label.noradId &&
    event.afterEpochMs >= label.startMs &&
    event.beforeEpochMs <= label.endMs + lagMs
  );
}

/** Whether the history around a label is enough for the detector to have a chance. */
export function scoreable(label: LabelWindow, epochsMs: readonly number[]): boolean {
  const before = epochsMs.filter((t) => t < label.startMs).length;
  const after = epochsMs.filter((t) => t > label.endMs).length;
  return before >= MIN_SETS_BEFORE && after >= MIN_SETS_AFTER;
}

export type Recall = {
  readonly labels: number;
  readonly scoreable: number;
  readonly found: number;
  readonly foundHigh: number;
  readonly missed: readonly LabelWindow[];
};

export function recall(
  labels: readonly LabelWindow[],
  events: readonly DetectedEvent[],
  epochsByObject: ReadonlyMap<number, readonly number[]>,
  lagMs = MATCH_LAG_MS,
): Recall {
  const usable = labels.filter((l) => scoreable(l, epochsByObject.get(l.noradId) ?? []));
  const missed: LabelWindow[] = [];
  let found = 0;
  let foundHigh = 0;
  for (const label of usable) {
    const hits = events.filter((e) => matches(e, label, lagMs));
    if (hits.length === 0) missed.push(label);
    else found++;
    if (hits.some((e) => e.confidence === 'high')) foundHigh++;
  }
  return { labels: labels.length, scoreable: usable.length, found, foundHigh, missed };
}

/** Detections on the given objects inside [fromMs, toMs] that match none of the labels. */
export function unmatched(
  events: readonly DetectedEvent[],
  labels: readonly LabelWindow[],
  noradIds: ReadonlySet<number>,
  fromMs: number,
  toMs: number,
  lagMs = MATCH_LAG_MS,
): DetectedEvent[] {
  return events.filter(
    (e) =>
      noradIds.has(e.noradId) &&
      e.afterEpochMs >= fromMs &&
      e.afterEpochMs <= toMs &&
      !labels.some((l) => matches(e, l, lagMs)),
  );
}
