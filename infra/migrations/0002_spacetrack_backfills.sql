-- Space-Track history backfill bookkeeping (spec ING-08, week 9). Local only.
-- Space-Track's API guidelines rate gp_history at "1 / lifetime" per object: "Once you download an
-- object's history, you need to store it on your own servers; do not download it again."
-- One row per object whose history has been downloaded, so the backfill never asks twice.
CREATE TABLE spacetrack_backfills (
  norad_id integer PRIMARY KEY CHECK (norad_id > 0),
  -- Epochs after this were requested.
  since_epoch timestamptz NOT NULL,
  element_sets integer NOT NULL,
  ingestion_run_id bigint NOT NULL REFERENCES ingestion_runs (id),
  completed_at timestamptz NOT NULL DEFAULT now()
);
