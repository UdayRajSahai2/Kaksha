/**
 * Row types for the PostgreSQL schema in infra/migrations, written by hand (ADR-0004).
 * Keep in step with the migrations: a column added there is added here.
 *
 * Timestamps are inserted as ISO 8601 UTC strings, so microsecond epochs reach the
 * database intact; they are read back as Date (millisecond precision).
 */
import type { ColumnType, Generated } from 'kysely';

type Timestamp = ColumnType<Date, string, string>;
type DefaultTimestamp = ColumnType<Date, string | undefined, string>;

export type IngestionRunStatus = 'running' | 'ok' | 'skipped' | 'stopped' | 'error';

export interface IngestionRunsTable {
  id: Generated<string>;
  source: string;
  request: string;
  started_at: DefaultTimestamp;
  finished_at: Timestamp | null;
  status: IngestionRunStatus;
  fetched_at: Timestamp | null;
  from_cache: boolean | null;
  http_status: number | null;
  fetched: Generated<number>;
  inserted: Generated<number>;
  rejected: Generated<number>;
  pruned: Generated<number>;
  error: string | null;
}

export interface ElementSetsTable {
  id: Generated<string>;
  norad_id: number;
  source: string;
  epoch: Timestamp;
  object_name: string | null;
  object_id: string | null;
  mean_motion_rev_day: number;
  eccentricity: number;
  inclination_deg: number;
  raan_deg: number;
  arg_perigee_deg: number;
  mean_anomaly_deg: number;
  bstar_per_earth_radii: number;
  mean_motion_dot_rev_day2: number;
  mean_motion_ddot_rev_day3: number;
  element_set_no: number | null;
  rev_at_epoch: number | null;
  tle_line1: string | null;
  tle_line2: string | null;
  raw_omm: ColumnType<unknown, string, string>;
  ingestion_run_id: string;
  ingested_at: DefaultTimestamp;
}

export interface ElementSetRejectsTable {
  id: Generated<string>;
  source: string;
  norad_id: number | null;
  epoch_text: string | null;
  reason: string;
  detail: string | null;
  raw: ColumnType<unknown, string, string>;
  raw_sha256: string;
  ingestion_run_id: string;
  rejected_at: DefaultTimestamp;
}

export interface TrackedObjectsTable {
  norad_id: number;
  reason: string;
  added_at: DefaultTimestamp;
}

export interface SpacetrackBackfillsTable {
  norad_id: number;
  since_epoch: Timestamp;
  element_sets: number;
  ingestion_run_id: string;
  completed_at: DefaultTimestamp;
}

export interface DerivedElementsTable {
  element_set_id: string;
  model_version: string;
  norad_id: number;
  source: string;
  epoch: Timestamp;
  semi_major_axis_km: number;
  perigee_alt_km: number;
  apogee_alt_km: number;
  period_min: number;
  eccentricity: number;
  inclination_deg: number;
  raan_deg: number;
  arg_perigee_deg: number;
}

export type OrbitEventKind = 'raise' | 'lower' | 'plane-change';

export interface OrbitEventsTable {
  id: Generated<string>;
  norad_id: number;
  kind: OrbitEventKind;
  before_epoch: Timestamp;
  after_epoch: Timestamp;
  step: number;
  robust_z: number;
  confidence: 'low' | 'medium' | 'high';
  detector_version: string;
  model_version: string;
  uses_spacetrack: boolean;
  detected_at: DefaultTimestamp;
}

export type DecayStatus = 'estimated' | 'not-before' | 'out-of-scope';
export type DecayOutOfScopeReason = 'too-few-samples' | 'eccentric' | 'above-model' | 'below-model';

export interface DecayEstimatesTable {
  norad_id: number;
  model_version: string;
  status: DecayStatus;
  reason: DecayOutOfScopeReason | null;
  element_epoch: Timestamp | null;
  mean_alt_km: number | null;
  decay_rate_km_day: number | null;
  fit_window_days: number | null;
  fit_samples: number | null;
  earliest: Timestamp | null;
  latest: Timestamp | null;
  since_manoeuvre: Timestamp | null;
  uses_spacetrack: boolean;
  computed_at: DefaultTimestamp;
}

export type SpaceWeatherIndex = 'kp' | 'f107';

export interface SpaceWeatherTable {
  index_name: SpaceWeatherIndex;
  time_tag: Timestamp;
  value: number;
  ingestion_run_id: string;
}

export interface ConjunctionsTable {
  id: Generated<string>;
  primary_id: number;
  secondary_id: number;
  tca: Timestamp;
  miss_km: number;
  rel_speed_km_s: number;
  r_km: number;
  t_km: number;
  n_km: number;
  primary_epoch: Timestamp;
  primary_source: string;
  secondary_epoch: Timestamp;
  secondary_source: string;
  screened_from: Timestamp;
  screened_to: Timestamp;
  threshold_km: number;
  model_version: string;
  uses_spacetrack: boolean;
  computed_at: DefaultTimestamp;
}

export interface CdmsTable {
  cdm_id: string;
  created: Timestamp | null;
  tca: Timestamp;
  min_rng_m: number | null;
  pc: number | null;
  emergency_reportable: boolean | null;
  sat_1_id: number;
  sat_1_name: string | null;
  sat_1_object_type: string | null;
  sat_2_id: number;
  sat_2_name: string | null;
  sat_2_object_type: string | null;
  raw: ColumnType<unknown, string, string>;
  ingestion_run_id: string;
}

