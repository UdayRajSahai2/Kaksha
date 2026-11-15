/**
 * Telemetry dictionary (spec TLM-04): what each payload octet means, and the limits and
 * rules checked on it (TLM-05). The dictionary is JSON (kaksha-sim-1.json), validated here
 * when loaded, so a wrong edit fails at start-up instead of decoding nonsense.
 */
import { z } from 'zod';
import dictionaryJson from './kaksha-sim-1.json' with { type: 'json' };

const Range = z.tuple([z.number(), z.number()]).refine(([lo, hi]) => lo < hi, 'low must be below high');

const Parameter = z.object({
  name: z.string().regex(/^[A-Z][A-Z0-9_]*$/),
  description: z.string(),
  type: z.enum(['u8', 'u16', 'i16', 'u32', 'f32']),
  /** Engineering value = raw * scale + offset. */
  scale: z.number().default(1),
  offset: z.number().default(0),
  unit: z.string(),
  /** For enumerations: raw value to label. */
  states: z.record(z.string(), z.string()).optional(),
  limits: z
    .object({
      /** Outside this range: yellow. */
      yellow: Range.optional(),
      /** Outside this range: red. */
      red: Range.optional(),
      /** For enumerations: states that raise a yellow alarm. */
      yellowStates: z.array(z.string()).optional(),
      /** Largest normal change per second, in the engineering unit. */
      maxRatePerS: z.number().positive().optional(),
      /** Rolling z-score: window in samples and threshold. */
      zScore: z
        .object({ window: z.int().min(30), threshold: z.number().positive(), minStd: z.number().positive() })
        .optional(),
    })
    .default({}),
});

const StuckRule = z.object({
  id: z.string(),
  kind: z.literal('stuck-while-driver-changes'),
  description: z.string(),
  channel: z.string(),
  driver: z.string(),
  windowS: z.int().positive(),
  minRange: z.number().positive(),
  severity: z.enum(['yellow', 'red']),
});

const Packet = z.object({
  apid: z.int().min(0).max(2047),
  name: z.string(),
  parameters: z.array(Parameter).min(1),
});

export const TelemetryDictionary = z.object({
  spacecraft: z.string(),
  synthetic: z.literal(true),
  description: z.string(),
  packets: z.array(Packet).min(1),
  combinedRules: z.array(StuckRule),
});
export type TelemetryDictionary = z.infer<typeof TelemetryDictionary>;
export type TelemetryParameter = z.infer<typeof Parameter>;
export type CombinedRule = z.infer<typeof StuckRule>;

/** The synthetic spacecraft's dictionary (spec TLM-01: labelled synthetic). */
export const KAKSHA_SIM_1: TelemetryDictionary = TelemetryDictionary.parse(dictionaryJson);

const SIZE = { u8: 1, u16: 2, i16: 2, u32: 4, f32: 4 } as const;

export function payloadOctets(parameters: readonly TelemetryParameter[]): number {
  return parameters.reduce((n, p) => n + SIZE[p.type], 0);
}

/** Engineering values from a payload, big-endian, in dictionary order. */
export function decodePayload(
  parameters: readonly TelemetryParameter[],
  payload: Uint8Array,
): Record<string, number> {
  if (payload.length !== payloadOctets(parameters)) {
    throw new RangeError(
      `payload has ${payload.length} octets, dictionary expects ${payloadOctets(parameters)}`,
    );
  }
  const view = new DataView(payload.buffer, payload.byteOffset, payload.byteLength);
  const out: Record<string, number> = {};
  let o = 0;
  for (const p of parameters) {
    const raw =
      p.type === 'u8'
        ? view.getUint8(o)
        : p.type === 'u16'
          ? view.getUint16(o)
          : p.type === 'i16'
            ? view.getInt16(o)
            : p.type === 'u32'
              ? view.getUint32(o)
              : view.getFloat32(o);
    out[p.name] = raw * p.scale + p.offset;
    o += SIZE[p.type];
  }
  return out;
}

/** The inverse: engineering values to a payload; values are rounded and clamped to the type. */
export function encodePayload(
  parameters: readonly TelemetryParameter[],
  values: Record<string, number>,
): Uint8Array {
  const out = new Uint8Array(payloadOctets(parameters));
  const view = new DataView(out.buffer);
  let o = 0;
  for (const p of parameters) {
    const value = values[p.name];
    if (value === undefined) throw new RangeError(`no value for ${p.name}`);
    const raw = (value - p.offset) / p.scale;
    const clamp = (lo: number, hi: number) => Math.min(hi, Math.max(lo, Math.round(raw)));
    if (p.type === 'u8') view.setUint8(o, clamp(0, 255));
    else if (p.type === 'u16') view.setUint16(o, clamp(0, 65_535));
    else if (p.type === 'i16') view.setInt16(o, clamp(-32_768, 32_767));
    else if (p.type === 'u32') view.setUint32(o, clamp(0, 4_294_967_295));
    else view.setFloat32(o, raw);
    o += SIZE[p.type];
  }
  return out;
}
