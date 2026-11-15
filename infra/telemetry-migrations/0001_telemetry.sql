-- Telemetry and alarms (spec TLM-04 to TLM-06), week 13. TimescaleDB 2.31 on PostgreSQL 18.
-- Written only by the API's telemetry ingest path (docs/SOFTWARE_ARCHITECT.md).

CREATE EXTENSION IF NOT EXISTS timescaledb;

-- One row per channel per decoded frame (narrow format: channels can be added in the
-- dictionary without a migration). Values are engineering units from the dictionary.
CREATE TABLE tm_samples (
  time timestamptz NOT NULL,
  spacecraft text NOT NULL,
  channel text NOT NULL,
  value double precision NOT NULL
);
SELECT create_hypertable('tm_samples', by_range('time', INTERVAL '1 day'));
CREATE INDEX tm_samples_channel ON tm_samples (spacecraft, channel, time DESC);
-- Raw samples are kept 14 days; the 1-minute aggregate below keeps the long view.
SELECT add_retention_policy('tm_samples', INTERVAL '14 days');

CREATE MATERIALIZED VIEW tm_1min WITH (timescaledb.continuous) AS
SELECT
  time_bucket(INTERVAL '1 minute', time) AS bucket,
  spacecraft,
  channel,
  avg(value) AS avg_value,
  min(value) AS min_value,
  max(value) AS max_value,
  count(*) AS samples
FROM tm_samples
GROUP BY bucket, spacecraft, channel
WITH NO DATA;
SELECT add_continuous_aggregate_policy(
  'tm_1min',
  start_offset => INTERVAL '3 hours',
  end_offset => INTERVAL '1 minute',
  schedule_interval => INTERVAL '1 minute'
);

-- Alarms: raised by a rule, cleared when it returns to normal, acknowledged by a person.
-- One open alarm per (spacecraft, channel, rule); its severity is the worst seen while open.
CREATE TABLE alarms (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  spacecraft text NOT NULL,
  channel text NOT NULL,
  rule text NOT NULL,
  severity text NOT NULL CHECK (severity IN ('yellow', 'red')),
  raised_at timestamptz NOT NULL,
  cleared_at timestamptz,
  acked_at timestamptz,
  value double precision,
  message text NOT NULL,
  CHECK (cleared_at IS NULL OR cleared_at >= raised_at)
);
CREATE UNIQUE INDEX alarms_one_open ON alarms (spacecraft, channel, rule) WHERE cleared_at IS NULL;
CREATE INDEX alarms_recent ON alarms (spacecraft, raised_at DESC);
