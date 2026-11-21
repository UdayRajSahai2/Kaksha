-- Launch sites and launches from The Space Devs Launch Library 2 (spec MAP-03), phase 3.
-- Field meanings follow ll.thespacedevs.com/2.3.0 (read 21 November 2026, docs/data-sources.md).

-- LL2 locations on Earth that have coordinates. Seeded from the crosswalk in
-- packages/shared/src/launches.ts, then refreshed daily from LL2.
CREATE TABLE launch_sites (
  ll2_location_id integer PRIMARY KEY,
  name text NOT NULL,
  -- ISO 3166-1 alpha-3, as LL2 gives it; null for sites with no country (e.g. at sea).
  country_code text,
  lat_deg double precision NOT NULL CHECK (lat_deg BETWEEN -90 AND 90),
  lon_deg double precision NOT NULL CHECK (lon_deg BETWEEN -180 AND 180),
  timezone_name text,
  active boolean NOT NULL,
  -- CelesTrak SATCAT launch-site code (celestrak.org/satcat/launchsites.php), from the
  -- crosswalk; null when no catalogued object names this site.
  satcat_code text,
  -- 'seed' until the first LL2 download that lists the site, then 'll2'.
  source text NOT NULL CHECK (source IN ('seed', 'll2')),
  ingestion_run_id bigint REFERENCES ingestion_runs (id),
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- One row per LL2 launch ever seen; the current list is the rows the latest run saw.
CREATE TABLE launches (
  id uuid PRIMARY KEY,
  name text NOT NULL,
  status_id integer NOT NULL,
  status_abbrev text NOT NULL,
  status_name text NOT NULL,
  -- "No earlier than": the planned T-0, only as precise as net_precision says.
  net timestamptz NOT NULL,
  net_precision_id integer,
  net_precision_abbrev text,
  net_precision_name text,
  window_start timestamptz,
  window_end timestamptz,
  provider_name text,
  rocket_name text,
  mission_name text,
  orbit_abbrev text,
  pad_name text,
  pad_lat_deg double precision CHECK (pad_lat_deg BETWEEN -90 AND 90),
  pad_lon_deg double precision CHECK (pad_lon_deg BETWEEN -180 AND 180),
  -- No foreign key: a launch may name a location newer than the daily sites download.
  ll2_location_id integer,
  -- LL2's own last_updated for the record.
  ll2_last_updated timestamptz NOT NULL,
  first_seen_run_id bigint NOT NULL REFERENCES ingestion_runs (id),
  last_seen_run_id bigint NOT NULL REFERENCES ingestion_runs (id)
);

CREATE INDEX launches_last_seen ON launches (last_seen_run_id, net);

-- Each status change Kaksha saw between two downloads; the API streams these over SSE.
CREATE TABLE launch_status_changes (
  id bigserial PRIMARY KEY,
  launch_id uuid NOT NULL REFERENCES launches (id) ON DELETE CASCADE,
  from_status_id integer NOT NULL,
  from_status_abbrev text NOT NULL,
  to_status_id integer NOT NULL,
  to_status_abbrev text NOT NULL,
  to_status_name text NOT NULL,
  ll2_last_updated timestamptz NOT NULL,
  -- When Kaksha's download saw the change (not when it happened).
  detected_at timestamptz NOT NULL,
  ingestion_run_id bigint NOT NULL REFERENCES ingestion_runs (id)
);

CREATE INDEX launch_status_changes_detected ON launch_status_changes (detected_at);
