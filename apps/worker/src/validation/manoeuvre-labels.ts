/**
 * Hand-labelled manoeuvres for measuring detector manoeuvre-v1 (spec HIST-03), within the
 * Space-Track history window (15 November 2024 to 15 November 2026). Collected 15 November
 * 2026; every label cites the message or page it comes from.
 *
 * GPS: NANU messages of type FCSTDV ("forecast delta-V"), the 2nd Space Operations Squadron's
 * announcement of a GPS manoeuvre, from CelesTrak's NANU mirror
 * (celestrak.org/GPS/NANU/<year>/nanu.<year><nnn>.txt). Times are the actual outage window
 * from the paired FCSTSUMM where one exists (it is named in `source`), otherwise the FCSTDV
 * forecast. Rules:
 * - When an FCSTDV was rescheduled (a later FCSTDV or a FCSTSUMM on another day for the same
 *   SVN), the FCSTSUMM day is used, once.
 * - Left out: SVN51/PRN20 (2025-184), because PRN 20 later went to SVN82 and labels are
 *   matched to catalogue numbers by PRN; FCSTSUMM 2025083 (SVN80) and 2026099 (SVN58),
 *   which have no FCSTDV in the index; and every FCSTMX (clock maintenance, not a manoeuvre).
 * - NANUs are complete for GPS manoeuvres, so a detection on a GPS satellite that matches no
 *   label is a false positive. The NANU index was read up to 11 November 2026 (2026102).
 *
 * ISS: NASA space station blog posts. Most give the day, not the burn time; those labels
 * cover the whole UTC day plus 12 h, because a US-evening burn falls on the next UTC day.
 * Left out: the 25 September 2025 Dragon burn, aborted after 3 min 45 s of a planned 19 min
 * (a partial step); and the Progress 93 reboost posted 16 April 2026, whose text says
 * "Wednesday night" (15 April 2026) while its photo caption says 19 November 2025. NASA's blog
 * reported no reboost from December 2024 to August 2025, which cannot be right for the ISS,
 * so ISS labels measure recall only, never false positives.
 */

export type GpsLabel = {
  readonly kind: 'gps';
  readonly prn: number;
  readonly svn: number;
  readonly year: number;
  /** Day of year and UTC time, as printed: "JJJ/HHMM". */
  readonly start: string;
  readonly end: string;
  readonly source: string;
};

export type IssLabel = {
  readonly kind: 'iss';
  /** UTC day, YYYY-MM-DD. */
  readonly date: string;
  /** UTC time when the source prints one, HH:MM. */
  readonly timeUtc?: string;
  readonly vehicle: string;
  readonly source: string;
};

const gps = (
  svn: number,
  prn: number,
  year: number,
  start: string,
  end: string,
  source: string,
): GpsLabel => ({
  kind: 'gps',
  prn,
  svn,
  year,
  start,
  end,
  source,
});

