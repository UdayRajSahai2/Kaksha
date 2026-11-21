/**
 * Horizons parsing and ingestion against a real Postgres schema (docs/QC.md), with scripted
 * answers. The response layout follows the Horizons API documentation (JSON with a `result`
 * text, the table between $$SOE and $$EOE, a CSV header naming the columns); the column header
 * text was not yet confirmed on a live response when this was written, which is why the parser
 * finds columns by name. Values are made up.
 */
import { sql } from 'kysely';
import { pino } from 'pino';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { Db } from '../db/connection.ts';
import { freshTestSchema } from '../db/test-database.ts';
import { horizonsClient, lastEphemerisDay, parseVectors, vectorsRequest } from '../sources/horizons.ts';
import { type PoliteClient, type SourceResponse, SourceStopError } from '../sources/http.ts';
import { CHUNK_DAYS, ingestHorizons } from './ingest-horizons.ts';

const log = pino({ level: 'silent' });
const NOW = Date.parse('2026-11-15T12:00:00Z');
const JD_2026_11_15 = 2_461_359.5;
let db: Db;

/** A Horizons-style JSON answer with `days` daily rows from JD_2026_11_15 - offsetDays. */
function answer(target: string, days: number, offsetDays = 0, extraColumnsFirst = false): SourceResponse {
  const header = extraColumnsFirst
    ? 'JDTDB, Calendar Date (TDB), VX, VY, VZ, X, Y, Z,'
    : 'JDTDB, Calendar Date (TDB), X, Y, Z, VX, VY, VZ,';
  const rows = Array.from({ length: days }, (_, i) => {
    const jd = JD_2026_11_15 - offsetDays + i;
    const pos = [1.0e9 + i * 1.0e6, -2.0e9, 3.0e8];
    const vel = [11.5, 0.25, -0.75];
    const cells = extraColumnsFirst ? [...vel, ...pos] : [...pos, ...vel];
    return `${jd.toFixed(9)}, A.D. 2026-Nov-15 00:00:00.0000, ${cells.map((v) => v.toExponential(15)).join(', ')},`;
  });
  const result = [
    '*******************************************************************************',
    `Target body name: ${target}            {source: TEST}`,
    'Center body name: Sun (10)                        {source: TEST}',
    '*******************************************************************************',
    header,
    '**************************************************************************************************************************',
    '$$SOE',
    ...rows,
    '$$EOE',
  ].join('\n');
  return {
    body: JSON.stringify({ signature: { source: 'NASA/JPL Horizons API', version: '1.3' }, result }),
    fetchedAtMs: NOW,
    fromCache: false,
    httpStatus: 200,
  };
}

function scripted(answers: (SourceResponse | Error)[]): PoliteClient {
  return {
    get: async () => {
      const next = answers.shift();
      if (next === undefined) throw new Error('no scripted answer');
      if (next instanceof Error) throw next;
      return next;
    },
  };
}

beforeAll(async () => {
  db = await freshTestSchema('horizons_test');
});
afterAll(async () => {
  await db.destroy();
});
beforeEach(async () => {
  await sql`TRUNCATE ingestion_runs, spacecraft_ephemerides RESTART IDENTITY CASCADE`.execute(db);
});

describe('parseVectors', () => {
  it('finds columns by their header names, in any order', () => {
    const a = parseVectors(answer('Voyager 1 (spacecraft) (-31)', 2).body);
    const b = parseVectors(answer('Voyager 1 (spacecraft) (-31)', 2, 0, true).body);
    expect(a.rows).toEqual(b.rows);
    expect(a).toMatchObject({ apiVersion: '1.3', targetName: 'Voyager 1 (spacecraft) (-31)' });
    expect(a.rows[1]).toEqual({
      jdTdb: JD_2026_11_15 + 1,
      posKm: [1.001e9, -2e9, 3e8],
      velKmS: [11.5, 0.25, -0.75],
    });
  });

  it('reports Horizons errors and missing tables', () => {
    expect(() => parseVectors(JSON.stringify({ error: 'No ephemeris for target' }))).toThrow(/No ephemeris/);
    expect(() => parseVectors(JSON.stringify({ result: 'nothing here' }))).toThrow(/no vector table/);
  });
});

describe('lastEphemerisDay', () => {
  it('reads the end of a published prediction and steps back a day', () => {
    expect(
      lastEphemerisDay(
        'Horizons error: No ephemeris for target "Hayabusa 2 (spacecraft)" after A.D. 2027-JAN-29 00:00:00.0000 TDB',
      ),
    ).toBe('2027-01-28');
    expect(lastEphemerisDay('No ephemeris for target "MRO" after A.D. 2027-MAR-01 14:20:00.0000 TDB')).toBe(
      '2027-02-28',
    );
    expect(lastEphemerisDay('Horizons error: Cannot interpret date')).toBeNull();
  });
});

