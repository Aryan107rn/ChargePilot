-- ChargePilot Phase 1 — Foundation Schema (PostgreSQL 16 + PostGIS)
CREATE EXTENSION IF NOT EXISTS pgcrypto;
CREATE EXTENSION IF NOT EXISTS postgis;

-- Enums
DO $$ BEGIN CREATE TYPE user_role AS ENUM ('USER', 'MODERATOR', 'DATA_VERIFIER', 'ADMIN'); EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN CREATE TYPE optimization_mode AS ENUM ('FASTEST', 'CHEAPEST', 'BALANCED'); EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN CREATE TYPE confidence_level AS ENUM ('HIGH', 'MEDIUM', 'LOW', 'UNKNOWN'); EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN CREATE TYPE reliability_confidence AS ENUM ('HIGH', 'MEDIUM', 'LOW', 'INSUFFICIENT_DATA'); EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN CREATE TYPE verification_status AS ENUM ('PENDING', 'VERIFIED', 'REJECTED', 'OUTDATED'); EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN CREATE TYPE source_type AS ENUM ('OEM_OFFICIAL', 'OWNER_MANUAL', 'TEST_CYCLE_CERT', 'INDEPENDENT_TEST', 'CPO_FEED', 'OCPI', 'OSM', 'COMMUNITY', 'SIMULATED'); EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN CREATE TYPE body_type AS ENUM ('HATCHBACK', 'SEDAN', 'SUV', 'COMPACT_SUV', 'MPV'); EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN CREATE TYPE drivetrain AS ENUM ('FWD', 'RWD', 'AWD', 'UNKNOWN'); EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN CREATE TYPE battery_chemistry AS ENUM ('LFP', 'NMC', 'NCA', 'LI_ION_UNSPECIFIED', 'UNKNOWN'); EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN CREATE TYPE thermal_management AS ENUM ('LIQUID', 'AIR', 'UNKNOWN'); EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN CREATE TYPE range_type AS ENUM ('CERTIFIED', 'INDEPENDENT_REAL_WORLD', 'CITY_REAL_WORLD', 'HIGHWAY_REAL_WORLD', 'USER_OBSERVED'); EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN CREATE TYPE test_cycle AS ENUM ('MIDC_PART1', 'MIDC_FULL', 'ARAI', 'WLTP', 'C75', 'REAL_WORLD_HIGHWAY', 'REAL_WORLD_MIXED', 'NONE'); EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN CREATE TYPE current_type AS ENUM ('AC', 'DC'); EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN CREATE TYPE station_status AS ENUM ('AVAILABLE', 'OCCUPIED', 'UNAVAILABLE', 'MAINTENANCE', 'FAULTED', 'UNKNOWN'); EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN CREATE TYPE carriageway_direction AS ENUM ('EASTBOUND', 'WESTBOUND', 'BOTH', 'OFF_HIGHWAY', 'UNKNOWN'); EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN CREATE TYPE access_type AS ENUM ('PUBLIC', 'RESTRICTED', 'DEALERSHIP', 'HOTEL_GUEST'); EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN CREATE TYPE pricing_model AS ENUM ('PER_KWH', 'PER_MINUTE', 'FLAT_SESSION', 'FREE', 'UNKNOWN'); EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN CREATE TYPE report_type AS ENUM ('WORKING', 'OUTAGE', 'CONNECTOR_FAULT', 'WRONG_LOCATION', 'WRONG_PRICE', 'WRONG_HOURS', 'QUEUE_WAIT', 'ACCESS_BLOCKED'); EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN CREATE TYPE moderation_status AS ENUM ('PENDING', 'APPROVED', 'REJECTED'); EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN CREATE TYPE consumption_unit AS ENUM ('WH_PER_KM', 'KM_PER_KWH'); EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN CREATE TYPE location_kind AS ENUM ('HOME', 'WORK', 'FAVORITE', 'DESTINATION'); EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN CREATE TYPE battery_reading_source AS ENUM ('MANUAL', 'ESTIMATED', 'TELEMATICS'); EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- 1. Provenance & Governance
CREATE TABLE IF NOT EXISTS data_sources (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name TEXT NOT NULL UNIQUE,
  source_type source_type NOT NULL,
  base_url TEXT,
  license_notes TEXT,
  trust_tier INTEGER NOT NULL DEFAULT 3 CHECK (trust_tier BETWEEN 1 AND 5),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS users (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  email TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  full_name TEXT NOT NULL,
  phone TEXT,
  role user_role NOT NULL DEFAULT 'USER',
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS specification_verifications (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  entity_type TEXT NOT NULL,
  entity_id UUID NOT NULL,
  status verification_status NOT NULL DEFAULT 'PENDING',
  data_source_id UUID REFERENCES data_sources(id),
  source_url TEXT,
  verified_by UUID REFERENCES users(id),
  verified_at TIMESTAMPTZ,
  notes TEXT,
  confidence_level confidence_level NOT NULL DEFAULT 'UNKNOWN',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS audit_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  actor_user_id UUID REFERENCES users(id),
  action TEXT NOT NULL,
  entity_type TEXT NOT NULL,
  entity_id UUID,
  diff_json JSONB,
  ip_hash TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 2. Auth & User Preferences
CREATE TABLE IF NOT EXISTS refresh_tokens (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  family_id UUID NOT NULL,
  token_hash TEXT NOT NULL UNIQUE,
  expires_at TIMESTAMPTZ NOT NULL,
  revoked_at TIMESTAMPTZ,
  replaced_by_id UUID,
  user_agent TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS refresh_tokens_family_idx ON refresh_tokens(family_id);
CREATE INDEX IF NOT EXISTS refresh_tokens_user_idx ON refresh_tokens(user_id);

CREATE TABLE IF NOT EXISTS user_preferences (
  user_id UUID PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  default_min_enroute_soc_pct DOUBLE PRECISION NOT NULL DEFAULT 12 CHECK (default_min_enroute_soc_pct BETWEEN 5 AND 50),
  default_min_destination_soc_pct DOUBLE PRECISION NOT NULL DEFAULT 18 CHECK (default_min_destination_soc_pct BETWEEN 5 AND 60),
  default_optimization_mode optimization_mode NOT NULL DEFAULT 'BALANCED',
  speed_preference_kmh DOUBLE PRECISION NOT NULL DEFAULT 85 CHECK (speed_preference_kmh BETWEEN 40 AND 140),
  ac_default_on BOOLEAN NOT NULL DEFAULT TRUE,
  consumption_unit consumption_unit NOT NULL DEFAULT 'WH_PER_KM',
  low_battery_alert_pct DOUBLE PRECISION NOT NULL DEFAULT 20,
  upcoming_stop_alert_km DOUBLE PRECISION NOT NULL DEFAULT 25,
  push_enabled BOOLEAN NOT NULL DEFAULT FALSE,
  in_app_enabled BOOLEAN NOT NULL DEFAULT TRUE,
  preferred_network_ids UUID[] NOT NULL DEFAULT '{}',
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS user_saved_locations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  label TEXT NOT NULL,
  address TEXT NOT NULL,
  lat DOUBLE PRECISION NOT NULL,
  lng DOUBLE PRECISION NOT NULL,
  location GEOGRAPHY(Point, 4326) NOT NULL,
  kind location_kind NOT NULL DEFAULT 'FAVORITE',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS user_saved_locations_geo_idx ON user_saved_locations USING GIST(location);

CREATE TABLE IF NOT EXISTS emergency_contacts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  phone TEXT NOT NULL,
  relationship TEXT NOT NULL,
  notify_on_emergency BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 3. Vehicle Catalogue
CREATE TABLE IF NOT EXISTS manufacturers (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name TEXT NOT NULL UNIQUE,
  country TEXT NOT NULL DEFAULT 'India',
  website_url TEXT,
  rsa_phone TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS vehicles (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  manufacturer_id UUID NOT NULL REFERENCES manufacturers(id),
  name TEXT NOT NULL,
  body_type body_type NOT NULL,
  vehicle_class TEXT NOT NULL DEFAULT '4W_PASSENGER',
  market_region TEXT NOT NULL DEFAULT 'IN',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (manufacturer_id, name)
);

CREATE TABLE IF NOT EXISTS vehicle_model_years (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  vehicle_id UUID NOT NULL REFERENCES vehicles(id) ON DELETE CASCADE,
  model_year INTEGER NOT NULL,
  UNIQUE (vehicle_id, model_year)
);

CREATE TABLE IF NOT EXISTS vehicle_variants (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  vehicle_model_year_id UUID NOT NULL REFERENCES vehicle_model_years(id) ON DELETE CASCADE,
  variant_name TEXT NOT NULL,
  drivetrain drivetrain NOT NULL DEFAULT 'UNKNOWN',
  curb_weight_kg DOUBLE PRECISION,
  drag_coefficient_cd DOUBLE PRECISION,
  frontal_area_m2 DOUBLE PRECISION,
  nominal_wh_per_km DOUBLE PRECISION,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  verification_status verification_status NOT NULL DEFAULT 'PENDING',
  confidence_level confidence_level NOT NULL DEFAULT 'UNKNOWN',
  source_id UUID REFERENCES data_sources(id),
  source_url TEXT,
  verified_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (vehicle_model_year_id, variant_name)
);

CREATE TABLE IF NOT EXISTS battery_specifications (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  variant_id UUID NOT NULL UNIQUE REFERENCES vehicle_variants(id) ON DELETE CASCADE,
  chemistry battery_chemistry NOT NULL DEFAULT 'UNKNOWN',
  gross_capacity_kwh DOUBLE PRECISION,
  usable_capacity_kwh DOUBLE PRECISION,
  nominal_voltage_v DOUBLE PRECISION,
  thermal_management thermal_management NOT NULL DEFAULT 'UNKNOWN',
  source_id UUID REFERENCES data_sources(id),
  confidence_level confidence_level NOT NULL DEFAULT 'UNKNOWN',
  verified_at TIMESTAMPTZ
);

CREATE TABLE IF NOT EXISTS range_specifications (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  variant_id UUID NOT NULL REFERENCES vehicle_variants(id) ON DELETE CASCADE,
  range_type range_type NOT NULL,
  test_cycle test_cycle NOT NULL,
  range_km DOUBLE PRECISION NOT NULL CHECK (range_km > 0),
  conditions_note TEXT,
  source_id UUID REFERENCES data_sources(id),
  source_url TEXT,
  tested_at DATE,
  confidence_level confidence_level NOT NULL DEFAULT 'UNKNOWN'
);
CREATE INDEX IF NOT EXISTS range_specs_variant_idx ON range_specifications(variant_id);

CREATE TABLE IF NOT EXISTS charging_specifications (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  variant_id UUID NOT NULL UNIQUE REFERENCES vehicle_variants(id) ON DELETE CASCADE,
  supports_ac BOOLEAN NOT NULL DEFAULT TRUE,
  max_ac_power_kw DOUBLE PRECISION,
  supports_dc BOOLEAN NOT NULL DEFAULT FALSE,
  max_dc_power_kw DOUBLE PRECISION,
  onboard_charger_kw DOUBLE PRECISION,
  dc_10_to_80_minutes INTEGER,
  source_id UUID REFERENCES data_sources(id),
  confidence_level confidence_level NOT NULL DEFAULT 'UNKNOWN',
  verified_at TIMESTAMPTZ
);

CREATE TABLE IF NOT EXISTS vehicle_charging_curve_points (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  variant_id UUID NOT NULL REFERENCES vehicle_variants(id) ON DELETE CASCADE,
  charge_type current_type NOT NULL,
  soc_pct INTEGER NOT NULL CHECK (soc_pct BETWEEN 0 AND 100),
  max_power_kw DOUBLE PRECISION NOT NULL CHECK (max_power_kw > 0),
  source_id UUID REFERENCES data_sources(id),
  is_measured BOOLEAN NOT NULL DEFAULT FALSE,
  UNIQUE (variant_id, charge_type, soc_pct)
);

CREATE TABLE IF NOT EXISTS connector_types (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  code TEXT NOT NULL UNIQUE,
  current_type current_type NOT NULL,
  display_name TEXT NOT NULL,
  max_standard_kw DOUBLE PRECISION
);

CREATE TABLE IF NOT EXISTS vehicle_connectors (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  variant_id UUID NOT NULL REFERENCES vehicle_variants(id) ON DELETE CASCADE,
  connector_type_id UUID NOT NULL REFERENCES connector_types(id),
  max_power_kw DOUBLE PRECISION,
  is_primary BOOLEAN NOT NULL DEFAULT TRUE,
  UNIQUE (variant_id, connector_type_id)
);

CREATE TABLE IF NOT EXISTS user_vehicles (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  variant_id UUID NOT NULL REFERENCES vehicle_variants(id),
  nickname TEXT,
  registration_last4 TEXT,
  current_soc_pct DOUBLE PRECISION CHECK (current_soc_pct BETWEEN 0 AND 100),
  last_soc_updated_at TIMESTAMPTZ,
  battery_health_soh_pct DOUBLE PRECISION CHECK (battery_health_soh_pct BETWEEN 50 AND 100),
  calibrated_wh_per_km_factor DOUBLE PRECISION NOT NULL DEFAULT 1.0,
  calibration_sample_count INTEGER NOT NULL DEFAULT 0,
  is_default BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS user_vehicles_user_idx ON user_vehicles(user_id);

CREATE TABLE IF NOT EXISTS battery_readings (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_vehicle_id UUID NOT NULL REFERENCES user_vehicles(id) ON DELETE CASCADE,
  soc_pct DOUBLE PRECISION NOT NULL CHECK (soc_pct BETWEEN 0 AND 100),
  source battery_reading_source NOT NULL DEFAULT 'MANUAL',
  odometer_km DOUBLE PRECISION,
  location GEOGRAPHY(Point, 4326),
  confidence_level confidence_level NOT NULL DEFAULT 'MEDIUM',
  recorded_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 4. Charging Stations & Reliability
CREATE TABLE IF NOT EXISTS charging_networks (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name TEXT NOT NULL UNIQUE,
  code TEXT NOT NULL UNIQUE,
  country TEXT NOT NULL DEFAULT 'IN',
  ocpi_supported BOOLEAN NOT NULL DEFAULT FALSE,
  website_url TEXT,
  support_phone TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS charging_stations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  network_id UUID REFERENCES charging_networks(id),
  operator_name TEXT NOT NULL,
  external_id TEXT,
  source_id UUID NOT NULL REFERENCES data_sources(id),
  name TEXT NOT NULL,
  lat DOUBLE PRECISION NOT NULL,
  lng DOUBLE PRECISION NOT NULL,
  location GEOGRAPHY(Point, 4326) NOT NULL,
  address TEXT NOT NULL,
  city TEXT NOT NULL,
  state TEXT NOT NULL,
  highway_code TEXT,
  carriageway_direction carriageway_direction NOT NULL DEFAULT 'UNKNOWN',
  is_wayside_amenity BOOLEAN NOT NULL DEFAULT FALSE,
  toll_exit_required BOOLEAN NOT NULL DEFAULT FALSE,
  access_type access_type NOT NULL DEFAULT 'PUBLIC',
  operating_hours_text TEXT,
  is_24x7 BOOLEAN NOT NULL DEFAULT TRUE,
  current_status station_status NOT NULL DEFAULT 'UNKNOWN',
  last_status_at TIMESTAMPTZ,
  last_verified_at TIMESTAMPTZ,
  is_simulated BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (source_id, external_id)
);
CREATE INDEX IF NOT EXISTS charging_stations_geo_idx ON charging_stations USING GIST(location);
CREATE INDEX IF NOT EXISTS charging_stations_highway_dir_idx ON charging_stations(highway_code, carriageway_direction)
  WHERE current_status != 'MAINTENANCE';

CREATE TABLE IF NOT EXISTS charging_connectors (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  station_id UUID NOT NULL REFERENCES charging_stations(id) ON DELETE CASCADE,
  connector_type_id UUID NOT NULL REFERENCES connector_types(id),
  unit_code TEXT,
  shared_load_group TEXT,
  unit_max_power_kw DOUBLE PRECISION,
  connector_max_power_kw DOUBLE PRECISION,
  connector_count INTEGER NOT NULL DEFAULT 1 CHECK (connector_count >= 1),
  current_status station_status NOT NULL DEFAULT 'UNKNOWN',
  last_status_at TIMESTAMPTZ,
  external_evse_uid TEXT
);
CREATE INDEX IF NOT EXISTS charging_connectors_lookup_idx ON charging_connectors(station_id, connector_type_id, current_status);

CREATE TABLE IF NOT EXISTS charging_station_tariffs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  station_id UUID NOT NULL REFERENCES charging_stations(id) ON DELETE CASCADE,
  connector_type_id UUID REFERENCES connector_types(id),
  current_type current_type NOT NULL,
  pricing_model pricing_model NOT NULL DEFAULT 'UNKNOWN',
  price_per_kwh_inr NUMERIC(8,2),
  price_per_min_inr NUMERIC(8,2),
  session_fee_inr NUMERIC(8,2) NOT NULL DEFAULT 0,
  gst_included BOOLEAN NOT NULL DEFAULT TRUE,
  valid_from TIMESTAMPTZ,
  valid_until TIMESTAMPTZ,
  source_id UUID REFERENCES data_sources(id)
);

CREATE TABLE IF NOT EXISTS station_status_history (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  station_id UUID NOT NULL REFERENCES charging_stations(id) ON DELETE CASCADE,
  connector_id UUID REFERENCES charging_connectors(id) ON DELETE SET NULL,
  status station_status NOT NULL,
  source_id UUID REFERENCES data_sources(id),
  observed_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS station_status_history_idx ON station_status_history(station_id, observed_at DESC);

CREATE TABLE IF NOT EXISTS station_reports (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  station_id UUID NOT NULL REFERENCES charging_stations(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  report_type report_type NOT NULL,
  severity INTEGER NOT NULL DEFAULT 2 CHECK (severity BETWEEN 1 AND 3),
  comment TEXT,
  photo_url TEXT,
  moderation_status moderation_status NOT NULL DEFAULT 'PENDING',
  moderated_by UUID REFERENCES users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS station_reports_station_idx ON station_reports(station_id, created_at DESC);

CREATE TABLE IF NOT EXISTS station_reliability_snapshots (
  station_id UUID PRIMARY KEY REFERENCES charging_stations(id) ON DELETE CASCADE,
  score DOUBLE PRECISION CHECK (score BETWEEN 0 AND 100),
  confidence_level reliability_confidence NOT NULL DEFAULT 'INSUFFICIENT_DATA',
  observation_count INTEGER NOT NULL DEFAULT 0,
  successful_session_count INTEGER NOT NULL DEFAULT 0,
  outage_report_count INTEGER NOT NULL DEFAULT 0,
  avg_uptime_30d_pct DOUBLE PRECISION,
  data_freshness_hours DOUBLE PRECISION,
  computed_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS station_amenities (
  station_id UUID NOT NULL REFERENCES charging_stations(id) ON DELETE CASCADE,
  amenity_code TEXT NOT NULL,
  PRIMARY KEY (station_id, amenity_code)
);
