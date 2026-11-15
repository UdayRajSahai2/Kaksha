/**
 * Validates one OMM record before it is stored (spec ING-03). A record either becomes a row
 * for element_sets or a reject with a machine-readable reason and a human-readable detail.
 *
 * Checks, in order: shape and types, epoch format and range, eccentricity, mean motion, epoch
 * not more than an orbit ahead, inclination, TLE
 * checksums when TLE lines are present, and finally that SGP4 initialises on the elements
 * (the same loader the app propagates with, so nothing stored is unusable).
 */
import { satelliteFromOmm, tleChecksumValid } from '@kaksha/astro';
import { z } from 'zod';

const OmmRecord = z.object({
  OBJECT_NAME: z.string().nullish(),
  OBJECT_ID: z.string().nullish(),
  EPOCH: z.string(),
  MEAN_MOTION: z.number(),
  ECCENTRICITY: z.number(),
  INCLINATION: z.number(),
  RA_OF_ASC_NODE: z.number(),
  ARG_OF_PERICENTER: z.number(),
  MEAN_ANOMALY: z.number(),
  // 9 digits: CelesTrak serves 9-digit numbers for supplemental objects.
  NORAD_CAT_ID: z.number().int().positive().max(999_999_999),
  ELEMENT_SET_NO: z.number().int().nullish(),
  REV_AT_EPOCH: z.number().int().nullish(),
  BSTAR: z.number(),
  MEAN_MOTION_DOT: z.number(),
  MEAN_MOTION_DDOT: z.number(),
  TLE_LINE1: z.string().nullish(),
  TLE_LINE2: z.string().nullish(),
});

export type ValidElementSet = {
  readonly noradId: number;
  /** ISO 8601 UTC with a Z, at the record's full (microsecond) precision. */
  readonly epochIso: string;
  readonly objectName: string | null;
  readonly objectId: string | null;
  readonly meanMotionRevDay: number;
  readonly eccentricity: number;
  readonly inclinationDeg: number;
  readonly raanDeg: number;
  readonly argPerigeeDeg: number;
  readonly meanAnomalyDeg: number;
  readonly bstarPerEarthRadii: number;
  readonly meanMotionDotRevDay2: number;
  readonly meanMotionDdotRevDay3: number;
  readonly elementSetNo: number | null;
  readonly revAtEpoch: number | null;
  readonly tleLine1: string | null;
  readonly tleLine2: string | null;
};

export type RejectReason =
  | 'schema'
  | 'epoch-format'
  | 'epoch-too-early'
  | 'epoch-in-future'
  | 'eccentricity-out-of-range'
  | 'mean-motion-not-positive'
  | 'inclination-out-of-range'
  | 'tle-checksum'
  | 'sgp4-init';

export type Rejected = {
  readonly reason: RejectReason;
  readonly detail: string;
  readonly noradId: number | null;
  readonly epochText: string | null;
};

export type Validation =
  | { readonly ok: true; readonly value: ValidElementSet }
  | { readonly ok: false; readonly reject: Rejected };

// OMM epochs as CelesTrak and Space-Track write them: UTC, no offset, up to 6 decimals.
const OMM_EPOCH = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{1,6})?Z?$/;
/** Sputnik 1 launched 4 October 1957; no element set can be older. */
const FIRST_LAUNCH_UTC_MS = Date.UTC(1957, 9, 4);
/**
 * An epoch after the download is allowed up to one orbital period ahead; no Earth orbit's
 * period is under about 85 minutes, which also covers clock skew. Most epochs are in the
 * past, but deep-space element sets can sit ahead:
 * in CelesTrak's active group of 12 November 2026, CXO (period 2.6 days) was 20 h ahead and
 * XMM-Newton (2.0 days) 8 h ahead, the only two of 16,899. Anything further is an error.
 */
const MS_PER_DAY = 86_400_000;
const MAX_INCLINATION_DEG = 180;

