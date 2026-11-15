/**
 * KAKSHA-SIM-1: a synthetic small satellite (spec TLM-01), labelled synthetic everywhere.
 * Simple first-order models, deterministic for a given seed, so a fault scenario always
 * produces the same telemetry:
 * - Orbit: an ISS-like element set with its epoch at the start of the run; sunlight from
 *   Kaksha's own eclipse model (packages/astro, cylindrical shadow; ECL-02).
 * - Power: the arrays give SA_MAX_A in sunlight and nothing in shadow; the loads draw a
 *   current set by the mode; the battery integrates the difference (coulomb counting) and
 *   the arrays are curtailed when it is full. Voltage is linear in state of charge, less a
 *   small resistive drop while discharging.
 * - Thermal: each temperature relaxes towards a sunlit or shadow equilibrium with a time
 *   constant (one node per sensor).
 * - Attitude: a small body rate with noise.
 * The numbers are plausible for a 50 kg class satellite, not taken from any real one.
 *
 * Faults (spec TLM-02): battery degradation (capacity fades over an interval), a stuck
 * sensor (a channel freezes), a temperature spike, packet loss (packets dropped on the link
 * after the on-board sequence counter has advanced) and a time-tagged mode command.
 */
import { isSunlit, type Omm, propagateTeme, satelliteFromOmm, utcMs } from '@kaksha/astro';

export const SPACECRAFT = 'KAKSHA-SIM-1';

const SA_MAX_A = 3.0;
const LOAD_A: Record<number, number> = { 0: 0.8, 1: 1.4, 2: 2.0 };
const CAPACITY_AH = 10;
/** Open-circuit voltage at 0 and 100 % charge (a linear model of a 7-cell lithium-ion pack). */
const V_EMPTY = 25;
const V_FULL = 33;
const R_INTERNAL_OHM = 0.05;
const PANEL_SUN_C = 55;
const PANEL_SHADOW_C = -35;
const PANEL_TAU_S = 900;
const BATT_C = 18;

export type Fault =
  | {
      readonly kind: 'battery-degradation';
      readonly startMs: number;
      readonly endMs: number;
      readonly finalCapacityAh: number;
    }
  | {
      readonly kind: 'stuck-sensor';
      readonly channel: string;
      readonly startMs: number;
      readonly endMs: number;
    }
  | {
      readonly kind: 'temperature-spike';
      readonly channel: string;
      readonly startMs: number;
      readonly durationS: number;
      readonly deltaC: number;
    }
  | { readonly kind: 'packet-loss'; readonly startMs: number; readonly count: number }
  | { readonly kind: 'mode-command'; readonly atMs: number; readonly mode: 0 | 1 | 2 };

export type Frame = {
  readonly timeMs: number;
  readonly sequenceCount: number;
  readonly values: Record<string, number>;
  /** Lost on the link: never reaches the ground. */
  readonly dropped: boolean;
};

/** mulberry32: a small, fast, seedable generator; good enough for sensor noise. */
function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4_294_967_296;
  };
}

/** Standard normal noise by Box-Muller. */
function gaussian(next: () => number): () => number {
  return () => Math.sqrt(-2 * Math.log(1 - next())) * Math.cos(2 * Math.PI * next());
}

export function simOrbit(epochMs: number) {
  const omm: Omm = {
    OBJECT_NAME: SPACECRAFT,
    OBJECT_ID: 'SYNTHETIC',
    EPOCH: new Date(epochMs).toISOString().replace('Z', ''),
    MEAN_MOTION: 15.5,
    ECCENTRICITY: 0.0005,
    INCLINATION: 51.6,
    RA_OF_ASC_NODE: 0,
    ARG_OF_PERICENTER: 0,
    MEAN_ANOMALY: 0,
    NORAD_CAT_ID: 99_999,
    ELEMENT_SET_NO: 1,
    REV_AT_EPOCH: 1,
    BSTAR: 0,
    MEAN_MOTION_DOT: 0,
    MEAN_MOTION_DDOT: 0,
  };
  return satelliteFromOmm(omm);
}