describe('the request', () => {
  it('asks for heliocentric ICRF state vectors in km and km/s, geometric, TDB', () => {
    const { url } = vectorsRequest(-31, '2025-11-15', '2027-11-15');
    for (const part of [
      "EPHEM_TYPE='VECTORS'",
      "CENTER='500%4010'",
      "REF_PLANE='FRAME'",
      "REF_SYSTEM='ICRF'",
      "OUT_UNITS='KM-S'",
      "VEC_TABLE='2'",
      "VEC_CORR='NONE'",
      "TIME_TYPE='TDB'",
    ]) {
      expect(url).toContain(part);
    }
    expect(url.startsWith('https://ssd.jpl.nasa.gov/api/horizons.api?format=json&')).toBe(true);
  });

  it('refuses to make a client without contact details (JPL fair-use policy)', () => {
    expect(() => horizonsClient({ cacheDir: '.', contact: undefined })).toThrow(/KAKSHA_CONTACT/);
  });
});

describe('ingestHorizons', () => {
  const one = [{ id: -31, name: 'Voyager 1', expect: 'Voyager 1' }];

  it('stores daily states in 30-day chunks, times converted from TDB to UTC', async () => {
    const summary = await ingestHorizons(
      { db, client: scripted([answer('Voyager 1 (spacecraft) (-31)', 90, 30)]), log },
      NOW,
      one,
    );
    expect(summary).toEqual({ stored: 1, failed: 0, stopped: false });
    const chunks = await db.selectFrom('spacecraft_ephemerides').selectAll().orderBy('chunk_start').execute();
    // Chunk boundaries fall every 30 days from today; no chunk spans more than that.
    for (const c of chunks) {
      expect((c.epochs_ms.at(-1) ?? 0) - (c.epochs_ms[0] ?? 0)).toBeLessThan(CHUNK_DAYS * 86_400_000);
    }
    const total = chunks.reduce((n, c) => n + c.epochs_ms.length, 0);
    expect(total).toBe(90);
    // The first row is JD 2461329.5 TDB = 2026-10-16T00:00:00 TDB = 23:58:50.816 UTC the day before.
    expect(new Date(chunks[0]?.epochs_ms[0] ?? 0).toISOString()).toBe('2026-10-15T23:58:50.816Z');
    expect(chunks[0]?.pos_km.length).toBe(3 * (chunks[0]?.epochs_ms.length ?? 0));
  });

  it('rejects an ID that answers with a different target, and replaces earlier data on success', async () => {
    const wrong = await ingestHorizons(
      { db, client: scripted([answer('Pioneer 10 (spacecraft)', 5)]), log },
      NOW,
      one,
    );
    expect(wrong).toEqual({ stored: 0, failed: 1, stopped: false });
    await ingestHorizons({ db, client: scripted([answer('Voyager 1', 40)]), log }, NOW, one);
    await ingestHorizons({ db, client: scripted([answer('Voyager 1', 10)]), log }, NOW, one);
    const total = (await db.selectFrom('spacecraft_ephemerides').select('epochs_ms').execute()).reduce(
      (n, c) => n + c.epochs_ms.length,
      0,
    );
    expect(total).toBe(10);
  });

  it('asks once more up to the end of a prediction that stops inside the window', async () => {
    const asked: string[] = [];
    const answers = [
      {
        ...answer('x', 0),
        body: JSON.stringify({
          error:
            'No ephemeris for target "MPO-BepiColombo (Spacecraft)" after A.D. 2027-APR-11 00:01:09.1855 TDB',
        }),
      },
      answer('MPO-BepiColombo (Spacecraft) (-121)', 20),
    ];
    const client: PoliteClient = {
      get: async ({ cacheKey }) => {
        asked.push(cacheKey);
        const next = answers.shift();
        if (next === undefined) throw new Error('no scripted answer');
        return next;
      },
    };
    const bepi = [{ id: -121, name: 'BepiColombo', expect: 'BepiColombo' }];
    expect(await ingestHorizons({ db, client, log }, NOW, bepi)).toEqual({
      stored: 1,
      failed: 0,
      stopped: false,
    });
    expect(asked).toEqual(['vectors_-121_2025-11-15_2027-11-15', 'vectors_-121_2025-11-15_2027-04-10']);
    const run = await db.selectFrom('ingestion_runs').select(['request', 'status']).executeTakeFirstOrThrow();
    expect(run).toEqual({ request: 'vectors -121 2025-11-15..2027-04-10', status: 'ok' });
  });

  it('stops at a 503 and does not ask for the next spacecraft', async () => {
    const two = [...one, { id: -32, name: 'Voyager 2', expect: 'Voyager 2' }];
    const client = scripted([new SourceStopError('jpl-horizons', 503, 'busy'), answer('Voyager 2', 5)]);
    expect(await ingestHorizons({ db, client, log }, NOW, two)).toEqual({
      stored: 0,
      failed: 1,
      stopped: true,
    });
  });
});
