/**
 * Launch Library 2 vocabulary and the launch-site seed (spec MAP-03).
 *
 * Sources, read 21 November 2026:
 * - ll.thespacedevs.com/2.3.0/config/net_precisions/: the 17 NET precisions below, with
 *   LL2's own descriptions (verbatim).
 * - ll.thespacedevs.com/2.3.0/locations/: the site names, country codes and coordinates in
 *   the seed (read on lldev.thespacedevs.com, LL2's development copy, which has no rate limit).
 * - celestrak.org/satcat/launchsites.php (updated 2026-10-01): the SATCAT codes, see
 *   LAUNCH_SITE_NAMES in satcat.ts.
 * The pairing of LL2 locations with SATCAT codes is Kaksha's, made by hand from the names and
 * places; neither source publishes it.
 */

export const LL2_SOURCE = 'The Space Devs Launch Library 2';

/** How LL2 runs are recorded in ingestion_runs (source and request), shared by worker and API. */
export const LL2_RUNS = {
  source: 'll2',
  launches: 'launches-upcoming',
  previous: 'launches-previous',
  sites: 'locations',
} as const;

/**
 * LL2 launch statuses that mean the launch has flown (ll.thespacedevs.com/2.3.0/config/
 * launch_statuses/): 3 Success, 4 Failure, 6 In Flight, 7 Partial Failure.
 */
export const FLOWN_STATUS_IDS = [3, 4, 6, 7] as const;
export const LAUNCH_STATUS = { success: 3, failure: 4, inFlight: 6, partialFailure: 7 } as const;

/**
 * How precise a launch's NET is. `unit` is what the countdown may resolve: a T-minus to the
 * second only for 'second', and only a calendar period for anything coarser than an hour.
 */
export type NetUnit = 'second' | 'minute' | 'hour' | 'day' | 'week' | 'month' | 'period';

export const NET_PRECISIONS: Readonly<
  Record<string, { readonly unit: NetUnit; readonly description: string }>
> = {
  SEC: { unit: 'second', description: 'The T-0 is accurate to the second.' },
  MIN: { unit: 'minute', description: 'The T-0 is accurate to the minute.' },
  HR: { unit: 'hour', description: 'The T-0 is accurate to the hour.' },
  AM: { unit: 'day', description: 'The T-0 is expected in the morning (local time).' },
  PM: { unit: 'day', description: 'The T-0 is expected in the afternoon (local time).' },
  DAY: { unit: 'day', description: 'The T-0 is expected on the given day.' },
  WK: {
    unit: 'week',
    description: 'The T-0 is expected in the given week (starting on Monday according to ISO 8601).',
  },
  M: { unit: 'month', description: 'The T-0 is expected in the given month.' },
  Q1: { unit: 'period', description: 'The T-0 is expected in the first quarter of the given year.' },
  Q2: { unit: 'period', description: 'The T-0 is expected in the second quarter of the given year.' },
  Q3: { unit: 'period', description: 'The T-0 is expected in the third quarter of the given year.' },
  Q4: { unit: 'period', description: 'The T-0 is expected in the fourth quarter of the given year.' },
  H1: { unit: 'period', description: 'The T-0 is expected in the first half of the given year.' },
  H2: { unit: 'period', description: 'The T-0 is expected in the second half of the given year.' },
  Y: { unit: 'period', description: 'The T-0 is expected in the given year.' },
  FY: { unit: 'period', description: 'The T-0 is expected in the given fiscal year of the launch country.' },
  DEC: { unit: 'period', description: 'The T-0 is expected in the given decade.' },
};

export type LaunchSiteSeed = {
  readonly ll2LocationId: number;
  readonly satcatCode: string;
  readonly name: string;
  readonly countryCode: string | null;
  readonly latDeg: number;
  readonly lonDeg: number;
  /** LL2 active flag as read; inactive sites stay because old objects name them. */
  readonly active: boolean;
};

/**
 * Every LL2 location on Earth with coordinates that has a CelesTrak SATCAT site code: the sites
 * shown before the first LL2 download, and the crosswalk that ties LL2 launches to SATCAT
 * objects (MAP-04). Two LL2 locations share AFETR: CelesTrak files Cape Canaveral and Kennedy
 * launches under the Eastern Range. LL2 sites with no SATCAT code (no catalogued object names
 * them yet, or air launches with no fixed place) are not seeded.
 */
