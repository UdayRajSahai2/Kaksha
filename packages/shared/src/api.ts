/**
 * API request and response schemas (spec API-01 to API-03). The API validates with them,
 * OpenAPI is generated from them, and the web client's types are generated from OpenAPI.
 *
 * Conventions: times are ISO 8601 UTC strings ending in Z; physical quantities carry their
 * unit in the field name; every element-dependent value carries its epoch and source.
 */
import { z } from 'zod';

export const ElementSource = z.enum(['celestrak', 'spacetrack']).meta({
  description: 'Who published the element set. Space-Track data is served only by a local instance.',
});

const UtcTime = z.string().meta({ description: 'ISO 8601 UTC, e.g. 2026-11-12T04:11:25.732896Z' });
const NoradId = z.int().positive().max(999_999_999).meta({ description: 'Satellite catalogue number' });

export const ElementSet = z
  .object({
    noradId: NoradId,
    source: ElementSource,
    epoch: UtcTime.meta({ description: 'Element set epoch, UTC, to the microsecond' }),
    objectName: z.string().nullable(),
    objectId: z.string().nullable().meta({ description: 'International designator, e.g. 1998-067A' }),
    meanMotionRevDay: z.number().meta({ description: 'Kozai mean motion, as published for SGP4' }),
    eccentricity: z.number(),
    inclinationDeg: z.number(),
    raanDeg: z.number(),
    argPerigeeDeg: z.number(),
    meanAnomalyDeg: z.number(),
    bstarPerEarthRadii: z.number(),
    meanMotionDotRevDay2: z.number().meta({ description: 'As published (the TLE field)' }),
    meanMotionDdotRevDay3: z.number().meta({ description: 'As published (the TLE field)' }),
    elementSetNo: z.int().nullable(),
    revAtEpoch: z.int().nullable(),
  })
  .meta({ id: 'ElementSet', description: 'GP mean elements for SGP4 (TEME of epoch)' });
export type ElementSet = z.infer<typeof ElementSet>;

export const ApiError = z
  .object({
    error: z.object({
      code: z.string(),
      message: z.string(),
      details: z.unknown().optional(),
    }),
  })
  .meta({ id: 'ApiError', description: 'Every error response has this shape' });
export type ApiError = z.infer<typeof ApiError>;

export const Health = z
  .object({
    status: z.enum(['ok', 'degraded']),
    database: z.enum(['ok', 'down']),
    lastIngestion: z
      .object({
        source: z.string(),
        request: z.string(),
        status: z.string(),
        finishedAt: UtcTime,
      })
      .nullable(),
    ingestionLagS: z.number().nullable().meta({ description: 'Seconds since the last successful ingestion' }),
  })
  .meta({ id: 'Health' });
export type Health = z.infer<typeof Health>;

const Limit = (max: number, fallback: number) => z.coerce.number().int().min(1).max(max).default(fallback);

export const SatelliteSearchQuery = z.object({
  q: z.string().trim().max(64).optional().meta({ description: 'Catalogue number, or part of the name' }),
  limit: Limit(200, 50),
  cursor: z.coerce
    .number()
    .int()
    .min(0)
    .optional()
    .meta({ description: 'nextCursor from the previous page' }),
});

export const SatelliteSummary = z
  .object({
    noradId: NoradId,
    objectName: z.string().nullable(),
    objectId: z.string().nullable(),
    epoch: UtcTime,
    source: ElementSource,
    tracked: z.boolean().meta({ description: 'True when element-set history is kept for this object' }),
  })
  .meta({ id: 'SatelliteSummary' });

export const SatelliteSearchResult = z
  .object({ items: z.array(SatelliteSummary), nextCursor: z.int().nullable() })
  .meta({ id: 'SatelliteSearchResult' });
export type SatelliteSearchResult = z.infer<typeof SatelliteSearchResult>;

export const NoradIdParams = z.object({ noradId: z.coerce.number().int().positive().max(999_999_999) });

export const SatelliteDetail = z
  .object({
    noradId: NoradId,
    objectName: z.string().nullable(),
    objectId: z.string().nullable(),
    tracked: z.boolean(),
    historyCount: z.int().meta({ description: 'Distinct element-set epochs stored for this object' }),
    firstEpoch: UtcTime,
    latest: ElementSet,
  })
  .meta({ id: 'SatelliteDetail' });
