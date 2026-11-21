/**
 * JPL Horizons client (spec BEY-02): heliocentric state vectors of deep-space spacecraft.
 *
 * Source: the Horizons API documentation (ssd-api.jpl.nasa.gov/doc/horizons.html) and the SSD
 * API fair-use policy (ssd-api.jpl.nasa.gov), read 15 November 2026:
 * - GET https://ssd.jpl.nasa.gov/api/horizons.api with single-quoted values; format=json
 *   returns {signature: {source, version}, result: <text>} and an `error` field when Horizons
 *   reports one. Always check the signature version.
 * - VECTORS tables sit between $$SOE and $$EOE; with CSV_FORMAT='YES' a header line names the
 *   columns. Time tags are TDB unless TIME_TYPE says otherwise.
 * - Fair use: "only one API request at a time", cache rather than repeat, back off on errors,
 *   and "a valid, application-specific User-Agent request header that includes correct product
 *   name, version, and contact information". So this client refuses to run without a contact.
 *   The APIs may not be embedded in a website: only the worker calls Horizons.
 */
import { createPoliteClient, type FetchLike, type PoliteClient, type SourceResponse } from './http.ts';

export const HORIZONS = 'jpl-horizons';
const API = 'https://ssd.jpl.nasa.gov/api/horizons.api';
const MIN_SPACING_MS = 15_000;
/** Spacecraft trajectories are updated weekly or monthly; a day-old copy is fresh enough. */
const FRESH_FOR_MS = 24 * 3_600_000;
const CACHE_RETENTION_MS = 60 * 24 * 3_600_000;

/**
 * About 15 deep-space spacecraft (spec BEY-02), by Horizons ID. `expect` must appear in the
 * response's target name, so a wrong ID is caught instead of stored under the wrong name.
 */
export const HORIZONS_SPACECRAFT: readonly {
  readonly id: number;
  readonly name: string;
  readonly expect: string;
}[] = [
  { id: -31, name: 'Voyager 1', expect: 'Voyager 1' },
  { id: -32, name: 'Voyager 2', expect: 'Voyager 2' },
  { id: -98, name: 'New Horizons', expect: 'New Horizons' },
  { id: -96, name: 'Parker Solar Probe', expect: 'Parker Solar Probe' },
  { id: -144, name: 'Solar Orbiter', expect: 'Solar Orbiter' },
  { id: -121, name: 'BepiColombo', expect: 'BepiColombo' },
  { id: -61, name: 'Juno', expect: 'Juno' },
  { id: -28, name: 'JUICE', expect: 'JUICE' },
  { id: -159, name: 'Europa Clipper', expect: 'Europa Clipper' },
  { id: -49, name: 'Lucy', expect: 'Lucy' },
  { id: -255, name: 'Psyche', expect: 'Psyche' },
  { id: -64, name: 'OSIRIS-APEX', expect: 'OSIRIS' },
  { id: -37, name: 'Hayabusa2', expect: 'Hayabusa 2' },
  { id: -170, name: 'James Webb Space Telescope', expect: 'JWST' },
  { id: -74, name: 'Mars Reconnaissance Orbiter', expect: 'Mars Reconnaissance' },
];

export type HorizonsClientOptions = {
  readonly cacheDir: string;
  readonly contact: string | undefined;
  readonly fetch?: FetchLike;
  readonly sleep?: (ms: number) => Promise<void>;
  readonly nowMs?: () => number;
};

export function horizonsClient(options: HorizonsClientOptions): PoliteClient {
  if (options.contact === undefined) {
    throw new Error(
      'JPL requires contact details in the User-Agent: set KAKSHA_CONTACT in .env (docs/data-sources.md)',
    );
  }
  return createPoliteClient({
    source: HORIZONS,
    userAgent: `kaksha-ingest/0.0.0 (${options.contact})`,
    cacheDir: options.cacheDir,
    minSpacingMs: MIN_SPACING_MS,
    maxRetries: 1,
    baseBackoffMs: 60_000,
    maxRetryAfterMs: 10 * 60_000,
    cacheRetentionMs: CACHE_RETENTION_MS,
    ...(options.fetch && { fetch: options.fetch }),
    ...(options.sleep && { sleep: options.sleep }),
    ...(options.nowMs && { nowMs: options.nowMs }),
  });
}

/**
 * "2026-11-15" style UTC dates; Horizons reads START_TIME and STOP_TIME as TDB here. The step is
 * a day for the view; the validation asks for hours around the hardest cases.
 */
