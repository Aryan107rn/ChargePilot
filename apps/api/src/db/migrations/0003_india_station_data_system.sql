-- ChargePilot India EV Charging Station Data System (PostgreSQL 16 + PostGIS)
-- Extends existing charging_stations schema without breaking Phase 1-4 migrations.
-- Note: ChargePilot uses Drizzle ORM + raw SQL for PostGIS geospatial operations.

-- Add enums for honest freshness tiering & ingestion runs
DO $$ BEGIN
  CREATE TYPE station_freshness_tier AS ENUM ('OPERATOR_LIVE', 'COMMUNITY', 'STATIC', 'UNVERIFIED');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TYPE ingestion_run_status AS ENUM ('RUNNING', 'COMPLETED', 'PARTIAL', 'FAILED');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- Extend charging_stations with normalized nationwide metadata & provenance fields
ALTER TABLE charging_stations
  ADD COLUMN IF NOT EXISTS district TEXT,
  ADD COLUMN IF NOT EXISTS postcode TEXT,
  ADD COLUMN IF NOT EXISTS pricing_text TEXT,
  ADD COLUMN IF NOT EXISTS contact_phone TEXT,
  ADD COLUMN IF NOT EXISTS source_url TEXT,
  ADD COLUMN IF NOT EXISTS amenities_json JSONB NOT NULL DEFAULT '[]'::jsonb,
  ADD COLUMN IF NOT EXISTS ac_points INTEGER,
  ADD COLUMN IF NOT EXISTS dc_points INTEGER,
  ADD COLUMN IF NOT EXISTS total_points INTEGER,
  ADD COLUMN IF NOT EXISTS has_live_status BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS data_freshness_tier station_freshness_tier NOT NULL DEFAULT 'STATIC',
  ADD COLUMN IF NOT EXISTS data_confidence confidence_level NOT NULL DEFAULT 'MEDIUM',
  ADD COLUMN IF NOT EXISTS source_count INTEGER NOT NULL DEFAULT 1,
  ADD COLUMN IF NOT EXISTS location_quality TEXT NOT NULL DEFAULT 'ok',
  ADD COLUMN IF NOT EXISTS vehicle_scope TEXT NOT NULL DEFAULT 'CAR_OR_UNKNOWN',
  ADD COLUMN IF NOT EXISTS unified_key TEXT;

CREATE UNIQUE INDEX IF NOT EXISTS charging_stations_unified_key_uq
  ON charging_stations(unified_key)
  WHERE unified_key IS NOT NULL;

CREATE INDEX IF NOT EXISTS charging_stations_city_state_idx
  ON charging_stations(LOWER(state), LOWER(city));

CREATE INDEX IF NOT EXISTS charging_stations_operator_idx
  ON charging_stations(LOWER(operator_name));

CREATE INDEX IF NOT EXISTS charging_stations_freshness_idx
  ON charging_stations(data_freshness_tier, data_confidence);

-- Preserve every raw source record contributing to each unified charging station
CREATE TABLE IF NOT EXISTS station_source_records (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  station_id UUID NOT NULL REFERENCES charging_stations(id) ON DELETE CASCADE,
  data_source_id UUID NOT NULL REFERENCES data_sources(id),
  source_name TEXT NOT NULL,
  source_station_id TEXT NOT NULL,
  raw_name TEXT,
  raw_operator TEXT,
  raw_address TEXT,
  raw_lat DOUBLE PRECISION,
  raw_lng DOUBLE PRECISION,
  raw_payload JSONB,
  source_license TEXT,
  source_updated_at TIMESTAMPTZ,
  ingested_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (source_name, source_station_id)
);

CREATE INDEX IF NOT EXISTS station_source_records_station_idx
  ON station_source_records(station_id);

-- Track every data ingestion / periodic synchronization run
CREATE TABLE IF NOT EXISTS ingestion_runs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  source_name TEXT NOT NULL,
  status ingestion_run_status NOT NULL DEFAULT 'RUNNING',
  records_fetched INTEGER NOT NULL DEFAULT 0,
  records_accepted INTEGER NOT NULL DEFAULT 0,
  records_rejected INTEGER NOT NULL DEFAULT 0,
  records_inserted INTEGER NOT NULL DEFAULT 0,
  records_updated INTEGER NOT NULL DEFAULT 0,
  records_merged INTEGER NOT NULL DEFAULT 0,
  error_message TEXT,
  metadata_json JSONB NOT NULL DEFAULT '{}'::jsonb,
  started_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  finished_at TIMESTAMPTZ
);

CREATE INDEX IF NOT EXISTS ingestion_runs_source_started_idx
  ON ingestion_runs(source_name, started_at DESC);
