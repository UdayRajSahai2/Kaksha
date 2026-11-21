-- CelesTrak SATCAT (spec MAP-01), phase 3: one row per catalogued object, replaced by each
-- download. The single source of operational status for the Industry view.
-- Columns follow celestrak.org/satcat/satcat-format.php (read 16 November 2026).
CREATE TABLE satcat (
  norad_id integer PRIMARY KEY CHECK (norad_id > 0),
  object_name text NOT NULL,
  -- International designator, YYYY-NNNAAA; null for objects CelesTrak publishes without one.
  object_id text,
  object_type text NOT NULL CHECK (object_type IN ('PAY', 'R/B', 'DEB', 'UNK')),
  -- Operational status (celestrak.org/satcat/status.php); null when CelesTrak gives none.
  ops_status_code text CHECK (ops_status_code IN ('+', '-', 'P', 'B', 'S', 'X', 'D', '?')),
  owner text NOT NULL,
  launch_date date,
  launch_site text,
  decay_date date,
  period_min double precision,
  inclination_deg double precision,
  apogee_km double precision,
  perigee_km double precision,
  rcs_m2 double precision,
  -- NCE, NIE or NEA; null otherwise.
  data_status_code text,
  -- EA for Earth orbit; other bodies, Lagrange points, or the NORAD id an object is docked to.
  orbit_center text,
  orbit_type text,
  ingestion_run_id bigint NOT NULL REFERENCES ingestion_runs (id)
);

CREATE INDEX satcat_status ON satcat (ops_status_code);
CREATE INDEX satcat_owner ON satcat (owner);
