-- Deep-space spacecraft from JPL Horizons (spec BEY-02, BEY-06), phase 2.
-- Daily heliocentric states, ICRF axes, stored in 30-day chunks; each refresh replaces them.
CREATE TABLE spacecraft_ephemerides (
  spacecraft_id integer NOT NULL CHECK (spacecraft_id < 0),
  name text NOT NULL,
  chunk_start timestamptz NOT NULL,
  chunk_end timestamptz NOT NULL CHECK (chunk_end >= chunk_start),
  -- UTC milliseconds of each sample (converted from Horizons' TDB), ascending.
  epochs_ms double precision[] NOT NULL,
  -- Heliocentric position (km) and velocity (km/s), x y z per sample, ICRF axes, geometric.
  pos_km double precision[] NOT NULL,
  vel_km_s double precision[] NOT NULL,
  -- Samples after this time are predictions; before it, Horizons' best trajectory (spec BEY-06).
  fetched_at timestamptz NOT NULL,
  -- As Horizons printed it, and its API version, for provenance.
  target_name text NOT NULL,
  api_version text NOT NULL,
  ingestion_run_id bigint NOT NULL REFERENCES ingestion_runs (id),
  PRIMARY KEY (spacecraft_id, chunk_start),
  CHECK (cardinality(pos_km) = 3 * cardinality(epochs_ms) AND cardinality(vel_km_s) = 3 * cardinality(epochs_ms))
);