export type SatelliteDetail = z.infer<typeof SatelliteDetail>;

export const ElementHistoryQuery = z.object({
  from: z.iso.datetime().optional().meta({ description: 'Inclusive lower bound on epoch, UTC' }),
  to: z.iso.datetime().optional().meta({ description: 'Inclusive upper bound on epoch, UTC' }),
  limit: Limit(5000, 1000),
});

export const ElementHistory = z
  .object({
    noradId: NoradId,
    items: z.array(ElementSet).meta({ description: 'Ascending by epoch, one per epoch' }),
    nextFrom: UtcTime.nullable().meta({
      description: 'Pass as `from` for the next page; null on the last page',
    }),
  })
  .meta({ id: 'ElementHistory' });
export type ElementHistory = z.infer<typeof ElementHistory>;

export const LatestElements = z
  .object({
    generatedAt: UtcTime,
    count: z.int(),
    items: z.array(ElementSet).meta({ description: 'The newest element set of every object' }),
  })
  .meta({ id: 'LatestElements' });
export type LatestElements = z.infer<typeof LatestElements>;

export const DerivedPoint = z
  .object({
    epoch: UtcTime,
    source: ElementSource,
    semiMajorAxisKm: z.number(),
    perigeeAltKm: z
      .number()
      .meta({ description: 'Mean, above a 6,378.135 km sphere (WGS-72 equatorial radius)' }),
    apogeeAltKm: z
      .number()
      .meta({ description: 'Mean, above a 6,378.135 km sphere (WGS-72 equatorial radius)' }),
    periodMin: z.number(),
    eccentricity: z.number(),
    inclinationDeg: z.number(),
    raanDeg: z.number(),
  })
  .meta({ id: 'DerivedPoint' });

export const DerivedHistory = z
  .object({
    noradId: NoradId,
    modelVersion: z.string().meta({ description: 'Version of the code that derived the values' }),
    items: z.array(DerivedPoint).meta({ description: 'Ascending by epoch, one per epoch' }),
  })
  .meta({ id: 'DerivedHistory', description: 'Mean elements derived from each element set (spec HIST-01)' });
export type DerivedHistory = z.infer<typeof DerivedHistory>;

export const OrbitEvent = z
  .object({
    kind: z.enum(['raise', 'lower', 'plane-change']),
    beforeEpoch: UtcTime.meta({ description: 'Last element set before the manoeuvre' }),
    afterEpoch: UtcTime.meta({ description: 'First element set after it' }),
    step: z.number().meta({ description: 'Step beyond the drift, in stepUnit' }),
    stepUnit: z.enum(['km', 'deg']).meta({ description: 'km for raise and lower, deg for plane-change' }),
    robustZ: z.number().meta({ description: 'Step divided by the robust noise estimate' }),
    confidence: z.enum(['low', 'medium', 'high']),
  })
  .meta({ id: 'OrbitEvent' });

export const OrbitEvents = z
  .object({
    noradId: NoradId,
    detectorVersion: z.string(),
    items: z.array(OrbitEvent).meta({ description: 'Ascending by afterEpoch' }),
  })
  .meta({
    id: 'OrbitEvents',
    description: 'Detected manoeuvres (spec HIST-02); statistical, see Known limits',
  });
export type OrbitEvents = z.infer<typeof OrbitEvents>;

const DecayCommon = {
  elementEpoch: UtcTime.meta({ description: 'Latest element set used; the range counts from here' }),
  sources: z.array(ElementSource).meta({ description: 'Sources of the element sets in the fit' }),
  meanAltKm: z.number().meta({ description: 'Mean height above a 6,378.135 km sphere at elementEpoch' }),
  sinceManoeuvre: UtcTime.nullable().meta({
    description: 'The fit uses only element sets after this detected manoeuvre; null if none',
  }),
};

