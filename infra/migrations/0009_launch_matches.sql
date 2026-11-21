-- Launch-to-object matching (spec MAP-04) and the fields it and the detail panels (MAP-05)
-- need, phase 3.

-- LL2's COSPAR launch designator (YYYY-NNN): kept to check Kaksha's match against, never used
-- to make it. Null until LL2 records one (usually within days of launch).
ALTER TABLE launches ADD COLUMN ll2_designator text CHECK (ll2_designator ~ '^\d{4}-\d{3}$');
-- LL2 launcher configuration id: what a vehicle panel groups launches by.
ALTER TABLE launches ADD COLUMN rocket_config_id integer;
-- LL2 pad id: a few pads sit in a different SATCAT site from their LL2 location.
ALTER TABLE launches ADD COLUMN ll2_pad_id integer;
-- When Kaksha last downloaded this record (either list): the time a launch panel ends with.
ALTER TABLE launches ADD COLUMN fetched_at timestamptz;

CREATE INDEX launches_rocket ON launches (rocket_config_id, net);
CREATE INDEX launches_location ON launches (ll2_location_id, net);

-- SATCAT objects of one launch share the first 8 characters of their designator.
CREATE INDEX satcat_launch_group ON satcat (substring(object_id, 1, 8));
CREATE INDEX satcat_launch_date ON satcat (launch_date);

-- One row per flown launch Kaksha tried to match, replaced by each matching run. A match
-- pairs an LL2 launch with a SATCAT launch group: every object whose designator starts with
-- launch_designator. Confidence is a stated rule (apps/worker/src/jobs/match-launches.ts),
-- not a probability; its measured precision is in docs/validation/launch-matching.md.
CREATE TABLE launch_matches (
  launch_id uuid PRIMARY KEY REFERENCES launches (id) ON DELETE CASCADE,
  outcome text NOT NULL CHECK (outcome IN ('matched', 'ambiguous', 'not_found')),
  launch_designator text CHECK (launch_designator ~ '^\d{4}-\d{3}$'),
  confidence text CHECK (confidence IN ('high', 'medium', 'low')),
  method text CHECK (method IN ('site-date', 'site-date-order', 'site-adjacent-day', 'date-only')),
  -- SATCAT launch groups the rule looked at for this launch.
  candidates integer NOT NULL CHECK (candidates >= 0),
  matcher_version text NOT NULL,
  -- The SATCAT download matched against.
  satcat_run_id bigint NOT NULL REFERENCES ingestion_runs (id),
  matched_at timestamptz NOT NULL DEFAULT now(),
  CHECK ((outcome = 'matched') = (launch_designator IS NOT NULL)),
  CHECK ((outcome = 'matched') = (confidence IS NOT NULL)),
  CHECK ((outcome = 'matched') = (method IS NOT NULL))
);

CREATE INDEX launch_matches_designator ON launch_matches (launch_designator);
