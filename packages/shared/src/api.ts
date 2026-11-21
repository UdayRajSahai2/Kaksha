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

const SatcatProvenance = {
  source: z.literal('CelesTrak SATCAT'),
  fetchedAt: UtcTime.nullable().meta({
    description: 'When Kaksha downloaded the SATCAT these values come from; null before the first download',
  }),
};

const StatusCode = z.enum(['+', '-', 'P', 'B', 'S', 'X', 'D', '?']).nullable().meta({
  description: 'CelesTrak operational status code (celestrak.org/satcat/status.php); null when none is given',
});

export const CatalogueSummary = z
  .object({
    ...SatcatProvenance,
    total: z.number().int().meta({ description: 'Every object in the SATCAT, decayed ones included' }),
    onOrbit: z.number().int().meta({ description: 'Objects with no decay date' }),
    active: z.number().int().meta({
      description:
        'Objects with status +, P, B, S or X (CelesTrak: active does not require power or communications)',
    }),
    byStatus: z
      .array(z.object({ code: StatusCode, count: z.number().int() }))
      .meta({ description: 'Every object by operational status, decayed ones included, most first' }),
    byType: z
      .array(z.object({ type: z.enum(['PAY', 'R/B', 'DEB', 'UNK']), count: z.number().int() }))
      .meta({ description: 'Objects with no decay date, by object type, most first' }),
    activeByOwner: z.array(z.object({ owner: z.string(), count: z.number().int() })).meta({
      description: 'Active objects by SATCAT owner code (celestrak.org/satcat/sources.php), most first',
    }),
  })
  .meta({ id: 'CatalogueSummary', description: 'Catalogue counts from CelesTrak SATCAT (spec MAP-01)' });
export type CatalogueSummary = z.infer<typeof CatalogueSummary>;

export const CatalogueObjects = z
  .object({
    ...SatcatProvenance,
    count: z.number().int(),
    noradIds: z.array(z.number().int()),
    status: z.array(z.string()).meta({ description: 'Status code per object, "" when none is given' }),
    types: z.array(z.enum(['PAY', 'R/B', 'DEB', 'UNK'])),
    owners: z.array(z.string()).meta({ description: 'SATCAT owner code per object' }),
  })
  .meta({
    id: 'CatalogueObjects',
    description:
      'Status, type and owner of every object with no decay date, as parallel columns, joined with element sets in the browser (spec MAP-01, MAP-02)',
  });
export type CatalogueObjects = z.infer<typeof CatalogueObjects>;

const Ll2Source = z.literal('The Space Devs Launch Library 2');
const LaunchStatus = z
  .object({ id: z.int(), abbrev: z.string(), name: z.string() })
  .meta({ description: 'LL2 launch status (config/launch_statuses), e.g. Go, TBD, Success' });

export const LaunchStatusChange = z
  .object({
    id: z.string().meta({ description: 'Change id; the SSE event id, ascending' }),
    launchId: z.string(),
    launchName: z.string(),
    from: LaunchStatus.omit({ name: true }),
    to: LaunchStatus,
    detectedAt: UtcTime.meta({ description: "When Kaksha's download saw the change, not when it happened" }),
    ll2LastUpdated: UtcTime.meta({ description: "LL2's last_updated for the record with the new status" }),
  })
  .meta({
    id: 'LaunchStatusChange',
    description:
      'A launch status change seen between two LL2 downloads; also the data of each SSE "status" event',
  });
export type LaunchStatusChange = z.infer<typeof LaunchStatusChange>;

