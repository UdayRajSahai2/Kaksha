/**
 * CelesTrak SATCAT client (spec MAP-01): the full satellite catalogue as CSV.
 *
 * Sources, read 16 November 2026:
 * - celestrak.org/satcat/satcat-format.php: RFC 4180 CSV, a header line of field names, then
 *   one row per catalogued object; columns OBJECT_NAME, OBJECT_ID, NORAD_CAT_ID, OBJECT_TYPE,
 *   OPS_STATUS_CODE, OWNER, LAUNCH_DATE, LAUNCH_SITE, DECAY_DATE, PERIOD (min), INCLINATION
 *   (deg), APOGEE and PERIGEE (km altitude), RCS (m^2), DATA_STATUS_CODE, ORBIT_CENTER,
 *   ORBIT_TYPE; dates ISO 8601 year-month-day; numeric fields empty when there is no data.
 * - celestrak.org/usage-policy.php (updated 2026-11-16): "The SATCAT updates manually once or
 *   twice a day"; "only download data once per update"; machine clients stop on any non-200
 *   response; request compressed data (Node's fetch asks for gzip and brotli by default).
 * The file is pub/satcat.csv (downloaded the same way on 15 November 2026 for the reentry
 * validation cases).
 */
import { z } from 'zod';
import { csvRecords } from './csv.ts';
import type { PoliteClient, SourceResponse } from './http.ts';

export const SATCAT_URL = 'https://celestrak.org/pub/satcat.csv';
export const SATCAT_REQUEST = 'SATCAT';
const HOUR_MS = 3_600_000;
/** At most one download in 12 hours: SATCAT updates once or twice a day. */
export const SATCAT_REFRESH_MS = 12 * HOUR_MS;

export function fetchSatcat(client: PoliteClient): Promise<SourceResponse> {
  return client.get({
    url: SATCAT_URL,
    cacheKey: SATCAT_REQUEST,
    freshForMs: SATCAT_REFRESH_MS,
    extension: 'csv',
  });
}

const blankToNull = (v: string) => (v.trim() === '' ? null : v.trim());
const text = z.string().transform(blankToNull);
const isoDate = z
  .string()
  .transform(blankToNull)
  .refine((v) => v === null || /^\d{4}-\d{2}-\d{2}$/.test(v), 'not a YYYY-MM-DD date');
const number = z
  .string()
  .transform(blankToNull)
  .transform((v, ctx) => {
    if (v === null) return null;
    const n = Number(v);
    if (!Number.isFinite(n)) {
      ctx.addIssue({ code: 'custom', message: `not a number: ${v}` });
      return z.NEVER;
    }
    return n;
  });

const Row = z.object({
  OBJECT_NAME: z.string().transform((v) => v.trim()),
  OBJECT_ID: text,
  NORAD_CAT_ID: z
    .string()
    .regex(/^\d{1,9}$/)
    .transform(Number),
  OBJECT_TYPE: z.enum(['PAY', 'R/B', 'DEB', 'UNK']),
  OPS_STATUS_CODE: z
    .string()
    .transform(blankToNull)
    .pipe(z.enum(['+', '-', 'P', 'B', 'S', 'X', 'D', '?']).nullable()),
  OWNER: z.string().transform((v) => v.trim() || 'UNK'),
  LAUNCH_DATE: isoDate,
  LAUNCH_SITE: text,
  DECAY_DATE: isoDate,
  PERIOD: number,
  INCLINATION: number,
  APOGEE: number,
  PERIGEE: number,
  RCS: number,
  DATA_STATUS_CODE: text,
  ORBIT_CENTER: text,
  ORBIT_TYPE: text,
});

export type SatcatRow = {
  readonly norad_id: number;
  readonly object_name: string;
  readonly object_id: string | null;
  readonly object_type: 'PAY' | 'R/B' | 'DEB' | 'UNK';
  readonly ops_status_code: '+' | '-' | 'P' | 'B' | 'S' | 'X' | 'D' | '?' | null;
  readonly owner: string;
  readonly launch_date: string | null;
  readonly launch_site: string | null;
  readonly decay_date: string | null;
  readonly period_min: number | null;
  readonly inclination_deg: number | null;
  readonly apogee_km: number | null;
  readonly perigee_km: number | null;
  readonly rcs_m2: number | null;
  readonly data_status_code: string | null;
  readonly orbit_center: string | null;
  readonly orbit_type: string | null;
};

export type ParsedSatcat = {
  readonly rows: SatcatRow[];
  readonly rejected: { line: number; reason: string }[];
};

/**
 * Every row that validates; rows that do not are counted, not stored. A file whose header
 * lacks a required column, or where most rows fail, is an error for the whole run: the
 * format has changed and a human should look.
 */
export function parseSatcat(body: string): ParsedSatcat {
  const records = csvRecords(body);
  const header = Object.keys(records[0] ?? {});
  const missing = Object.keys(Row.shape).filter((c) => !header.includes(c));
  if (records.length === 0) throw new Error('SATCAT file has no rows');
  if (missing.length > 0) throw new Error(`SATCAT header lacks ${missing.join(', ')}`);

  const rows: SatcatRow[] = [];
  const rejected: { line: number; reason: string }[] = [];
  records.forEach((record, i) => {
    const parsed = Row.safeParse(record);
    if (!parsed.success) {
      rejected.push({ line: i + 2, reason: parsed.error.issues[0]?.message ?? 'invalid' });
      return;
    }
    const r = parsed.data;
    rows.push({
      norad_id: r.NORAD_CAT_ID,
      object_name: r.OBJECT_NAME,
      object_id: r.OBJECT_ID,
      object_type: r.OBJECT_TYPE,
      ops_status_code: r.OPS_STATUS_CODE,
      owner: r.OWNER,
      launch_date: r.LAUNCH_DATE,
      launch_site: r.LAUNCH_SITE,
      decay_date: r.DECAY_DATE,
      period_min: r.PERIOD,
      inclination_deg: r.INCLINATION,
      apogee_km: r.APOGEE,
      perigee_km: r.PERIGEE,
      rcs_m2: r.RCS,
      data_status_code: r.DATA_STATUS_CODE,
      orbit_center: r.ORBIT_CENTER,
      orbit_type: r.ORBIT_TYPE,
    });
  });
  if (rejected.length > rows.length) {
    throw new Error(`SATCAT rejected ${rejected.length} of ${records.length} rows: ${rejected[0]?.reason}`);
  }
  return { rows, rejected };
}