/** `fetchedAtMs` is when the data was downloaded; later epochs are checked against one orbital period. */
export function validateOmm(raw: unknown, fetchedAtMs: number): Validation {
  const parsed = OmmRecord.safeParse(raw);
  const r = raw as Record<string, unknown> | null;
  const loose = {
    noradId: typeof r?.NORAD_CAT_ID === 'number' ? r.NORAD_CAT_ID : null,
    epochText: typeof r?.EPOCH === 'string' ? r.EPOCH : null,
  };
  const reject = (reason: RejectReason, detail: string): Validation => ({
    ok: false,
    reject: { reason, detail, ...loose },
  });
  if (!parsed.success) return reject('schema', z.prettifyError(parsed.error));
  const omm = parsed.data;

  const epochIso = omm.EPOCH.endsWith('Z') ? omm.EPOCH : `${omm.EPOCH}Z`;
  const epochMs = Date.parse(epochIso);
  // The round trip catches calendar-invalid dates such as 2026-02-30 that Date.parse may roll over.
  if (
    !OMM_EPOCH.test(omm.EPOCH) ||
    Number.isNaN(epochMs) ||
    new Date(epochMs).toISOString().slice(0, 19) !== epochIso.slice(0, 19)
  ) {
    return reject('epoch-format', `EPOCH ${omm.EPOCH} is not a UTC time like 2026-11-12T04:11:25.732896`);
  }
  if (epochMs < FIRST_LAUNCH_UTC_MS)
    return reject('epoch-too-early', `EPOCH ${omm.EPOCH} is before 1957-10-04`);
  if (!(omm.ECCENTRICITY >= 0 && omm.ECCENTRICITY < 1)) {
    return reject('eccentricity-out-of-range', `ECCENTRICITY ${omm.ECCENTRICITY} is outside [0, 1)`);
  }
  if (!(omm.MEAN_MOTION > 0)) {
    return reject('mean-motion-not-positive', `MEAN_MOTION ${omm.MEAN_MOTION} rev/day is not positive`);
  }
  const periodMs = MS_PER_DAY / omm.MEAN_MOTION;
  if (epochMs > fetchedAtMs + periodMs) {
    return reject('epoch-in-future', `EPOCH ${omm.EPOCH} is more than one orbit after the download time`);
  }
  if (!(omm.INCLINATION >= 0 && omm.INCLINATION <= MAX_INCLINATION_DEG)) {
    return reject('inclination-out-of-range', `INCLINATION ${omm.INCLINATION} deg is outside [0, 180]`);
  }
  const tleLine1 = omm.TLE_LINE1 ?? null;
  const tleLine2 = omm.TLE_LINE2 ?? null;
  for (const [n, line] of [tleLine1, tleLine2].entries()) {
    if (line !== null && !tleChecksumValid(line)) {
      return reject('tle-checksum', `TLE line ${n + 1} fails its checksum`);
    }
  }

  try {
    satelliteFromOmm({
      ...omm,
      OBJECT_NAME: omm.OBJECT_NAME ?? '',
      OBJECT_ID: omm.OBJECT_ID ?? '',
      ELEMENT_SET_NO: omm.ELEMENT_SET_NO ?? 0,
      REV_AT_EPOCH: omm.REV_AT_EPOCH ?? 0,
    });
  } catch (error) {
    if (!(error instanceof RangeError)) throw error;
    return reject('sgp4-init', error.message);
  }

  return {
    ok: true,
    value: {
      noradId: omm.NORAD_CAT_ID,
      epochIso,
      objectName: omm.OBJECT_NAME ?? null,
      objectId: omm.OBJECT_ID ?? null,
      meanMotionRevDay: omm.MEAN_MOTION,
      eccentricity: omm.ECCENTRICITY,
      inclinationDeg: omm.INCLINATION,
      raanDeg: omm.RA_OF_ASC_NODE,
      argPerigeeDeg: omm.ARG_OF_PERICENTER,
      meanAnomalyDeg: omm.MEAN_ANOMALY,
      bstarPerEarthRadii: omm.BSTAR,
      meanMotionDotRevDay2: omm.MEAN_MOTION_DOT,
      meanMotionDdotRevDay3: omm.MEAN_MOTION_DDOT,
      elementSetNo: omm.ELEMENT_SET_NO ?? null,
      revAtEpoch: omm.REV_AT_EPOCH ?? null,
      tleLine1,
      tleLine2,
    },
  };
}