export const LAUNCH_SITE_SEED: readonly LaunchSiteSeed[] = [
  {
    ll2LocationId: 12,
    satcatCode: 'AFETR',
    name: 'Cape Canaveral SFS, FL, USA',
    countryCode: 'USA',
    latDeg: 28.488889,
    lonDeg: -80.577778,
    active: true,
  },
  {
    ll2LocationId: 27,
    satcatCode: 'AFETR',
    name: 'Kennedy Space Center, FL, USA',
    countryCode: 'USA',
    latDeg: 28.524167,
    lonDeg: -80.650833,
    active: true,
  },
  {
    ll2LocationId: 11,
    satcatCode: 'AFWTR',
    name: 'Vandenberg SFB, CA, USA',
    countryCode: 'USA',
    latDeg: 34.75133,
    lonDeg: -120.52023,
    active: true,
  },
  {
    ll2LocationId: 161,
    satcatCode: 'ANDSP',
    name: 'Andøya Spaceport',
    countryCode: 'NOR',
    latDeg: 69.294167,
    lonDeg: 16.020833,
    active: true,
  },
  {
    ll2LocationId: 150,
    satcatCode: 'ALCLC',
    name: 'Alcântara Space Center, Federative Republic of Brazil',
    countryCode: 'BRA',
    latDeg: -2.339444,
    lonDeg: -44.4175,
    active: true,
  },
  {
    ll2LocationId: 181,
    satcatCode: 'BOS',
    name: 'Bowen Orbital Spaceport',
    countryCode: 'AUS',
    latDeg: -19.958151,
    lonDeg: 148.1129553,
    active: true,
  },
  {
    ll2LocationId: 5,
    satcatCode: 'DLS',
    name: 'Dombarovskiy, Russian Federation',
    countryCode: 'RUS',
    latDeg: 51.048889,
    lonDeg: 59.853333,
    active: true,
  },
  {
    ll2LocationId: 13,
    satcatCode: 'FRGUI',
    name: 'Guiana Space Centre, French Guiana',
    countryCode: 'GUF',
    latDeg: 5.169,
    lonDeg: -52.6903,
    active: true,
  },
  {
    ll2LocationId: 147,
    satcatCode: 'HGSTR',
    name: 'Interarmy Special Vehicles Test Centre, French Algeria',
    countryCode: 'FRA',
    latDeg: 30.778056,
    lonDeg: -3.055278,
    active: false,
  },
  {
    ll2LocationId: 17,
    satcatCode: 'JSC',
    name: "Jiuquan Satellite Launch Center, People's Republic of China",
    countryCode: 'CHN',
    latDeg: 40.958056,
    lonDeg: 100.291111,
    active: true,
  },
  {
    ll2LocationId: 25,
    satcatCode: 'KODAK',
    name: 'Pacific Spaceport Complex, Alaska, USA',
    countryCode: 'USA',
    latDeg: 57.435278,
    lonDeg: -152.34,
    active: true,
  },
  {
    ll2LocationId: 24,
    satcatCode: 'KSCUT',
    name: 'Uchinoura Space Center, Japan',
    countryCode: 'JPN',
    latDeg: 31.251944,
    lonDeg: 131.081944,
    active: true,
  },
  {
    ll2LocationId: 142,
    satcatCode: 'KWAJ',
    name: 'Ronald Reagan Ballistic Missile Defense Test Site, Kwajalein Atoll, Marshall Islands',
    countryCode: 'MHL',
    latDeg: 8.716667,
    lonDeg: 167.733333,
    active: true,
  },
  {
    ll2LocationId: 30,
    satcatCode: 'KYMSC',
    name: 'Kapustin Yar, Russian Federation',
    countryCode: 'RUS',
    latDeg: 48.59,
    lonDeg: 45.72,
    active: true,
  },
  {
    ll2LocationId: 9,
    satcatCode: 'NSC',
    name: 'Naro Space Center, South Korea',
    countryCode: 'KOR',
    latDeg: 34.431944,
    lonDeg: 127.535,
    active: true,
  },
  {
    ll2LocationId: 6,
    satcatCode: 'PLMSC',
    name: 'Plesetsk Cosmodrome, Russian Federation',
    countryCode: 'RUS',
    latDeg: 62.925556,
    lonDeg: 40.577778,
    active: true,
  },
  {
    ll2LocationId: 10,
    satcatCode: 'RLLB',
    name: 'Rocket Lab Launch Complex 1, Mahia Peninsula, New Zealand',
    countryCode: 'NZL',
    latDeg: -39.26085,
    lonDeg: 177.86586,
    active: true,
  },
  {
    ll2LocationId: 2,
    satcatCode: 'SEMLS',
    name: 'Semnan Space Center, Islamic Republic of Iran',
    countryCode: 'IRN',
    latDeg: 35.2346,
    lonDeg: 53.9221,
    active: true,
  },
  {
    ll2LocationId: 145,
    satcatCode: 'SMTS',
    name: 'Shahrud Missile Test Site, Islamic Republic of Iran',
    countryCode: 'IRN',
    latDeg: 36.2009,
    lonDeg: 55.3339,
    active: true,
  },
  {
    ll2LocationId: 151,
    satcatCode: 'SNMLP',
    name: 'Broglio Space Center, Kenya',
    countryCode: 'ITA',
    latDeg: -2.938333,
    lonDeg: 40.2125,
    active: false,
  },
  {
    ll2LocationId: 166,
    satcatCode: 'SPKII',
    name: 'Spaceport Kii, Japan',
    countryCode: 'JPN',
    latDeg: 33.5443,
    lonDeg: 135.8895,
    active: true,
  },
  {
    ll2LocationId: 14,
    satcatCode: 'SRILR',
    name: 'Satish Dhawan Space Centre, India',
    countryCode: 'IND',
    latDeg: 13.72,
    lonDeg: 80.23,
    active: true,
  },
  {
    ll2LocationId: 143,
    satcatCode: 'STARB',
    name: 'SpaceX Starbase, TX, USA',
    countryCode: 'USA',
    latDeg: 25.997,
    lonDeg: -97.157,
    active: true,
  },
  {
    ll2LocationId: 146,
    satcatCode: 'SVOBO',
    name: 'Svobodny Cosmodrome, Russian Federation',
    countryCode: 'RUS',
    latDeg: 51.7,
    lonDeg: 128,
    active: false,
  },
  {
    ll2LocationId: 19,
    satcatCode: 'TAISC',
    name: "Taiyuan Satellite Launch Center, People's Republic of China",
    countryCode: 'CHN',
    latDeg: 38.8491,
    lonDeg: 111.608,
    active: true,
  },
  {
    ll2LocationId: 26,
    satcatCode: 'TANSC',
    name: 'Tanegashima Space Center, Japan',
    countryCode: 'JPN',
    latDeg: 30.4,
    lonDeg: 130.97,
    active: true,
  },
  {
    ll2LocationId: 15,
    satcatCode: 'TYMSC',
    name: 'Baikonur Cosmodrome, Republic of Kazakhstan',
    countryCode: 'KAZ',
    latDeg: 45.965,
    lonDeg: 63.305,
    active: true,
  },
  {
    ll2LocationId: 18,
    satcatCode: 'VOSTO',
    name: 'Vostochny Cosmodrome, Siberia, Russian Federation',
    countryCode: 'RUS',
    latDeg: 51.884395,
    lonDeg: 128.333932,
    active: true,
  },
  {
    ll2LocationId: 21,
    satcatCode: 'WLPIS',
    name: 'Wallops Flight Facility, Virginia, USA',
    countryCode: 'USA',
    latDeg: 37.933333,
    lonDeg: -75.467778,
    active: true,
  },
  {
    ll2LocationId: 152,
    satcatCode: 'WOMRA',
    name: 'RAAF Woomera Range Complex',
    countryCode: 'AUS',
    latDeg: -30.9553,
    lonDeg: 136.5322,
    active: true,
  },
  {
    ll2LocationId: 8,
    satcatCode: 'WSC',
    name: "Wenchang Space Launch Site, People's Republic of China",
    countryCode: 'CHN',
    latDeg: 19.614492,
    lonDeg: 110.951133,
    active: true,
  },
  {
    ll2LocationId: 16,
    satcatCode: 'XICLF',
    name: "Xichang Satellite Launch Center, People's Republic of China",
    countryCode: 'CHN',
    latDeg: 28.246017,
    lonDeg: 102.026556,
    active: true,
  },
  {
    ll2LocationId: 4,
    satcatCode: 'YAVNE',
    name: 'Palmachim Airbase, State of Israel',
    countryCode: 'ISR',
    latDeg: 31.897778,
    lonDeg: 34.690556,
    active: true,
  },
  {
    ll2LocationId: 7,
    satcatCode: 'YUN',
    name: "Sohae Satellite Launching Station, Cholsan County, North Pyongan Province, Democratic People's Republic of Korea",
    countryCode: 'PRK',
    latDeg: 39.66,
    lonDeg: 124.705,
    active: true,
  },
  {
    ll2LocationId: 185,
    satcatCode: 'YSLA',
    name: 'Haiyang Oriental Spaceport',
    countryCode: 'CHN',
    latDeg: 36.676794,
    lonDeg: 121.235103,
    active: true,
  },
];

/**
 * LL2 pads whose SATCAT site differs from their location's. LL2 files every sea launch staged
 * from Haiyang under location 185, but SATCAT splits them by sea: pad 251, "South China Sea
 * (launch location 3)" at 21.4 N, is SCSLA (found by the matcher validation, 21 Nov 2026:
 * 2026-027 and 2026-078).
 */
export const PAD_SITE_OVERRIDES: Readonly<Record<number, string>> = { 251: 'SCSLA' };

/** The SATCAT code for an LL2 location (and pad, when known), or null when the crosswalk has none. */
export function satcatSiteCode(ll2LocationId: number, ll2PadId: number | null = null): string | null {
  const pad = ll2PadId === null ? undefined : PAD_SITE_OVERRIDES[ll2PadId];
  return pad ?? LAUNCH_SITE_SEED.find((s) => s.ll2LocationId === ll2LocationId)?.satcatCode ?? null;
}
