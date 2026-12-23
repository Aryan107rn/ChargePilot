import {
  bigint,
  boolean,
  customType,
  date,
  doublePrecision,
  integer,
  jsonb,
  numeric,
  pgEnum,
  pgTable,
  primaryKey,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';

/** Custom Drizzle type for PostGIS GEOGRAPHY(Point, 4326) stored as WKT/EWKT string or GeoJSON via SQL */
const geographyPoint = customType<{ data: string; driverData: string }>({
  dataType() {
    return 'geography(Point,4326)';
  },
});

export const userRoleEnum = pgEnum('user_role', ['USER', 'MODERATOR', 'DATA_VERIFIER', 'ADMIN']);
export const optimizationModeEnum = pgEnum('optimization_mode', ['FASTEST', 'CHEAPEST', 'BALANCED']);
export const confidenceLevelEnum = pgEnum('confidence_level', ['HIGH', 'MEDIUM', 'LOW', 'UNKNOWN']);
export const reliabilityConfidenceEnum = pgEnum('reliability_confidence', [
  'HIGH',
  'MEDIUM',
  'LOW',
  'INSUFFICIENT_DATA',
]);
export const verificationStatusEnum = pgEnum('verification_status', [
  'PENDING',
  'VERIFIED',
  'REJECTED',
  'OUTDATED',
]);
export const sourceTypeEnum = pgEnum('source_type', [
  'OEM_OFFICIAL',
  'OWNER_MANUAL',
  'TEST_CYCLE_CERT',
  'INDEPENDENT_TEST',
  'CPO_FEED',
  'OCPI',
  'OSM',
  'COMMUNITY',
  'SIMULATED',
]);
export const bodyTypeEnum = pgEnum('body_type', [
  'HATCHBACK',
  'SEDAN',
  'SUV',
  'COMPACT_SUV',
  'MPV',
]);
export const drivetrainEnum = pgEnum('drivetrain', ['FWD', 'RWD', 'AWD', 'UNKNOWN']);
export const batteryChemistryEnum = pgEnum('battery_chemistry', [
  'LFP',
  'NMC',
  'NCA',
  'LI_ION_UNSPECIFIED',
  'UNKNOWN',
]);
export const thermalManagementEnum = pgEnum('thermal_management', ['LIQUID', 'AIR', 'UNKNOWN']);
export const rangeTypeEnum = pgEnum('range_type', [
  'CERTIFIED',
  'INDEPENDENT_REAL_WORLD',
  'CITY_REAL_WORLD',
  'HIGHWAY_REAL_WORLD',
  'USER_OBSERVED',
]);
export const testCycleEnum = pgEnum('test_cycle', [
  'MIDC_PART1',
  'MIDC_FULL',
  'ARAI',
  'WLTP',
  'C75',
  'REAL_WORLD_HIGHWAY',
  'REAL_WORLD_MIXED',
  'NONE',
]);
export const currentTypeEnum = pgEnum('current_type', ['AC', 'DC']);
export const stationStatusEnum = pgEnum('station_status', [
  'AVAILABLE',
  'OCCUPIED',
  'UNAVAILABLE',
  'MAINTENANCE',
  'FAULTED',
  'UNKNOWN',
]);
export const carriagewayDirectionEnum = pgEnum('carriageway_direction', [
  'EASTBOUND',
  'WESTBOUND',
  'BOTH',
  'OFF_HIGHWAY',
  'UNKNOWN',
]);
export const accessTypeEnum = pgEnum('access_type', [
  'PUBLIC',
  'RESTRICTED',
  'DEALERSHIP',
  'HOTEL_GUEST',
]);
export const pricingModelEnum = pgEnum('pricing_model', [
  'PER_KWH',
  'PER_MINUTE',
  'FLAT_SESSION',
  'FREE',
  'UNKNOWN',
]);
export const reportTypeEnum = pgEnum('report_type', [
  'WORKING',
  'OUTAGE',
  'CONNECTOR_FAULT',
  'WRONG_LOCATION',
  'WRONG_PRICE',
  'WRONG_HOURS',
  'QUEUE_WAIT',
  'ACCESS_BLOCKED',
]);
export const moderationStatusEnum = pgEnum('moderation_status', ['PENDING', 'APPROVED', 'REJECTED']);
export const consumptionUnitEnum = pgEnum('consumption_unit', ['WH_PER_KM', 'KM_PER_KWH']);
export const locationKindEnum = pgEnum('location_kind', ['HOME', 'WORK', 'FAVORITE', 'DESTINATION']);
export const batteryReadingSourceEnum = pgEnum('battery_reading_source', [
  'MANUAL',
  'ESTIMATED',
  'TELEMATICS',
]);

/* -------------------- 1. Provenance & Governance -------------------- */

export const dataSources = pgTable('data_sources', {
  id: uuid('id').defaultRandom().primaryKey(),
  name: text('name').notNull().unique(),
  sourceType: sourceTypeEnum('source_type').notNull(),
  baseUrl: text('base_url'),
  licenseNotes: text('license_notes'),
  trustTier: integer('trust_tier').notNull().default(3),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
});

export const users = pgTable('users', {
  id: uuid('id').defaultRandom().primaryKey(),
  email: text('email').notNull().unique(),
  passwordHash: text('password_hash').notNull(),
  fullName: text('full_name').notNull(),
  phone: text('phone'),
  role: userRoleEnum('role').notNull().default('USER'),
  isActive: boolean('is_active').notNull().default(true),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
});

export const specificationVerifications = pgTable('specification_verifications', {
  id: uuid('id').defaultRandom().primaryKey(),
  entityType: text('entity_type').notNull(),
  entityId: uuid('entity_id').notNull(),
  status: verificationStatusEnum('status').notNull().default('PENDING'),
  dataSourceId: uuid('data_source_id').references(() => dataSources.id),
  sourceUrl: text('source_url'),
  verifiedBy: uuid('verified_by').references(() => users.id),
  verifiedAt: timestamp('verified_at', { withTimezone: true }),
  notes: text('notes'),
  confidenceLevel: confidenceLevelEnum('confidence_level').notNull().default('UNKNOWN'),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
});

export const auditLogs = pgTable('audit_logs', {
  id: uuid('id').defaultRandom().primaryKey(),
  actorUserId: uuid('actor_user_id').references(() => users.id),
  action: text('action').notNull(),
  entityType: text('entity_type').notNull(),
  entityId: uuid('entity_id'),
  diffJson: jsonb('diff_json'),
  ipHash: text('ip_hash'),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
});

/* -------------------- 2. Auth & User Preferences -------------------- */

export const refreshTokens = pgTable('refresh_tokens', {
  id: uuid('id').defaultRandom().primaryKey(),
  userId: uuid('user_id')
    .notNull()
    .references(() => users.id, { onDelete: 'cascade' }),
  familyId: uuid('family_id').notNull(),
  tokenHash: text('token_hash').notNull().unique(),
  expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
  revokedAt: timestamp('revoked_at', { withTimezone: true }),
  replacedById: uuid('replaced_by_id'),
  userAgent: text('user_agent'),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
});

export const userPreferences = pgTable('user_preferences', {
  userId: uuid('user_id')
    .primaryKey()
    .references(() => users.id, { onDelete: 'cascade' }),
  defaultMinEnrouteSocPct: doublePrecision('default_min_enroute_soc_pct').notNull().default(12),
  defaultMinDestinationSocPct: doublePrecision('default_min_destination_soc_pct')
    .notNull()
    .default(18),
  defaultOptimizationMode: optimizationModeEnum('default_optimization_mode')
    .notNull()
    .default('BALANCED'),
  speedPreferenceKmh: doublePrecision('speed_preference_kmh').notNull().default(85),
  acDefaultOn: boolean('ac_default_on').notNull().default(true),
  consumptionUnit: consumptionUnitEnum('consumption_unit').notNull().default('WH_PER_KM'),
  lowBatteryAlertPct: doublePrecision('low_battery_alert_pct').notNull().default(20),
  upcomingStopAlertKm: doublePrecision('upcoming_stop_alert_km').notNull().default(25),
  pushEnabled: boolean('push_enabled').notNull().default(false),
  inAppEnabled: boolean('in_app_enabled').notNull().default(true),
  preferredNetworkIds: uuid('preferred_network_ids').array().notNull().default([]),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
});

export const userSavedLocations = pgTable('user_saved_locations', {
  id: uuid('id').defaultRandom().primaryKey(),
  userId: uuid('user_id')
    .notNull()
    .references(() => users.id, { onDelete: 'cascade' }),
  label: text('label').notNull(),
  address: text('address').notNull(),
  lat: doublePrecision('lat').notNull(),
  lng: doublePrecision('lng').notNull(),
  location: geographyPoint('location').notNull(),
  kind: locationKindEnum('kind').notNull().default('FAVORITE'),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
});

export const emergencyContacts = pgTable('emergency_contacts', {
  id: uuid('id').defaultRandom().primaryKey(),
  userId: uuid('user_id')
    .notNull()
    .references(() => users.id, { onDelete: 'cascade' }),
  name: text('name').notNull(),
  phone: text('phone').notNull(),
  relationship: text('relationship').notNull(),
  notifyOnEmergency: boolean('notify_on_emergency').notNull().default(true),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
});

/* -------------------- 3. Normalized Vehicle Catalogue -------------------- */

export const manufacturers = pgTable('manufacturers', {
  id: uuid('id').defaultRandom().primaryKey(),
  name: text('name').notNull().unique(),
  country: text('country').notNull().default('India'),
  websiteUrl: text('website_url'),
  rsaPhone: text('rsa_phone'),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
});

export const vehicles = pgTable(
  'vehicles',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    manufacturerId: uuid('manufacturer_id')
      .notNull()
      .references(() => manufacturers.id),
    name: text('name').notNull(),
    bodyType: bodyTypeEnum('body_type').notNull(),
    vehicleClass: text('vehicle_class').notNull().default('4W_PASSENGER'),
    marketRegion: text('market_region').notNull().default('IN'),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [uniqueIndex('vehicles_mfg_name_idx').on(t.manufacturerId, t.name)],
);

export const vehicleModelYears = pgTable(
  'vehicle_model_years',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    vehicleId: uuid('vehicle_id')
      .notNull()
      .references(() => vehicles.id, { onDelete: 'cascade' }),
    modelYear: integer('model_year').notNull(),
  },
  (t) => [uniqueIndex('vehicle_model_years_uq').on(t.vehicleId, t.modelYear)],
);