export const GPS_LABELS: readonly GpsLabel[] = [
  gps(59, 19, 2024, '320/0232', '320/0833', 'NANU 2024052 FCSTDV, 2024053 FCSTSUMM'),
  gps(58, 12, 2024, '325/2213', '326/0331', 'NANU 2024054 FCSTDV, 2024056 FCSTSUMM'),
  gps(48, 7, 2024, '341/0455', '341/1020', 'NANU 2024059 FCSTDV, 2024061 FCSTSUMM'),
  gps(68, 9, 2024, '358/1534', '358/2116', 'NANU 2024063 and 2024066 FCSTDV, 2024069 FCSTSUMM'),
  gps(73, 10, 2025, '009/1004', '009/1609', 'NANU 2025001 FCSTDV, 2025002 FCSTSUMM'),
  gps(79, 28, 2025, '036/0054', '036/0831', 'NANU 2025009 FCSTDV, 2025013 FCSTSUMM'),
  gps(61, 2, 2025, '038/0224', '038/0958', 'NANU 2025012 FCSTDV, 2025014 FCSTSUMM'),
  gps(70, 32, 2025, '043/1438', '043/2057', 'NANU 2025015 FCSTDV, 2025016 FCSTSUMM'),
  gps(67, 6, 2025, '070/1952', '071/0044', 'NANU 2025018 FCSTDV, 2025024 FCSTSUMM'),
  gps(61, 2, 2025, '093/2117', '094/0333', 'NANU 2025025 FCSTDV, 2025026 FCSTSUMM'),
  gps(71, 26, 2025, '107/1308', '107/1913', 'NANU 2025028 FCSTDV, 2025030 FCSTSUMM'),
  gps(55, 15, 2025, '107/2131', '108/0400', 'NANU 2025027 FCSTDV, 2025031 FCSTSUMM'),
  gps(50, 5, 2025, '114/0524', '114/1151', 'NANU 2025032 FCSTDV, 2025033 FCSTSUMM'),
  gps(69, 3, 2025, '122/0335', '122/0751', 'NANU 2025034 FCSTDV, 2025035 FCSTSUMM'),
  gps(72, 8, 2025, '128/2012', '129/1010', 'NANU 2025036 FCSTDV, 2025038 FCSTSUMM'),
  gps(66, 27, 2025, '191/0424', '191/0916', 'NANU 2025049 FCSTDV, 2025050 FCSTSUMM'),
  gps(77, 14, 2025, '212/0830', '212/1322', 'NANU 2025053 FCSTDV, 2025054 FCSTSUMM'),
  gps(80, 1, 2025, '246/1940', '247/0304', 'NANU 2025059, 2025061 and 2025064 FCSTDV, 2025065 FCSTSUMM'),
  gps(56, 16, 2025, '247/2129', '248/0315', 'NANU 2025062 FCSTDV, 2025066 FCSTSUMM'),
  gps(62, 25, 2025, '275/2226', '276/0345', 'NANU 2025068 FCSTDV, 2025069 FCSTSUMM'),
  gps(74, 4, 2025, '289/1815', '290/0248', 'NANU 2025073 FCSTDV, 2025074 FCSTSUMM'),
  gps(53, 17, 2025, '338/0608', '338/1220', 'NANU 2025076 FCSTDV, 2025078 FCSTSUMM'),
  gps(64, 30, 2025, '350/1927', '351/0149', 'NANU 2025081 FCSTDV, 2025087 FCSTSUMM'),
  gps(57, 29, 2025, '352/2227', '353/0357', 'NANU 2025080 FCSTDV, 2025089 FCSTSUMM'),
  gps(78, 11, 2026, '023/0625', '023/1249', 'NANU 2026009 FCSTDV, 2026010 FCSTSUMM'),
  gps(58, 12, 2026, '029/1047', '029/1557', 'NANU 2026011 FCSTDV, 2026014 FCSTSUMM'),
  gps(68, 9, 2026, '036/1241', '036/1834', 'NANU 2026015 FCSTDV, 2026017 FCSTSUMM'),
  gps(52, 31, 2026, '057/2314', '058/0718', 'NANU 2026020 FCSTDV, 2026021 FCSTSUMM'),
  gps(79, 28, 2026, '085/1513', '085/2133', 'NANU 2026028 FCSTDV, 2026029 FCSTSUMM'),
  gps(61, 2, 2026, '099/2249', '100/0420', 'NANU 2026030 FCSTDV, 2026031 FCSTSUMM'),
  gps(82, 20, 2026, '107/0225', '107/0834', 'NANU 2026032 FCSTDV, 2026033 FCSTSUMM'),
  gps(44, 22, 2026, '114/0207', '114/0729', 'NANU 2026034 FCSTDV, 2026036 FCSTSUMM'),
  gps(81, 21, 2026, '120/1601', '120/2151', 'NANU 2026037 FCSTDV, 2026040 FCSTSUMM'),
  gps(70, 32, 2026, '182/2140', '183/0205', 'NANU 2026047 FCSTDV, 2026051 FCSTSUMM'),
  gps(69, 3, 2026, '190/2337', '191/0755', 'NANU 2026050 FCSTDV, 2026054 FCSTSUMM'),
  gps(71, 26, 2026, '198/0046', '198/0605', 'NANU 2026055 FCSTDV, 2026056 FCSTSUMM'),
  gps(48, 7, 2026, '205/0116', '205/0748', 'NANU 2026057 FCSTDV, 2026058 FCSTSUMM'),
  gps(50, 5, 2026, '219/0110', '219/0645', 'NANU 2026059 FCSTDV, 2026060 FCSTSUMM'),
  gps(65, 24, 2026, '225/2303', '226/0343', 'NANU 2026062 FCSTDV, 2026064 FCSTSUMM'),
  gps(59, 19, 2026, '232/2120', '233/0348', 'NANU 2026065 FCSTDV, 2026066 FCSTSUMM'),
  gps(76, 23, 2026, '254/0252', '254/0834', 'NANU 2026070 FCSTDV, 2026072 FCSTSUMM'),
  gps(83, 13, 2026, '258/1910', '259/0149', 'NANU 2026071 FCSTDV, 2026074 FCSTSUMM'),
  gps(80, 1, 2026, '261/0309', '261/0836', 'NANU 2026073 FCSTDV, 2026075 FCSTSUMM'),
  gps(55, 15, 2026, '268/0020', '268/0533', 'NANU 2026076 FCSTDV, 2026078 FCSTSUMM'),
  gps(62, 25, 2026, '272/2206', '273/0315', 'NANU 2026077 FCSTDV, 2026080 FCSTSUMM'),
  gps(58, 12, 2026, '281/2317', '282/0614', 'NANU 2026083 FCSTDV, 2026088 FCSTSUMM'),
  gps(72, 8, 2026, '296/0245', '296/0709', 'NANU 2026093 FCSTDV, 2026096 FCSTSUMM'),
  gps(75, 18, 2026, '302/2131', '303/0304', 'NANU 2026097 FCSTDV, 2026100 FCSTSUMM'),
  gps(58, 12, 2026, '314/2057', '315/0333', 'NANU 2026101 FCSTDV, 2026102 FCSTSUMM'),
];