export const DecayEstimate = z
  .discriminatedUnion('status', [
    z.object({
      status: z.literal('estimated'),
      ...DecayCommon,
      decayRateKmPerDay: z.number().meta({ description: 'Fitted fall of the mean semi-major axis' }),
      fitWindowDays: z.int(),
      fitSamples: z.int(),
      earliest: UtcTime.meta({ description: 'Reentry expected no earlier than this' }),
      latest: UtcTime.meta({ description: 'Reentry expected no later than this' }),
    }),
    z.object({
      status: z.literal('not-before'),
      ...DecayCommon,
      earliest: UtcTime.meta({ description: 'Decay too slow to measure; reentry not expected before this' }),
    }),
    z.object({
      status: z.literal('out-of-scope'),
      reason: z.enum(['too-few-samples', 'eccentric', 'above-model', 'below-model']),
    }),
  ])
  .meta({ id: 'DecayEstimate' });

export const DecayResponse = z
  .object({
    noradId: NoradId,
    modelVersion: z.string(),
    computedAt: UtcTime.nullable(),
    estimate: DecayEstimate.nullable().meta({ description: 'null when the object has no history here' }),
  })
  .meta({
    id: 'DecayResponse',
    description:
      'Reentry range (spec HIST-04): drag fitted to recent history, 1976 standard atmosphere profile, ' +
      'range calibrated on known reentries. Assumes no further manoeuvres. See Known limits.',
  });
export type DecayResponse = z.infer<typeof DecayResponse>;

export const SpaceWeatherQuery = z.object({
  days: z.coerce.number().int().min(1).max(60).default(7),
});

export const SpaceWeather = z
  .object({
    source: z.literal('NOAA SWPC'),
    kp: z
      .array(
        z.object({ time: UtcTime.meta({ description: 'Start of the 3-hour interval' }), kp: z.number() }),
      )
      .meta({ description: 'Planetary Kp, ascending' }),
    f107: z.array(z.object({ time: UtcTime, fluxSfu: z.number() })).meta({
      description: 'Observed 10.7 cm flux, daily noon (20:00 UTC) reading, solar flux units, ascending',
    }),
  })
  .meta({ id: 'SpaceWeather', description: 'Observed space weather indices (spec ING-07)' });
export type SpaceWeather = z.infer<typeof SpaceWeather>;

export const CdmSummary = z
  .object({
    cdmId: z.string(),
    created: UtcTime.nullable(),
    tca: UtcTime,
    minRangeKm: z.number().nullable().meta({ description: 'MIN_RNG from the CDM, converted from metres' }),
    pc: z.number().nullable().meta({
      description: 'Probability of collision computed by the 18th Space Defense Squadron from its covariance',
    }),
  })
  .meta({
    id: 'CdmSummary',
    description: 'A public CDM for the same pair and TCA (local instances only, spec CONJ-06)',
  });

export const ConjunctionItem = z
  .object({
    secondaryId: NoradId,
    secondaryName: z.string().nullable(),
    tca: UtcTime,
    missKm: z.number(),
    relSpeedKmS: z.number(),
    rtnKm: z.object({ rKm: z.number(), tKm: z.number(), nKm: z.number() }).meta({
      description: "Secondary relative to primary in the primary's radial, transverse, normal frame",
    }),
    primaryEpoch: UtcTime,
    primarySource: ElementSource,
    secondaryEpoch: UtcTime,
    secondarySource: ElementSource,
    cdm: CdmSummary.nullable().meta({ description: 'Matching public CDM; always null on a public instance' }),
  })
  .meta({ id: 'ConjunctionItem' });

export const Conjunctions = z
  .object({
    primaryId: NoradId,
    modelVersion: z.string(),
    screenedFrom: UtcTime.nullable(),
    screenedTo: UtcTime.nullable(),
    thresholdKm: z.number().nullable(),
    computedAt: UtcTime.nullable(),
    items: z.array(ConjunctionItem).meta({ description: 'Ascending by TCA' }),
  })
  .meta({
    id: 'Conjunctions',
    description:
      'Close approaches from element sets alone (spec CONJ-01 to CONJ-06). Miss distance only: no probability ' +
      'of collision without a real covariance. Screening grade, not for operational use.',
  });
export type Conjunctions = z.infer<typeof Conjunctions>;

/** Primaries the worker screens every 8 hours (spec CONJ-05); others need `pnpm screen --sat`. */
export const SCREENED_PRIMARIES: readonly { readonly noradId: number; readonly name: string }[] = [
  { noradId: 25544, name: 'ISS' },
  { noradId: 48274, name: 'Tiangong (Tianhe)' },
  { noradId: 20580, name: 'Hubble Space Telescope' },
];