export const vehicleVariants = pgTable(
  'vehicle_variants',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    vehicleModelYearId: uuid('vehicle_model_year_id')
      .notNull()
      .references(() => vehicleModelYears.id, { onDelete: 'cascade' }),
    variantName: text('variant_name').notNull(),
    drivetrain: drivetrainEnum('drivetrain').notNull().default('UNKNOWN'),
    curbWeightKg: doublePrecision('curb_weight_kg'),
    dragCoefficientCd: doublePrecision('drag_coefficient_cd'),
    frontalAreaM2: doublePrecision('frontal_area_m2'),
    nominalWhPerKm: doublePrecision('nominal_wh_per_km'),
    isActive: boolean('is_active').notNull().default(true),
    verificationStatus: verificationStatusEnum('verification_status').notNull().default('PENDING'),
    confidenceLevel: confidenceLevelEnum('confidence_level').notNull().default('UNKNOWN'),
    sourceId: uuid('source_id').references(() => dataSources.id),
    sourceUrl: text('source_url'),
    verifiedAt: timestamp('verified_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [uniqueIndex('vehicle_variants_my_name_uq').on(t.vehicleModelYearId, t.variantName)],
);

export const batterySpecifications = pgTable('battery_specifications', {
  id: uuid('id').defaultRandom().primaryKey(),
  variantId: uuid('variant_id')
    .notNull()
    .unique()
    .references(() => vehicleVariants.id, { onDelete: 'cascade' }),
  chemistry: batteryChemistryEnum('chemistry').notNull().default('UNKNOWN'),
  grossCapacityKwh: doublePrecision('gross_capacity_kwh'),
  usableCapacityKwh: doublePrecision('usable_capacity_kwh'),
  nominalVoltageV: doublePrecision('nominal_voltage_v'),
  thermalManagement: thermalManagementEnum('thermal_management').notNull().default('UNKNOWN'),
  sourceId: uuid('source_id').references(() => dataSources.id),
  confidenceLevel: confidenceLevelEnum('confidence_level').notNull().default('UNKNOWN'),
  verifiedAt: timestamp('verified_at', { withTimezone: true }),
});

export const rangeSpecifications = pgTable('range_specifications', {
  id: uuid('id').defaultRandom().primaryKey(),
  variantId: uuid('variant_id')
    .notNull()
    .references(() => vehicleVariants.id, { onDelete: 'cascade' }),
  rangeType: rangeTypeEnum('range_type').notNull(),
  testCycle: testCycleEnum('test_cycle').notNull(),
  rangeKm: doublePrecision('range_km').notNull(),
  conditionsNote: text('conditions_note'),
  sourceId: uuid('source_id').references(() => dataSources.id),
  sourceUrl: text('source_url'),
  testedAt: date('tested_at'),
  confidenceLevel: confidenceLevelEnum('confidence_level').notNull().default('UNKNOWN'),
});

export const chargingSpecifications = pgTable('charging_specifications', {
  id: uuid('id').defaultRandom().primaryKey(),
  variantId: uuid('variant_id')
    .notNull()
    .unique()
    .references(() => vehicleVariants.id, { onDelete: 'cascade' }),
  supportsAc: boolean('supports_ac').notNull().default(true),
  maxAcPowerKw: doublePrecision('max_ac_power_kw'),
  supportsDc: boolean('supports_dc').notNull().default(false),
  maxDcPowerKw: doublePrecision('max_dc_power_kw'),
  onboardChargerKw: doublePrecision('onboard_charger_kw'),
  dc10To80Minutes: integer('dc_10_to_80_minutes'),
  sourceId: uuid('source_id').references(() => dataSources.id),
  confidenceLevel: confidenceLevelEnum('confidence_level').notNull().default('UNKNOWN'),
  verifiedAt: timestamp('verified_at', { withTimezone: true }),
});

export const vehicleChargingCurvePoints = pgTable(
  'vehicle_charging_curve_points',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    variantId: uuid('variant_id')
      .notNull()
      .references(() => vehicleVariants.id, { onDelete: 'cascade' }),
    chargeType: currentTypeEnum('charge_type').notNull(),
    socPct: integer('soc_pct').notNull(),
    maxPowerKw: doublePrecision('max_power_kw').notNull(),
    sourceId: uuid('source_id').references(() => dataSources.id),
    isMeasured: boolean('is_measured').notNull().default(false),
  },
  (t) => [uniqueIndex('charging_curve_variant_type_soc_uq').on(t.variantId, t.chargeType, t.socPct)],
);

