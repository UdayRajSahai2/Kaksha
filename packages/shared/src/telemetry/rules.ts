/**
 * Telemetry rules (spec TLM-05), run on each decoded frame as it arrives:
 * - static limits: outside the yellow range is yellow, outside the red range is red; for
 *   enumerations, listed states are yellow;
 * - rate of change: |change| / elapsed time above the channel's maxRatePerS;
 * - rolling z-score: |value - mean| / standard deviation of the previous `window` samples
 *   above `threshold`, with the deviation floored at `minStd` so a quiet channel does not
 *   turn rounding into alarms;
 * - one combined-channel rule: a channel that stays within `minRange` for `windowS` seconds
 *   although its driver changed state in that time (a temperature that ignores sunlight).
 *
 * The engine keeps one state per (channel, rule) and reports transitions only: an alarm is
 * raised when a rule leaves ok or changes severity, and cleared when it returns to ok.
 */
import type { CombinedRule, TelemetryParameter } from './dictionary.ts';

export type Severity = 'yellow' | 'red';
export type RuleKind = 'limit' | 'rate' | 'z-score' | 'combined' | 'sequence-gap';

export type Transition = {
  readonly channel: string;
  readonly rule: RuleKind | string;
  /** The new state; 'ok' clears the alarm. */
  readonly severity: Severity | 'ok';
  readonly timeMs: number;
  readonly value: number | null;
  readonly message: string;
};

type Sample = { readonly timeMs: number; readonly value: number };

export class RuleEngine {
  private readonly history = new Map<string, Sample[]>();
  private readonly state = new Map<string, Severity>();
  private readonly longest: number;

  private readonly parameters: readonly TelemetryParameter[];
  private readonly combined: readonly CombinedRule[];

  constructor(parameters: readonly TelemetryParameter[], combined: readonly CombinedRule[]) {
    this.parameters = parameters;
    this.combined = combined;
    const windows = parameters.map((p) => p.limits.zScore?.window ?? 2);
    this.longest = Math.max(2, ...windows);
  }

  /** Checks one frame of engineering values; returns the alarm transitions it causes. */
  evaluate(timeMs: number, values: Readonly<Record<string, number>>): Transition[] {
    const out: Transition[] = [];
    for (const p of this.parameters) {
      const value = values[p.name];
      if (value === undefined) continue;
      const past = this.history.get(p.name) ?? [];
      this.check(out, p.name, 'limit', timeMs, value, limitSeverity(p, value), limitMessage(p, value));
      const rate = p.limits.maxRatePerS;
      const previous = past.at(-1);
      if (rate !== undefined && previous !== undefined && timeMs > previous.timeMs) {
        const perS = Math.abs(value - previous.value) / ((timeMs - previous.timeMs) / 1000);
        this.check(
          out,
          p.name,
          'rate',
          timeMs,
          value,
          perS > rate ? 'yellow' : 'ok',
          `changing ${perS.toFixed(3)} ${p.unit}/s, more than ${rate}`,
        );
      }
      const z = p.limits.zScore;
      if (z !== undefined && past.length >= z.window) {
        const window = past.slice(-z.window).map((s) => s.value);
        const mean = window.reduce((a, b) => a + b, 0) / window.length;
        const std = Math.max(
          z.minStd,
          Math.sqrt(window.reduce((a, b) => a + (b - mean) ** 2, 0) / window.length),
        );
        const score = Math.abs(value - mean) / std;
        this.check(
          out,
          p.name,
          'z-score',
          timeMs,
          value,
          score > z.threshold ? 'yellow' : 'ok',
          `${score.toFixed(1)} standard deviations from the last ${z.window} samples`,
        );
      }
      past.push({ timeMs, value });
      if (past.length > this.longest + 1) past.splice(0, past.length - this.longest - 1);
      this.history.set(p.name, past);
    }
    for (const r of this.combined) this.checkCombined(out, r, timeMs, values);
    return out;
  }

  private readonly combinedHistory = new Map<string, Sample[]>();

  private checkCombined(
    out: Transition[],
    r: CombinedRule,
    timeMs: number,
    values: Readonly<Record<string, number>>,
  ) {
    const channel = values[r.channel];
    const driver = values[r.driver];
    if (channel === undefined || driver === undefined) return;
    const c = this.combinedHistory.get(`${r.id}:channel`) ?? [];
    const d = this.combinedHistory.get(`${r.id}:driver`) ?? [];
    c.push({ timeMs, value: channel });
    d.push({ timeMs, value: driver });
    const from = timeMs - r.windowS * 1000;
    while ((c[0]?.timeMs ?? timeMs) < from) c.shift();
    while ((d[0]?.timeMs ?? timeMs) < from) d.shift();
    this.combinedHistory.set(`${r.id}:channel`, c);
    this.combinedHistory.set(`${r.id}:driver`, d);
    const full = (c[0]?.timeMs ?? timeMs) <= from + 2000;
    const range = Math.max(...c.map((s) => s.value)) - Math.min(...c.map((s) => s.value));
    const driverChanged = d.some((s) => s.value !== d[0]?.value);
    const stuck = full && driverChanged && range < r.minRange;
    this.check(out, r.channel, r.id, timeMs, channel, stuck ? r.severity : 'ok', r.description);
  }

  private check(
    out: Transition[],
    channel: string,
    rule: string,
    timeMs: number,
    value: number,
    severity: Severity | 'ok',
    message: string,
  ) {
    const key = `${channel}|${rule}`;
    const current = this.state.get(key) ?? 'ok';
    if (current === severity) return;
    if (severity === 'ok') this.state.delete(key);
    else this.state.set(key, severity);
    out.push({
      channel,
      rule,
      severity,
      timeMs,
      value,
      message: severity === 'ok' ? 'back to normal' : message,
    });
  }
}

export function limitSeverity(p: TelemetryParameter, value: number): Severity | 'ok' {
  const { red, yellow, yellowStates } = p.limits;
  if (red && (value < red[0] || value > red[1])) return 'red';
  if (yellow && (value < yellow[0] || value > yellow[1])) return 'yellow';
  if (yellowStates && p.states && yellowStates.includes(p.states[String(Math.round(value))] ?? ''))
    return 'yellow';
  return 'ok';
}

function limitMessage(p: TelemetryParameter, value: number): string {
  if (p.states) return `state ${p.states[String(Math.round(value))] ?? Math.round(value)}`;
  const { red, yellow } = p.limits;
  const range = limitSeverity(p, value) === 'red' ? red : yellow;
  return range ? `${value.toFixed(3)} ${p.unit} outside ${range[0]} to ${range[1]}` : '';
}

/** A sequence gap as an alarm event: raised and cleared at once, kept for acknowledgement. */
export function sequenceGap(apid: number, missed: number, timeMs: number): Transition {
  return {
    channel: `APID_${apid}`,
    rule: 'sequence-gap',
    severity: 'yellow',
    timeMs,
    value: missed,
    message: `${missed} packet${missed === 1 ? '' : 's'} missing before this one`,
  };
}
