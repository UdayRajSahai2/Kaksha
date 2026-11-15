-- Derived mean elements and detected orbit events (spec HIST-01, HIST-02, week 10).
-- Both are recomputable from element_sets and carry the version of the code that made them.

CREATE TABLE derived_elements (
  element_set_id bigint NOT NULL REFERENCES element_sets (id) ON DELETE CASCADE,
  model_version text NOT NULL,
  norad_id integer NOT NULL,
  source text NOT NULL,
  epoch timestamptz NOT NULL,
  -- From SGP4's Brouwer mean motion with WGS-72 constants (packages/astro/src/elements.ts).
  semi_major_axis_km double precision NOT NULL,
  -- Above a sphere of the WGS-72 equatorial radius (6378.135 km).
  perigee_alt_km double precision NOT NULL,
  apogee_alt_km double precision NOT NULL,
  period_min double precision NOT NULL,
  eccentricity double precision NOT NULL,
  inclination_deg double precision NOT NULL,
  raan_deg double precision NOT NULL,
  arg_perigee_deg double precision NOT NULL,
  PRIMARY KEY (element_set_id, model_version)
);

CREATE INDEX derived_elements_object ON derived_elements (norad_id, model_version, epoch);

CREATE TABLE orbit_events (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  norad_id integer NOT NULL,
  kind text NOT NULL CHECK (kind IN ('raise', 'lower', 'plane-change')),
  -- The manoeuvre happened between these two element-set epochs.
  before_epoch timestamptz NOT NULL,
  after_epoch timestamptz NOT NULL,
  -- Step beyond the baseline drift: km for raise and lower, degrees for plane-change.
  step double precision NOT NULL,
  robust_z double precision NOT NULL,
  confidence text NOT NULL CHECK (confidence IN ('low', 'medium', 'high')),
  detector_version text NOT NULL,
  model_version text NOT NULL,
  -- True when a bracketing epoch exists only in Space-Track data: hidden from public instances.
  uses_spacetrack boolean NOT NULL,
  detected_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT orbit_events_once UNIQUE (norad_id, kind, after_epoch, detector_version)
);

CREATE INDEX orbit_events_object ON orbit_events (norad_id, detector_version, after_epoch);