export const connectorTypes = pgTable('connector_types', {
  id: uuid('id').defaultRandom().primaryKey(),
  code: text('code').notNull().unique(),
  currentType: currentTypeEnum('current_type').notNull(),
  displayName: text('display_name').notNull(),
  maxStandardKw: doublePrecision('max_standard_kw'),
});

export const vehicleConnectors = pgTable(
  'vehicle_connectors',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    variantId: uuid('variant_id')
      .notNull()
      .references(() => vehicleVariants.id, { onDelete: 'cascade' }),
    connectorTypeId: uuid('connector_type_id')
      .notNull()
      .references(() => connectorTypes.id),
    maxPowerKw: doublePrecision('max_power_kw'),
    isPrimary: boolean('is_primary').notNull().default(true),
  },
  (t) => [uniqueIndex('vehicle_connectors_uq').on(t.variantId, t.connectorTypeId)],
);

export const userVehicles = pgTable('user_vehicles', {
  id: uuid('id').defaultRandom().primaryKey(),
  userId: uuid('user_id')
    .notNull()
    .references(() => users.id, { onDelete: 'cascade' }),
  variantId: uuid('variant_id')
    .notNull()
    .references(() => vehicleVariants.id),
  nickname: text('nickname'),
  registrationLast4: text('registration_last4'),
  currentSocPct: doublePrecision('current_soc_pct'),
  lastSocUpdatedAt: timestamp('last_soc_updated_at', { withTimezone: true }),
  batteryHealthSohPct: doublePrecision('battery_health_soh_pct'),
  calibratedWhPerKmFactor: doublePrecision('calibrated_wh_per_km_factor').notNull().default(1.0),
  calibrationSampleCount: integer('calibration_sample_count').notNull().default(0),
  isDefault: boolean('is_default').notNull().default(false),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
});