export interface SpacecraftEphemeridesTable {
  spacecraft_id: number;
  name: string;
  chunk_start: Timestamp;
  chunk_end: Timestamp;
  epochs_ms: number[];
  pos_km: number[];
  vel_km_s: number[];
  fetched_at: Timestamp;
  target_name: string;
  api_version: string;
  ingestion_run_id: string;
}

/**
 * Dates without a time of day (launch, decay), written as 'YYYY-MM-DD'. node-postgres reads a
 * `date` as local midnight, which shifts the day east of UTC: select them with to_char instead.
 */
type CalendarDate = ColumnType<Date, string, string>;

export interface SatcatTable {
  norad_id: number;
  object_name: string;
  object_id: string | null;
  object_type: 'PAY' | 'R/B' | 'DEB' | 'UNK';
  ops_status_code: '+' | '-' | 'P' | 'B' | 'S' | 'X' | 'D' | '?' | null;
  owner: string;
  launch_date: CalendarDate | null;
  launch_site: string | null;
  decay_date: CalendarDate | null;
  period_min: number | null;
  inclination_deg: number | null;
  apogee_km: number | null;
  perigee_km: number | null;
  rcs_m2: number | null;
  data_status_code: string | null;
  orbit_center: string | null;
  orbit_type: string | null;
  ingestion_run_id: string;
}

export interface LaunchSitesTable {
  ll2_location_id: number;
  name: string;
  country_code: string | null;
  lat_deg: number;
  lon_deg: number;
  timezone_name: string | null;
  active: boolean;
  satcat_code: string | null;
  source: 'seed' | 'll2';
  ingestion_run_id: string | null;
  updated_at: DefaultTimestamp;
}

export interface LaunchesTable {
  id: string;
  name: string;
  ll2_designator: string | null;
  status_id: number;
  status_abbrev: string;
  status_name: string;
  net: Timestamp;
  net_precision_id: number | null;
  net_precision_abbrev: string | null;
  net_precision_name: string | null;
  window_start: Timestamp | null;
  window_end: Timestamp | null;
  provider_name: string | null;
  rocket_config_id: number | null;
  rocket_name: string | null;
  mission_name: string | null;
  orbit_abbrev: string | null;
  ll2_pad_id: number | null;
  pad_name: string | null;
  pad_lat_deg: number | null;
  pad_lon_deg: number | null;
  ll2_location_id: number | null;
  ll2_last_updated: Timestamp;
  fetched_at: Timestamp | null;
  first_seen_run_id: string;
  last_seen_run_id: string;
}

export interface LaunchStatusChangesTable {
  id: Generated<string>;
  launch_id: string;
  from_status_id: number;
  from_status_abbrev: string;
  to_status_id: number;
  to_status_abbrev: string;
  to_status_name: string;
  ll2_last_updated: Timestamp;
  detected_at: Timestamp;
  ingestion_run_id: string;
}

export interface LaunchMatchesTable {
  launch_id: string;
  outcome: 'matched' | 'ambiguous' | 'not_found';
  launch_designator: string | null;
  confidence: 'high' | 'medium' | 'low' | null;
  method: 'site-date' | 'site-date-order' | 'site-adjacent-day' | 'date-only' | null;
  candidates: number;
  matcher_version: string;
  satcat_run_id: string;
  matched_at: DefaultTimestamp;
}

export interface Database {
  ingestion_runs: IngestionRunsTable;
  element_sets: ElementSetsTable;
  element_set_rejects: ElementSetRejectsTable;
  tracked_objects: TrackedObjectsTable;
  spacetrack_backfills: SpacetrackBackfillsTable;
  derived_elements: DerivedElementsTable;
  orbit_events: OrbitEventsTable;
  decay_estimates: DecayEstimatesTable;
  space_weather: SpaceWeatherTable;
  conjunctions: ConjunctionsTable;
  cdms: CdmsTable;
  spacecraft_ephemerides: SpacecraftEphemeridesTable;
  satcat: SatcatTable;
  launch_sites: LaunchSitesTable;
  launches: LaunchesTable;
  launch_status_changes: LaunchStatusChangesTable;
  launch_matches: LaunchMatchesTable;
}

/** The telemetry database (infra/telemetry-migrations, TimescaleDB), written by the API only. */
export interface TmSamplesTable {
  time: Timestamp;
  spacecraft: string;
  channel: string;
  value: number;
}

export interface Tm1MinView {
  bucket: Date;
  spacecraft: string;
  channel: string;
  avg_value: number;
  min_value: number;
  max_value: number;
  samples: string;
}

export interface AlarmsTable {
  id: Generated<string>;
  spacecraft: string;
  channel: string;
  rule: string;
  severity: 'yellow' | 'red';
  raised_at: Timestamp;
  cleared_at: Timestamp | null;
  acked_at: Timestamp | null;
  value: number | null;
  message: string;
}

export interface TelemetryDatabase {
  tm_samples: TmSamplesTable;
  tm_1min: Tm1MinView;
  alarms: AlarmsTable;
}
