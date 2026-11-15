-- Ingestion tables (spec ING-01 to ING-06). Written only by apps/worker.

CREATE TABLE ingestion_runs (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  source text NOT NULL,
  -- What was asked of the source, e.g. 'GROUP=active'.
  request text NOT NULL,
  started_at timestamptz NOT NULL DEFAULT now(),
  finished_at timestamptz,
  -- running: in progress; ok: done; skipped: not attempted because an earlier run was stopped;
  -- stopped: the source answered with a status that means "do not ask again" (403, 404, 5xx);
  -- error: our own failure (validation of the whole response, database).
  status text NOT NULL CHECK (status IN ('running', 'ok', 'skipped', 'stopped', 'error')),
  -- When the data was downloaded; earlier than started_at when served from the disk cache.
  fetched_at timestamptz,
  from_cache boolean,
  http_status integer,
  fetched integer NOT NULL DEFAULT 0,
  inserted integer NOT NULL DEFAULT 0,
  rejected integer NOT NULL DEFAULT 0,
  -- Older element sets removed for objects whose history is not kept.
  pruned integer NOT NULL DEFAULT 0,
  error text
);

CREATE INDEX ingestion_runs_source_started ON ingestion_runs (source, started_at DESC);

CREATE TABLE element_sets (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  norad_id integer NOT NULL CHECK (norad_id > 0),
  source text NOT NULL,
  -- UTC, microsecond precision (OMM epochs carry six decimal places).
  epoch timestamptz NOT NULL,
  object_name text,
  object_id text,
  -- Mean elements as published for SGP4 (Kozai mean motion, TEME of epoch).
  mean_motion_rev_day double precision NOT NULL,
  eccentricity double precision NOT NULL,
  inclination_deg double precision NOT NULL,
  raan_deg double precision NOT NULL,
  arg_perigee_deg double precision NOT NULL,
  mean_anomaly_deg double precision NOT NULL,
  bstar_per_earth_radii double precision NOT NULL,
  -- Stored exactly as published. The TLE equivalents hold the first derivative divided by 2
  -- and the second divided by 6; SGP4 uses neither, so no conversion is applied.
  mean_motion_dot_rev_day2 double precision NOT NULL,
  mean_motion_ddot_rev_day3 double precision NOT NULL,
  element_set_no integer,
  rev_at_epoch integer,
  -- Nullable: CelesTrak OMM JSON carries no TLE lines, and 6-digit catalogue numbers have none (ING-01).
  tle_line1 text,
  tle_line2 text,
  raw_omm jsonb NOT NULL,
  ingestion_run_id bigint NOT NULL REFERENCES ingestion_runs (id),
  ingested_at timestamptz NOT NULL DEFAULT now(),
  -- Idempotency key (ING-02). Column order serves "latest element set per object" queries.
  CONSTRAINT element_sets_natural_key UNIQUE (norad_id, source, epoch)
);

CREATE TABLE element_set_rejects (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  source text NOT NULL,
  -- From the record when it could be read at all.
  norad_id integer,
  epoch_text text,
  reason text NOT NULL,
  detail text,
  raw jsonb NOT NULL,
  raw_sha256 text NOT NULL,
  ingestion_run_id bigint NOT NULL REFERENCES ingestion_runs (id),
  rejected_at timestamptz NOT NULL DEFAULT now(),
  -- The same bad record fetched again is not stored twice.
  CONSTRAINT element_set_rejects_once UNIQUE (source, raw_sha256, reason)
);

-- Objects whose element-set history is kept (about 200, ING-06). Every other object keeps
-- only its latest element set per source.
CREATE TABLE tracked_objects (
  norad_id integer PRIMARY KEY CHECK (norad_id > 0),
  -- Why it is tracked, e.g. 'celestrak GROUP=stations'.
  reason text NOT NULL,
  added_at timestamptz NOT NULL DEFAULT now()
);
