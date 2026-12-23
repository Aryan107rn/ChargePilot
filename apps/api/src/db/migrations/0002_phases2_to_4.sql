-- ChargePilot Phases 2-4 Schema: Trips, Monitoring, Recovery, Notifications & Analytics
DO $$ BEGIN CREATE TYPE trip_status AS ENUM ('PLANNED', 'ACTIVE', 'PAUSED', 'COMPLETED', 'CANCELLED', 'EMERGENCY'); EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN CREATE TYPE trip_stop_role AS ENUM ('PRIMARY', 'BACKUP', 'COMPLETED', 'SKIPPED', 'MISSED', 'REPLACED'); EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN CREATE TYPE trip_event_type AS ENUM ('TRIP_STARTED', 'TRIP_PAUSED', 'TRIP_RESUMED', 'TRIP_ENDED', 'GPS_FIX', 'SOC_UPDATED', 'STOP_ARRIVED', 'STOP_DEPARTED', 'STOP_MISSED', 'ROUTE_DEVIATED', 'RECOVERY_TRIGGERED', 'PLAN_UPDATED', 'EMERGENCY_MODE', 'OFFLINE_SYNC'); EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN CREATE TYPE notification_kind AS ENUM ('LOW_BATTERY', 'UPCOMING_STOP', 'CHARGE_REMINDER', 'MISSED_STOP', 'RESERVE_WARNING', 'STATION_UNAVAILABLE', 'ALT_STATION', 'ROUTE_DEVIATION', 'PLAN_RECALCULATED', 'ETA_UPDATED', 'CHARGE_COMPLETE', 'EMERGENCY'); EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN CREATE TYPE notification_severity AS ENUM ('INFO', 'WARNING', 'CRITICAL'); EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN CREATE TYPE session_outcome AS ENUM ('SUCCESS', 'INTERRUPTED', 'FAILED_START'); EXCEPTION WHEN duplicate_object THEN NULL; END $$;

