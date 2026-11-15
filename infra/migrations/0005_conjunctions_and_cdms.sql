-- Conjunction screening results (spec CONJ-01 to CONJ-05) and public CDMs (CONJ-06), week 12.

-- Close approaches found by screening one primary against the catalogue. Each screening run
-- replaces the primary's rows for its model version. Recomputable from element_sets.
CREATE TABLE conjunctions (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  primary_id integer NOT NULL,
  secondary_id integer NOT NULL CHECK (secondary_id <> primary_id),
  tca timestamptz NOT NULL,
  miss_km double precision NOT NULL CHECK (miss_km >= 0),
  rel_speed_km_s double precision NOT NULL,
  -- Secondary relative to primary in the primary's radial, transverse, normal frame (CONJ-03).
  r_km double precision NOT NULL,
  t_km double precision NOT NULL,
  n_km double precision NOT NULL,
  -- The element sets used (API-03): epoch and source of each.
  primary_epoch timestamptz NOT NULL,
  primary_source text NOT NULL,
  secondary_epoch timestamptz NOT NULL,
  secondary_source text NOT NULL,
  screened_from timestamptz NOT NULL,
  screened_to timestamptz NOT NULL,
  threshold_km double precision NOT NULL,
  model_version text NOT NULL,
  -- True when either element set exists only in Space-Track data: hidden from public instances.
  uses_spacetrack boolean NOT NULL,
  computed_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX conjunctions_primary ON conjunctions (primary_id, model_version, tca);

-- Space-Track public CDMs (class cdm_public). LOCAL ONLY (spec ING-08): never served by a
-- public instance and never committed.
CREATE TABLE cdms (
  cdm_id bigint PRIMARY KEY,
  created timestamptz,
  tca timestamptz NOT NULL,
  -- MIN_RNG as published. Space-Track's model definition gives no unit; it is read as metres
  -- (checked against Kaksha's own miss distances in docs/validation/conjunctions-cdm.md).
  min_rng_m double precision,
  -- Probability of collision computed by the 18th Space Defense Squadron from its covariance.
  pc double precision,
  emergency_reportable boolean,
  sat_1_id integer NOT NULL,
  sat_1_name text,
  sat_1_object_type text,
  sat_2_id integer NOT NULL,
  sat_2_name text,
  sat_2_object_type text,
  raw jsonb NOT NULL,
  ingestion_run_id bigint NOT NULL REFERENCES ingestion_runs (id)
);

CREATE INDEX cdms_tca ON cdms (tca);
CREATE INDEX cdms_sat_1 ON cdms (sat_1_id, tca);