export const SpacecraftParams = z.object({ spacecraft: z.string().regex(/^[A-Z0-9-]{1,32}$/) });

export const TelemetryIngestResult = z
  .object({
    packets: z.int().meta({ description: 'CCSDS packets decoded' }),
    missed: z.int().meta({ description: 'Packets missing by sequence count before these' }),
    transitions: z.int().meta({ description: 'Alarm state changes these packets caused' }),
  })
  .meta({ id: 'TelemetryIngestResult' });

export const TelemetrySeriesQuery = z.object({
  channel: z.string().regex(/^[A-Z][A-Z0-9_]{0,63}$/),
  minutes: z.coerce.number().int().min(1).max(1440).default(30),
});

export const TelemetrySeries = z
  .object({
    spacecraft: z.string(),
    synthetic: z
      .literal(true)
      .meta({ description: 'The data come from Kaksha\u2019s simulator, not a real spacecraft' }),
    channel: z.string(),
    unit: z.string(),
    resolution: z
      .enum(['1 s', '1 min'])
      .meta({ description: 'Raw samples up to 60 minutes; 1-minute aggregates beyond' }),
    points: z.array(
      z.object({
        time: UtcTime,
        value: z.number().meta({ description: 'The sample, or the mean for 1-minute resolution' }),
        min: z.number().nullable(),
        max: z.number().nullable(),
      }),
    ),
  })
  .meta({ id: 'TelemetrySeries' });
export type TelemetrySeries = z.infer<typeof TelemetrySeries>;

export const Alarm = z
  .object({
    id: z.string(),
    spacecraft: z.string(),
    channel: z.string(),
    rule: z.string().meta({ description: 'limit, rate, z-score, sequence-gap, or a combined rule id' }),
    severity: z.enum(['yellow', 'red']).meta({ description: 'The worst severity while the alarm was open' }),
    raisedAt: UtcTime,
    clearedAt: UtcTime.nullable(),
    ackedAt: UtcTime.nullable(),
    value: z.number().nullable(),
    message: z.string(),
  })
  .meta({ id: 'Alarm' });
export type Alarm = z.infer<typeof Alarm>;

export const AlarmsQuery = z.object({
  state: z.enum(['open', 'unacknowledged', 'all']).default('all'),
  limit: z.coerce.number().int().min(1).max(500).default(100),
});

export const Alarms = z
  .object({
    spacecraft: z.string(),
    synthetic: z.literal(true),
    items: z.array(Alarm).meta({ description: 'Newest first' }),
  })
  .meta({ id: 'Alarms', description: 'Alarm history (spec TLM-06)' });
export type Alarms = z.infer<typeof Alarms>;

export const AlarmIdParams = z.object({ id: z.string().regex(/^\d{1,18}$/) });

export const CzmlQuery = z.object({
  hours: z.coerce.number().int().min(1).max(72).default(24),
});

export const Czml = z.array(z.record(z.string(), z.unknown())).min(1).meta({
  id: 'Czml',
  description:
    'A CZML document for Cesium: a document packet, then the satellite with Earth-fixed positions in metres every 60 s',
});

export const SpacecraftQuery = z.object({
  from: z.iso.datetime({ offset: true }).optional(),
  to: z.iso.datetime({ offset: true }).optional(),
});

const Triple = z.tuple([z.number(), z.number(), z.number()]);

export const SpacecraftList = z
  .object({
    source: z.literal('JPL Horizons'),
    citation: z.string(),
    frame: z.literal('ICRF, heliocentric, geometric'),
    items: z.array(
      z.object({
        id: z.int().meta({ description: 'Horizons ID (negative for spacecraft)' }),
        name: z.string(),
        targetName: z.string().meta({ description: 'As Horizons printed it' }),
        fetchedAt: UtcTime.meta({ description: 'Samples after this time are predictions (spec BEY-06)' }),
        samples: z
          .array(z.object({ t: UtcTime, posKm: Triple, velKmS: Triple }))
          .meta({ description: 'Daily, ascending; interpolate with cubic Hermite' }),
      }),
    ),
  })
  .meta({
    id: 'SpacecraftList',
    description: 'Deep-space spacecraft states from JPL Horizons (spec BEY-02)',
  });
export type SpacecraftList = z.infer<typeof SpacecraftList>;