export const Launch = z.object({
  id: z.string().meta({ description: 'LL2 launch id (UUID)' }),
  name: z.string(),
  status: LaunchStatus,
  net: UtcTime.meta({
    description: 'No earlier than: the planned T-0, only as precise as netPrecision says',
  }),
  netPrecision: z.object({ id: z.int(), abbrev: z.string(), name: z.string() }).nullable().meta({
    description: 'LL2 NET precision (config/net_precisions), e.g. MIN, DAY, Q1; null when LL2 gives none',
  }),
  windowStart: UtcTime.nullable(),
  windowEnd: UtcTime.nullable(),
  provider: z.string().nullable(),
  rocket: z.string().nullable(),
  vehicleId: z.int().nullable().meta({ description: 'LL2 launcher configuration id; see /v1/vehicles/{id}' }),
  mission: z.string().nullable(),
  orbit: z.string().nullable().meta({ description: 'LL2 target orbit abbreviation, e.g. LEO, SSO, GTO' }),
  padName: z.string().nullable(),
  padLatDeg: z.number().nullable().meta({ description: 'Geodetic latitude as LL2 gives it' }),
  padLonDeg: z.number().nullable().meta({ description: 'Longitude, east positive, as LL2 gives it' }),
  siteId: z.int().nullable().meta({ description: 'LL2 location id; see /v1/launch-sites' }),
  ll2LastUpdated: UtcTime,
});
export type Launch = z.infer<typeof Launch>;

export const Launches = z
  .object({
    source: Ll2Source,
    fetchedAt: UtcTime.nullable().meta({
      description: 'When Kaksha last downloaded the upcoming list; null before the first download',
    }),
    items: z.array(Launch).meta({ description: 'The nearest orbital launches by NET, as LL2 listed them' }),
    recentChanges: z
      .array(LaunchStatusChange)
      .meta({ description: 'Status changes seen in the last 24 hours, newest first' }),
    lastChangeId: z.string().nullable().meta({
      description: 'Open /v1/launches/stream?after=<this> to receive only later changes',
    }),
  })
  .meta({ id: 'Launches', description: 'Upcoming launches from Launch Library 2 (spec MAP-03)' });
export type Launches = z.infer<typeof Launches>;

export const LaunchStreamQuery = z.object({
  after: z
    .string()
    .regex(/^\d{1,18}$/)
    .optional()
    .meta({ description: 'Replay changes after this id; a Last-Event-ID header takes precedence' }),
});

export const LaunchSites = z
  .object({
    source: z.literal("The Space Devs Launch Library 2, with Kaksha's SATCAT crosswalk"),
    fetchedAt: UtcTime.nullable().meta({
      description: 'When Kaksha last downloaded LL2 locations; null when only the seed is loaded',
    }),
    items: z.array(
      z.object({
        id: z.int().meta({ description: 'LL2 location id' }),
        name: z.string(),
        countryCode: z.string().nullable().meta({ description: 'ISO 3166-1 alpha-3, as LL2 gives it' }),
        latDeg: z.number(),
        lonDeg: z.number(),
        active: z.boolean(),
        satcatCode: z
          .string()
          .nullable()
          .meta({ description: 'CelesTrak SATCAT launch-site code, from the crosswalk' }),
        from: z.enum(['seed', 'll2']).meta({ description: 'seed: not yet confirmed by an LL2 download' }),
      }),
    ),
  })
  .meta({ id: 'LaunchSites', description: 'Launch sites: seed file and LL2 locations (spec MAP-03)' });
export type LaunchSites = z.infer<typeof LaunchSites>;

// Launch-to-object matching (spec MAP-04) and detail panels (MAP-05).

const ObjectType = z.enum(['PAY', 'R/B', 'DEB', 'UNK']);
const CalendarDay = z.string().meta({ description: 'UTC calendar date, YYYY-MM-DD' });
const MatchConfidence = z.enum(['high', 'medium', 'low']).meta({
  description: 'A stated rule, not a probability; measured precision in docs/validation/launch-matching.md',
});