CREATE TABLE IF NOT EXISTS trips (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID REFERENCES users(id) ON DELETE SET NULL,
  user_vehicle_id UUID REFERENCES user_vehicles(id) ON DELETE SET NULL,
  variant_id UUID NOT NULL REFERENCES vehicle_variants(id),
  status trip_status NOT NULL DEFAULT 'PLANNED',
  optimization_mode optimization_mode NOT NULL DEFAULT 'BALANCED',
  origin_label TEXT NOT NULL,
  origin_location GEOGRAPHY(Point, 4326) NOT NULL,
  destination_label TEXT NOT NULL,
  destination_location GEOGRAPHY(Point, 4326) NOT NULL,
  initial_soc_pct DOUBLE PRECISION NOT NULL CHECK (initial_soc_pct BETWEEN 0 AND 100),
  enroute_min_soc_pct DOUBLE PRECISION NOT NULL DEFAULT 12,
  destination_min_soc_pct DOUBLE PRECISION NOT NULL DEFAULT 18,
  cruising_speed_kmh DOUBLE PRECISION NOT NULL DEFAULT 90,
  ac_enabled BOOLEAN NOT NULL DEFAULT TRUE,
  route_polyline GEOGRAPHY(LineString, 4326),
  route_provider TEXT NOT NULL,
  total_distance_km DOUBLE PRECISION NOT NULL,
  est_drive_time_min DOUBLE PRECISION NOT NULL,
  est_charge_time_min DOUBLE PRECISION NOT NULL DEFAULT 0,
  est_total_cost_inr NUMERIC(10,2) NOT NULL DEFAULT 0,
  est_toll_cost_inr NUMERIC(10,2),
  est_energy_kwh DOUBLE PRECISION NOT NULL,
  est_arrival_soc_pct DOUBLE PRECISION NOT NULL,
  prediction_confidence confidence_level NOT NULL DEFAULT 'MEDIUM',
  plan_version INTEGER NOT NULL DEFAULT 1,
  started_at TIMESTAMPTZ,
  ended_at TIMESTAMPTZ,
  is_simulated BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS trips_user_idx ON trips(user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS trips_route_geo_idx ON trips USING GIST(route_polyline);

CREATE TABLE IF NOT EXISTS trip_waypoints (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  trip_id UUID NOT NULL REFERENCES trips(id) ON DELETE CASCADE,
  seq_order INTEGER NOT NULL,
  label TEXT NOT NULL,
  location GEOGRAPHY(Point, 4326) NOT NULL,
  UNIQUE (trip_id, seq_order)
);

CREATE TABLE IF NOT EXISTS trip_stops (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  trip_id UUID NOT NULL REFERENCES trips(id) ON DELETE CASCADE,
  plan_version INTEGER NOT NULL DEFAULT 1,
  stop_order INTEGER NOT NULL,
  station_id UUID REFERENCES charging_stations(id) ON DELETE SET NULL,
  station_external_id TEXT,
  station_name TEXT NOT NULL,
  backup_station_id UUID REFERENCES charging_stations(id) ON DELETE SET NULL,
  backup_station_name TEXT,
  role trip_stop_role NOT NULL DEFAULT 'PRIMARY',
  location GEOGRAPHY(Point, 4326) NOT NULL,
  distance_from_origin_km DOUBLE PRECISION NOT NULL,
  detour_distance_km DOUBLE PRECISION NOT NULL DEFAULT 0,
  detour_time_min DOUBLE PRECISION NOT NULL DEFAULT 0,
  predicted_arrival_soc_pct DOUBLE PRECISION NOT NULL,
  target_departure_soc_pct DOUBLE PRECISION NOT NULL,
  est_charge_energy_kwh DOUBLE PRECISION NOT NULL,
  est_charge_duration_min DOUBLE PRECISION NOT NULL,
  est_overhead_min DOUBLE PRECISION NOT NULL DEFAULT 7,
  est_cost_inr NUMERIC(10,2) NOT NULL DEFAULT 0,
  actual_arrival_soc_pct DOUBLE PRECISION,
  actual_departure_soc_pct DOUBLE PRECISION,
  reason_summary TEXT,
  UNIQUE (trip_id, plan_version, stop_order)
);
CREATE INDEX IF NOT EXISTS trip_stops_trip_idx ON trip_stops(trip_id, plan_version, stop_order);

CREATE TABLE IF NOT EXISTS trip_events (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  trip_id UUID NOT NULL REFERENCES trips(id) ON DELETE CASCADE,
  seq_no BIGINT NOT NULL,
  client_event_id UUID,
  event_type trip_event_type NOT NULL,
  location GEOGRAPHY(Point, 4326),
  speed_kmh DOUBLE PRECISION,
  heading_deg DOUBLE PRECISION,
  soc_pct DOUBLE PRECISION CHECK (soc_pct BETWEEN 0 AND 100),
  payload_json JSONB,
  recorded_at TIMESTAMPTZ NOT NULL,
  received_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (trip_id, seq_no)
);
CREATE UNIQUE INDEX IF NOT EXISTS trip_events_client_idem_idx
  ON trip_events(trip_id, client_event_id) WHERE client_event_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS trip_events_seq_idx ON trip_events(trip_id, seq_no DESC);
CREATE INDEX IF NOT EXISTS trip_events_geo_idx ON trip_events USING GIST(location);

CREATE TABLE IF NOT EXISTS charging_sessions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  trip_id UUID REFERENCES trips(id) ON DELETE SET NULL,
  trip_stop_id UUID REFERENCES trip_stops(id) ON DELETE SET NULL,
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  user_vehicle_id UUID REFERENCES user_vehicles(id) ON DELETE SET NULL,
  station_id UUID REFERENCES charging_stations(id) ON DELETE SET NULL,
  connector_id UUID REFERENCES charging_connectors(id) ON DELETE SET NULL,
  started_at TIMESTAMPTZ NOT NULL,
  ended_at TIMESTAMPTZ,
  start_soc_pct DOUBLE PRECISION,
  end_soc_pct DOUBLE PRECISION,
  energy_delivered_kwh DOUBLE PRECISION,
  avg_power_kw DOUBLE PRECISION,
  total_cost_inr NUMERIC(10,2),
  outcome session_outcome NOT NULL DEFAULT 'SUCCESS',
  notes TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS notifications (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  trip_id UUID REFERENCES trips(id) ON DELETE CASCADE,
  kind notification_kind NOT NULL,
  severity notification_severity NOT NULL DEFAULT 'INFO',
  dedup_key TEXT NOT NULL,
  title TEXT NOT NULL,
  body TEXT NOT NULL,
  metadata_json JSONB,
  channel TEXT NOT NULL DEFAULT 'IN_APP',
  read_at TIMESTAMPTZ,
  sent_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS notifications_user_unread_idx
  ON notifications(user_id, created_at DESC) WHERE read_at IS NULL;
CREATE INDEX IF NOT EXISTS notifications_dedup_idx ON notifications(user_id, dedup_key, created_at DESC);

CREATE TABLE IF NOT EXISTS push_subscriptions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  endpoint TEXT NOT NULL UNIQUE,
  p256dh_key TEXT NOT NULL,
  auth_key TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS journey_analytics (
  trip_id UUID PRIMARY KEY REFERENCES trips(id) ON DELETE CASCADE,
  actual_distance_km DOUBLE PRECISION NOT NULL,
  actual_energy_kwh DOUBLE PRECISION NOT NULL,
  predicted_energy_kwh DOUBLE PRECISION NOT NULL,
  actual_cost_inr NUMERIC(10,2) NOT NULL DEFAULT 0,
  predicted_cost_inr NUMERIC(10,2) NOT NULL DEFAULT 0,
  charging_session_count INTEGER NOT NULL DEFAULT 0,
  total_charge_time_min DOUBLE PRECISION NOT NULL DEFAULT 0,
  avg_wh_per_km DOUBLE PRECISION NOT NULL,
  predicted_vs_actual_error_pct DOUBLE PRECISION NOT NULL,
  efficiency_score DOUBLE PRECISION,
  computed_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS shared_location_links (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  trip_id UUID NOT NULL REFERENCES trips(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  token_hash TEXT NOT NULL UNIQUE,
  expires_at TIMESTAMPTZ NOT NULL,
  revoked_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