export const batteryReadings = pgTable('battery_readings', {
  id: uuid('id').defaultRandom().primaryKey(),
  userVehicleId: uuid('user_vehicle_id')
    .notNull()
    .references(() => userVehicles.id, { onDelete: 'cascade' }),
  socPct: doublePrecision('soc_pct').notNull(),
  source: batteryReadingSourceEnum('source').notNull().default('MANUAL'),
  odometerKm: doublePrecision('odometer_km'),
  location: geographyPoint('location'),
  confidenceLevel: confidenceLevelEnum('confidence_level').notNull().default('MEDIUM'),
  recordedAt: timestamp('recorded_at', { withTimezone: true }).defaultNow().notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
});

/* -------------------- 4. Charging Stations & Reliability -------------------- */

export const chargingNetworks = pgTable('charging_networks', {
  id: uuid('id').defaultRandom().primaryKey(),
  name: text('name').notNull().unique(),
  code: text('code').notNull().unique(),
  country: text('country').notNull().default('IN'),
  ocpiSupported: boolean('ocpi_supported').notNull().default(false),
  websiteUrl: text('website_url'),
  supportPhone: text('support_phone'),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
});

export const chargingStations = pgTable(
  'charging_stations',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    networkId: uuid('network_id').references(() => chargingNetworks.id),
    operatorName: text('operator_name').notNull(),
    externalId: text('external_id'),
    sourceId: uuid('source_id')
      .notNull()
      .references(() => dataSources.id),
    name: text('name').notNull(),
    lat: doublePrecision('lat').notNull(),
    lng: doublePrecision('lng').notNull(),
    location: geographyPoint('location').notNull(),
    address: text('address').notNull(),
    city: text('city').notNull(),
    state: text('state').notNull(),
    highwayCode: text('highway_code'),
    carriagewayDirection: carriagewayDirectionEnum('carriageway_direction')
      .notNull()
      .default('UNKNOWN'),
    isWaysideAmenity: boolean('is_wayside_amenity').notNull().default(false),
    tollExitRequired: boolean('toll_exit_required').notNull().default(false),
    accessType: accessTypeEnum('access_type').notNull().default('PUBLIC'),
    operatingHoursText: text('operating_hours_text'),
    is24x7: boolean('is_24x7').notNull().default(true),
    currentStatus: stationStatusEnum('current_status').notNull().default('UNKNOWN'),
    lastStatusAt: timestamp('last_status_at', { withTimezone: true }),
    lastVerifiedAt: timestamp('last_verified_at', { withTimezone: true }),
    isSimulated: boolean('is_simulated').notNull().default(false),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [uniqueIndex('charging_stations_source_ext_uq').on(t.sourceId, t.externalId)],
);