export function vectorsRequest(
  id: number,
  startDate: string,
  stopDate: string,
  step: '1 d' | '1 h' = '1 d',
): { url: string; cacheKey: string } {
  const q = (v: string) => `'${encodeURIComponent(v)}'`;
  const params = [
    'format=json',
    `COMMAND=${q(String(id))}`,
    `OBJ_DATA=${q('NO')}`,
    `MAKE_EPHEM=${q('YES')}`,
    `EPHEM_TYPE=${q('VECTORS')}`,
    `CENTER=${q('500@10')}`,
    `START_TIME=${q(startDate)}`,
    `STOP_TIME=${q(stopDate)}`,
    `STEP_SIZE=${q(step)}`,
    `REF_PLANE=${q('FRAME')}`,
    `REF_SYSTEM=${q('ICRF')}`,
    `OUT_UNITS=${q('KM-S')}`,
    `VEC_TABLE=${q('2')}`,
    `VEC_CORR=${q('NONE')}`,
    `CSV_FORMAT=${q('YES')}`,
    `TIME_TYPE=${q('TDB')}`,
  ];
  const suffix = step === '1 d' ? '' : '_hourly';
  return { url: `${API}?${params.join('&')}`, cacheKey: `vectors_${id}_${startDate}_${stopDate}${suffix}` };
}

export function fetchVectors(
  client: PoliteClient,
  id: number,
  startDate: string,
  stopDate: string,
  step: '1 d' | '1 h' = '1 d',
): Promise<SourceResponse> {
  const r = vectorsRequest(id, startDate, stopDate, step);
  return client.get({ url: r.url, cacheKey: r.cacheKey, freshForMs: FRESH_FOR_MS, extension: 'json' });
}

const MONTHS = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'];

/**
 * When a trajectory's published prediction ends before the asked window, Horizons answers
 * `No ephemeris for target "…" after A.D. 2027-APR-11 00:01:09.1855 TDB` (seen 21 Nov 2026 for
 * BepiColombo, Hayabusa2 and MRO). Returns the last whole day to ask for instead: the day
 * before that date, so the stop time is safely inside the ephemeris. Null for any other error.
 */
export function lastEphemerisDay(message: string): string | null {
  const m = /No ephemeris for target .* after A\.D\. (\d{4})-([A-Z]{3})-(\d{2})/.exec(message);
  if (m === null) return null;
  const month = MONTHS.indexOf(m[2] ?? '');
  if (month < 0) return null;
  const end = Date.UTC(Number(m[1]), month, Number(m[3])) - 86_400_000;
  return new Date(end).toISOString().slice(0, 10);
}

export type VectorRow = {
  readonly jdTdb: number;
  readonly posKm: readonly [number, number, number];
  readonly velKmS: readonly [number, number, number];
};

export type ParsedVectors = {
  readonly apiVersion: string;
  readonly targetName: string;
  readonly rows: VectorRow[];
};

/**
 * Parses a VECTORS response. Columns are found by name in the CSV header line (JDTDB, X, Y, Z,
 * VX, VY, VZ), not assumed by position. Throws on an `error` field, a missing table, or a row
 * that is not numbers.
 */
export function parseVectors(body: string): ParsedVectors {
  const json = JSON.parse(body) as { signature?: { version?: unknown }; result?: unknown; error?: unknown };
  if (json.error !== undefined) throw new Error(`Horizons error: ${String(json.error).slice(0, 300)}`);
  if (typeof json.result !== 'string') throw new Error('Horizons response has no result text');
  const text = json.result;
  const target =
    /Target body name:\s*(.+?)\s{2,}/.exec(text)?.[1] ?? /Target body name:\s*(.+)/.exec(text)?.[1];
  const soe = text.indexOf('$$SOE');
  const eoe = text.indexOf('$$EOE');
  if (target === undefined || soe < 0 || eoe < soe) throw new Error('Horizons result has no vector table');
  const before = text.slice(0, soe).trimEnd().split('\n');
  const headerLine = [...before].reverse().find((l) => l.includes('JDTDB'));
  if (headerLine === undefined) throw new Error('Horizons vector table has no CSV header');
  const header = headerLine.split(',').map((c) => c.trim());
  const col = (name: string) => {
    const i = header.indexOf(name);
    if (i < 0) throw new Error(`Horizons vector table has no ${name} column`);
    return i;
  };
  const idx = ['JDTDB', 'X', 'Y', 'Z', 'VX', 'VY', 'VZ'].map(col) as [
    number,
    number,
    number,
    number,
    number,
    number,
    number,
  ];
  const rows = text
    .slice(soe + 5, eoe)
    .split('\n')
    .filter((l) => l.trim() !== '')
    .map((line) => {
      const cells = line.split(',').map((c) => c.trim());
      const n = idx.map((i) => Number(cells[i]));
      if (n.some((v) => !Number.isFinite(v)))
        throw new Error(`Horizons row is not numbers: ${line.slice(0, 120)}`);
      return {
        jdTdb: n[0] ?? 0,
        posKm: [n[1] ?? 0, n[2] ?? 0, n[3] ?? 0],
        velKmS: [n[4] ?? 0, n[5] ?? 0, n[6] ?? 0],
      } as VectorRow;
    });
  return { apiVersion: String(json.signature?.version ?? 'unknown'), targetName: target.trim(), rows };
}
