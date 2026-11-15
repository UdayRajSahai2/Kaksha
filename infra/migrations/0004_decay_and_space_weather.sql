-- Decay estimates (spec HIST-04) and space weather indices (spec ING-07), week 11.

-- The latest decay estimate per object and model version, recomputed after each ingestion.
-- Recomputable from derived_elements and orbit_events.
CREATE TABLE decay_estimates (
  norad_id integer NOT NULL,
  model_version text NOT NULL,
  status text NOT NULL CHECK (status IN ('estimated', 'not-before', 'out-of-scope')),
  -- Why the model does not apply, when status is 'out-of-scope'.
  reason text CHECK (reason IN ('too-few-samples', 'eccentric', 'above-model', 'below-model')),
  -- Latest element set used: the remaining time counts from here.
  element_epoch timestamptz,
  -- Mean height above the WGS-72 equatorial radius at element_epoch.
  mean_alt_km double precision,
  decay_rate_km_day double precision,
  fit_window_days integer,
  fit_samples integer,
  -- The range: reentry is expected between earliest and latest (latest is null for 'not-before').
  earliest timestamptz,
  latest timestamptz,
  -- History used starts after this manoeuvre (orbit_events.after_epoch), if any.
  since_manoeuvre timestamptz,
  -- True when any element set used exists only in Space-Track data: hidden from public instances.
  uses_spacetrack boolean NOT NULL,
  computed_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (norad_id, model_version),
  CHECK ((status = 'out-of-scope') = (reason IS NOT NULL)),
  CHECK (status <> 'estimated' OR (earliest IS NOT NULL AND latest IS NOT NULL AND earliest <= latest))
);

-- Observed geomagnetic and solar indices from NOAA SWPC.
CREATE TABLE space_weather (
  -- 'kp': planetary Kp, 3-hourly, time_tag at the start of the interval.
  -- 'f107': observed 10.7 cm solar radio flux in solar flux units, the daily noon
  -- (20:00 UTC, Penticton) reading.
  index_name text NOT NULL CHECK (index_name IN ('kp', 'f107')),
  time_tag timestamptz NOT NULL,
  value double precision NOT NULL,
  ingestion_run_id bigint NOT NULL REFERENCES ingestion_runs (id),
  PRIMARY KEY (index_name, time_tag)
);