/** End of the NANU index read; GPS false positives are counted only up to here. */
export const NANU_COVERED_UNTIL = '2026-11-11T23:59:59Z';

const BLOG = 'https://www.nasa.gov/blogs/spacestation';

export const ISS_LABELS: readonly IssLabel[] = [
  {
    kind: 'iss',
    date: '2025-09-03',
    vehicle: 'Dragon CRS-33',
    source: `${BLOG}/2025/09/03/nasa-spacex-complete-dragon-space-station-reboost/`,
  },
  {
    kind: 'iss',
    date: '2025-09-26',
    vehicle: 'Dragon CRS-33',
    source: `${BLOG}/2025/09/26/crew-studies-space-orientation-dna-data-storage-as-dragon-reboosts-station/`,
  },
  {
    kind: 'iss',
    date: '2025-10-14',
    vehicle: 'Dragon CRS-33',
    source: `${BLOG}/2025/12/29/spacex-dragon-boosts-stations-orbit/ (lists the earlier reboosts)`,
  },
  {
    kind: 'iss',
    date: '2025-11-07',
    vehicle: 'Dragon CRS-33',
    source: `${BLOG}/2025/12/29/spacex-dragon-boosts-stations-orbit/ (lists the earlier reboosts)`,
  },
  {
    kind: 'iss',
    date: '2025-12-29',
    vehicle: 'Dragon CRS-33',
    source: `${BLOG}/2025/12/29/spacex-dragon-boosts-stations-orbit/`,
  },
  {
    kind: 'iss',
    date: '2026-03-13',
    timeUtc: '15:58',
    vehicle: 'Progress 93',
    source: `${BLOG}/2026/03/13/week-wraps-with-space-biology-spacewalk-preps-and-space-station-reboost/ (11:58 a.m. EDT)`,
  },
  {
    kind: 'iss',
    date: '2026-08-27',
    vehicle: 'Cygnus XL NG-24',
    source: `${BLOG}/2026/08/27/nasa-northrop-grumman-complete-cygnus-xl-space-station-reboost/`,
  },
  {
    kind: 'iss',
    date: '2026-09-25',
    vehicle: 'Cygnus XL NG-24',
    source: `${BLOG}/2026/09/25/nasa-northrop-grumman-complete-cygnus-xl-space-station-reboost-2/`,
  },
];

export const ISS_NORAD_ID = 25544;