export const chargingConnectors = pgTable('charging_connectors', {
  id: uuid('id').defaultRandom().primaryKey(),
  stationId: uuid('station_id')
    .notNull()
    .references(() => chargingStations.id, { onDelete: 'cascade' }),
  connectorTypeId: uuid('connector_type_id')
    .notNull()
    .references(() => connectorTypes.id),
  unitCode: text('unit_code'),
  sharedLoadGroup: text('shared_load_group'),
  unitMaxPowerKw: doublePrecision('unit_max_power_kw'),
  connectorMaxPowerKw: doublePrecision('connector_max_power_kw'),
  connectorCount: integer('connector_count').notNull().default(1),
  currentStatus: stationStatusEnum('current_status').notNull().default('UNKNOWN'),
  lastStatusAt: timestamp('last_status_at', { withTimezone: true }),
  externalEvseUid: text('external_evse_uid'),
});

export const chargingStationTariffs = pgTable('charging_station_tariffs', {
  id: uuid('id').defaultRandom().primaryKey(),
  stationId: uuid('station_id')
    .notNull()
    .references(() => chargingStations.id, { onDelete: 'cascade' }),
  connectorTypeId: uuid('connector_type_id').references(() => connectorTypes.id),
  currentType: currentTypeEnum('current_type').notNull(),
  pricingModel: pricingModelEnum('pricing_model').notNull().default('UNKNOWN'),
  pricePerKwhInr: numeric('price_per_kwh_inr', { precision: 8, scale: 2 }),
  pricePerMinInr: numeric('price_per_min_inr', { precision: 8, scale: 2 }),
  sessionFeeInr: numeric('session_fee_inr', { precision: 8, scale: 2 }).notNull().default('0'),
  gstIncluded: boolean('gst_included').notNull().default(true),
  validFrom: timestamp('valid_from', { withTimezone: true }),
  validUntil: timestamp('valid_until', { withTimezone: true }),
  sourceId: uuid('source_id').references(() => dataSources.id),
});