export const LaunchMatch = z
  .object({
    outcome: z.enum(['matched', 'ambiguous', 'not_found']).meta({
      description:
        'ambiguous: more than one SATCAT launch group fits; not_found: none does yet (not catalogued, or nothing reached orbit)',
    }),
    designator: z.string().nullable().meta({
      description: 'Matched SATCAT launch group, YYYY-NNN: every object whose designator starts with it',
    }),
    confidence: MatchConfidence.nullable(),
    method: z.enum(['site-date', 'site-date-order', 'site-adjacent-day', 'date-only']).nullable(),
    candidates: z.int().meta({ description: 'SATCAT launch groups the rule looked at' }),
    matcherVersion: z.string(),
    matchedAt: UtcTime,
  })
  .meta({ id: 'LaunchMatch', description: 'Which SATCAT objects came from a launch (spec MAP-04)' });
export type LaunchMatch = z.infer<typeof LaunchMatch>;

export const RecentLaunch = Launch.extend({
  ll2Designator: z.string().nullable().meta({
    description: "LL2's own COSPAR launch designator, shown beside Kaksha's match; never an input to it",
  }),
  match: LaunchMatch.nullable().meta({ description: 'Null until the matcher has run on this launch' }),
  objects: z.int().meta({ description: 'SATCAT objects in the matched launch group' }),
});
export type RecentLaunch = z.infer<typeof RecentLaunch>;

export const RecentLaunches = z
  .object({
    source: Ll2Source,
    fetchedAt: UtcTime.nullable().meta({ description: 'When Kaksha last downloaded the flown list' }),
    satcatFetchedAt: UtcTime.nullable().meta({
      description: 'The SATCAT download matches were made against',
    }),
    items: z.array(RecentLaunch).meta({ description: 'Flown orbital launches Kaksha holds, newest first' }),
  })
  .meta({ id: 'RecentLaunches', description: 'Flown launches with their SATCAT matches (spec MAP-04)' });
export type RecentLaunches = z.infer<typeof RecentLaunches>;

export const LaunchIdParams = z.object({ id: z.uuid() });
export const Ll2IdParams = z.object({ id: z.coerce.number().int().positive().max(1_000_000) });
export const OwnerParams = z.object({
  code: z
    .string()
    .regex(/^[A-Z0-9]{1,6}$/)
    .meta({ description: 'SATCAT owner code (celestrak.org/satcat/sources.php), e.g. US, PRC, ESA' }),
});

export const LaunchRef = z.object({
  id: z.string(),
  name: z.string(),
  net: UtcTime,
  netPrecision: Launch.shape.netPrecision,
  status: LaunchStatus,
  designator: z.string().nullable().meta({ description: "Kaksha's matched launch group, if any" }),
});
export type LaunchRef = z.infer<typeof LaunchRef>;

export const SatcatObjectRef = z.object({
  noradId: NoradId,
  name: z.string(),
  objectId: z.string().nullable(),
  type: ObjectType,
  status: StatusCode,
  decayDate: CalendarDay.nullable(),
});
export type SatcatObjectRef = z.infer<typeof SatcatObjectRef>;

export const SatcatObjectDetail = z
  .object({
    ...SatcatProvenance,
    noradId: NoradId,
    name: z.string(),
    objectId: z.string().nullable().meta({ description: 'International designator, YYYY-NNNP' }),
    type: ObjectType,
    status: StatusCode,
    owner: z.string().meta({ description: 'SATCAT owner code' }),
    launchDate: CalendarDay.nullable(),
    launchSite: z.string().nullable().meta({ description: 'SATCAT launch-site code' }),
    launchSiteId: z
      .int()
      .nullable()
      .meta({ description: 'An LL2 location with that code, from the crosswalk' }),
    decayDate: CalendarDay.nullable(),
    periodMin: z.number().nullable(),
    inclinationDeg: z.number().nullable(),
    apogeeKm: z.number().nullable().meta({ description: 'Altitude, as SATCAT gives it' }),
    perigeeKm: z.number().nullable(),
    rcsM2: z.number().nullable().meta({ description: 'Radar cross-section; null when not public' }),
    orbitCenter: z.string().nullable(),
    launch: LaunchRef.extend({ confidence: MatchConfidence })
      .nullable()
      .meta({ description: "The LL2 launch matched to this object's launch group, if any" }),
  })
  .meta({ id: 'SatcatObjectDetail', description: 'One catalogued object (spec MAP-05)' });