/** Frames every second from startMs for durationS, with the faults applied. */
export function* simulate(
  startMs: number,
  durationS: number,
  faults: readonly Fault[],
  seed = 1,
): Generator<Frame> {
  const noise = gaussian(rng(seed));
  const orbit = simOrbit(startMs);
  let soc = 1;
  let panel = PANEL_SUN_C;
  let mode = 1;
  const frozen = new Map<string, number>();

  for (let i = 0; i < durationS; i++) {
    const t = startMs + i * 1000;
    for (const f of faults) if (f.kind === 'mode-command' && f.atMs <= t && f.atMs > t - 1000) mode = f.mode;

    const p = propagateTeme(orbit, utcMs(t));
    const sunlit = p.ok ? isSunlit(p.state.posTemeKm, utcMs(t)) : false;

    let capacity = CAPACITY_AH;
    for (const f of faults) {
      if (f.kind !== 'battery-degradation' || t < f.startMs) continue;
      const k = Math.min(1, (t - f.startMs) / (f.endMs - f.startMs));
      capacity = CAPACITY_AH + k * (f.finalCapacityAh - CAPACITY_AH);
    }

    const load = LOAD_A[mode] ?? 1.4;
    const available = sunlit ? SA_MAX_A : 0;
    // Full battery: the arrays are shunted down to what the loads take.
    const sa = soc >= 1 && available > load ? load : available;
    soc = Math.min(1, Math.max(0, soc + ((sa - load) / capacity) * (1 / 3600)));
    const discharge = Math.max(0, load - sa);
    const voltage = V_EMPTY + (V_FULL - V_EMPTY) * soc - R_INTERNAL_OHM * discharge;
    panel += ((sunlit ? PANEL_SUN_C : PANEL_SHADOW_C) - panel) / PANEL_TAU_S;

    let battTemp = BATT_C;
    for (const f of faults) {
      if (
        f.kind === 'temperature-spike' &&
        f.channel === 'BATT_TEMP_C' &&
        t >= f.startMs &&
        t < f.startMs + f.durationS * 1000
      ) {
        battTemp += f.deltaC;
      }
    }

    const values: Record<string, number> = {
      MODE: mode,
      SUN_PRESENT: sunlit ? 1 : 0,
      SA_CURRENT_A: Math.max(0, sa + 0.01 * noise()),
      LOAD_CURRENT_A: Math.max(0, load + 0.01 * noise()),
      BATT_VOLTAGE_V: voltage + 0.005 * noise(),
      BATT_SOC_PCT: soc * 100,
      PANEL_TEMP_C: panel + 0.05 * noise(),
      BATT_TEMP_C: battTemp + 0.05 * noise(),
      ATT_RATE_DPS: Math.abs(0.01 + 0.002 * noise()),
    };
    for (const f of faults) {
      if (f.kind !== 'stuck-sensor') continue;
      if (t >= f.startMs && t < f.endMs) {
        if (!frozen.has(f.channel)) frozen.set(f.channel, values[f.channel] ?? 0);
        values[f.channel] = frozen.get(f.channel) ?? 0;
      } else {
        frozen.delete(f.channel);
      }
    }
    const dropped = faults.some(
      (f) => f.kind === 'packet-loss' && t >= f.startMs && t < f.startMs + f.count * 1000,
    );
    yield { timeMs: t, sequenceCount: i, values, dropped };
  }
}

/**
 * The scenario the acceptance test and the demo run: 8 hours, one of each fault, with the
 * first hour clean so false alarms show.
 */
export function demoScenario(startMs: number): Fault[] {
  const h = (hours: number) => startMs + hours * 3_600_000;
  return [
    { kind: 'packet-loss', startMs: h(1), count: 20 },
    { kind: 'temperature-spike', channel: 'BATT_TEMP_C', startMs: h(2), durationS: 120, deltaC: 30 },
    { kind: 'stuck-sensor', channel: 'PANEL_TEMP_C', startMs: h(3), endMs: h(4.5) },
    { kind: 'battery-degradation', startMs: h(4), endMs: h(5), finalCapacityAh: 1.2 },
    { kind: 'mode-command', atMs: h(7), mode: 0 },
  ];
}