export const stationStatusHistory = pgTable('station_status_history', {
  id: uuid('id').defaultRandom().primaryKey(),
  stationId: uuid('station_id')
    .notNull()
    .references(() => chargingStations.id, { onDelete: 'cascade' }),
  connectorId: uuid('connector_id').references(() => chargingConnectors.id, { onDelete: 'set null' }),
  status: stationStatusEnum('status').notNull(),
  sourceId: uuid('source_id').references(() => dataSources.id),
  observedAt: timestamp('observed_at', { withTimezone: true }).defaultNow().notNull(),
});

export const stationReports = pgTable('station_reports', {
  id: uuid('id').defaultRandom().primaryKey(),
  stationId: uuid('station_id')
    .notNull()
    .references(() => chargingStations.id, { onDelete: 'cascade' }),
  userId: uuid('user_id')
    .notNull()
    .references(() => users.id, { onDelete: 'cascade' }),
  reportType: reportTypeEnum('report_type').notNull(),
  severity: integer('severity').notNull().default(2),
  comment: text('comment'),
  photoUrl: text('photo_url'),
  moderationStatus: moderationStatusEnum('moderation_status').notNull().default('PENDING'),
  moderatedBy: uuid('moderated_by').references(() => users.id),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
});

export const stationReliabilitySnapshots = pgTable('station_reliability_snapshots', {
  stationId: uuid('station_id')
    .primaryKey()
    .references(() => chargingStations.id, { onDelete: 'cascade' }),
  score: doublePrecision('score'),
  confidenceLevel: reliabilityConfidenceEnum('confidence_level')
    .notNull()
    .default('INSUFFICIENT_DATA'),
  observationCount: integer('observation_count').notNull().default(0),
  successfulSessionCount: integer('successful_session_count').notNull().default(0),
  outageReportCount: integer('outage_report_count').notNull().default(0),
  avgUptime30dPct: doublePrecision('avg_uptime_30d_pct'),
  dataFreshnessHours: doublePrecision('data_freshness_hours'),
  computedAt: timestamp('computed_at', { withTimezone: true }).defaultNow().notNull(),
});

export const stationAmenities = pgTable(
  'station_amenities',
  {
    stationId: uuid('station_id')
      .notNull()
      .references(() => chargingStations.id, { onDelete: 'cascade' }),
    amenityCode: text('amenity_code').notNull(),
  },
  (t) => [primaryKey({ columns: [t.stationId, t.amenityCode] })],
);

// Keep reference to bigint unused-warning-safe for Phase 3 trip_events
export type _SchemaBigIntRef = typeof bigint;