export type SatcatObjectDetail = z.infer<typeof SatcatObjectDetail>;

export const LaunchDetail = z
  .object({
    source: Ll2Source,
    fetchedAt: UtcTime.nullable().meta({ description: 'When Kaksha last downloaded this launch record' }),
    satcatFetchedAt: UtcTime.nullable(),
    launch: Launch.extend({
      ll2Designator: RecentLaunch.shape.ll2Designator,
      siteName: z.string().nullable(),
    }),
    match: LaunchMatch.nullable(),
    objects: z
      .array(SatcatObjectRef)
      .meta({ description: 'SATCAT objects in the matched group, by designator' }),
  })
  .meta({ id: 'LaunchDetail', description: 'One launch, with the objects matched to it (spec MAP-05)' });
export type LaunchDetail = z.infer<typeof LaunchDetail>;

export const SiteDetail = z
  .object({
    source: z.literal('The Space Devs Launch Library 2, and CelesTrak SATCAT for catalogue counts'),
    fetchedAt: UtcTime.meta({ description: 'When the site record was last updated (LL2 download or seed)' }),
    satcatFetchedAt: UtcTime.nullable(),
    site: LaunchSites.shape.items.element.extend({ timezone: z.string().nullable() }),
    upcoming: z.array(LaunchRef).meta({ description: 'From the current upcoming list, soonest first' }),
    recent: z.array(LaunchRef).meta({ description: 'Flown launches Kaksha holds, newest first' }),
    catalogue: z
      .object({
        launches: z.int().meta({ description: 'SATCAT launch groups with this site code' }),
        objects: z.int(),
        onOrbit: z.int(),
        firstLaunch: CalendarDay.nullable(),
        latestLaunch: CalendarDay.nullable(),
      })
      .nullable()
      .meta({
        description:
          'Every SATCAT object with this site code, shared by every LL2 location with the same code; null without a code',
      }),
  })
  .meta({ id: 'SiteDetail', description: 'One launch site (spec MAP-05)' });
export type SiteDetail = z.infer<typeof SiteDetail>;

export const VehicleDetail = z
  .object({
    source: Ll2Source,
    fetchedAt: UtcTime.nullable().meta({ description: 'Latest download of either launch list' }),
    id: z.int(),
    name: z.string(),
    providers: z.array(z.string()),
    heldSince: UtcTime.nullable().meta({
      description: 'NET of the earliest flown launch Kaksha holds for this vehicle',
    }),
    flown: z.object({ total: z.int(), success: z.int(), failure: z.int(), partialFailure: z.int() }).meta({
      description: 'Among the flown launches Kaksha holds (about the last 100 of all vehicles), not all time',
    }),
    upcoming: z.array(LaunchRef),
    recent: z.array(LaunchRef),
  })
  .meta({ id: 'VehicleDetail', description: 'One launch vehicle configuration (spec MAP-05)' });
export type VehicleDetail = z.infer<typeof VehicleDetail>;

export const OwnerDetail = z
  .object({
    ...SatcatProvenance,
    code: z.string(),
    total: z.int().meta({ description: 'Every object with this owner, decayed ones included' }),
    onOrbit: z.int(),
    active: z.int(),
    byType: z
      .array(z.object({ type: ObjectType, count: z.int() }))
      .meta({ description: 'In orbit, most first' }),
    firstLaunch: CalendarDay.nullable(),
    latestLaunch: CalendarDay.nullable(),
    sites: z
      .array(z.object({ code: z.string(), launchSiteId: z.int().nullable(), objects: z.int() }))
      .meta({ description: "Where this owner's objects were launched from, most first" }),
  })
  .meta({ id: 'OwnerDetail', description: 'One SATCAT owner: a country or an organisation (spec MAP-05)' });
export type OwnerDetail = z.infer<typeof OwnerDetail>;
