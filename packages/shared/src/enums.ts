export const USER_ROLES = ['USER', 'MODERATOR', 'DATA_VERIFIER', 'ADMIN'] as const;
export type UserRole = (typeof USER_ROLES)[number];

export const OPTIMIZATION_MODES = ['FASTEST', 'CHEAPEST', 'BALANCED'] as const;
export type OptimizationMode = (typeof OPTIMIZATION_MODES)[number];

export const CONFIDENCE_LEVELS = ['HIGH', 'MEDIUM', 'LOW', 'UNKNOWN'] as const;
export type ConfidenceLevel = (typeof CONFIDENCE_LEVELS)[number];

export const RELIABILITY_CONFIDENCE_LEVELS = [
  'HIGH',
  'MEDIUM',
  'LOW',
  'INSUFFICIENT_DATA',
] as const;
export type ReliabilityConfidenceLevel = (typeof RELIABILITY_CONFIDENCE_LEVELS)[number];

export const VERIFICATION_STATUSES = ['PENDING', 'VERIFIED', 'REJECTED', 'OUTDATED'] as const;
export type VerificationStatus = (typeof VERIFICATION_STATUSES)[number];

export const SOURCE_TYPES = [
  'OEM_OFFICIAL',
  'OWNER_MANUAL',
  'TEST_CYCLE_CERT',
  'INDEPENDENT_TEST',
  'CPO_FEED',
  'OCPI',
  'OSM',
  'COMMUNITY',
  'SIMULATED',
] as const;
export type SourceType = (typeof SOURCE_TYPES)[number];

export const BODY_TYPES = ['HATCHBACK', 'SEDAN', 'SUV', 'COMPACT_SUV', 'MPV'] as const;
export type BodyType = (typeof BODY_TYPES)[number];

export const DRIVETRAINS = ['FWD', 'RWD', 'AWD', 'UNKNOWN'] as const;
export type Drivetrain = (typeof DRIVETRAINS)[number];

export const BATTERY_CHEMISTRIES = ['LFP', 'NMC', 'NCA', 'LI_ION_UNSPECIFIED', 'UNKNOWN'] as const;
export type BatteryChemistry = (typeof BATTERY_CHEMISTRIES)[number];

export const THERMAL_MANAGEMENT = ['LIQUID', 'AIR', 'UNKNOWN'] as const;
export type ThermalManagement = (typeof THERMAL_MANAGEMENT)[number];

export const RANGE_TYPES = [
  'CERTIFIED',
  'INDEPENDENT_REAL_WORLD',
  'CITY_REAL_WORLD',
  'HIGHWAY_REAL_WORLD',
  'USER_OBSERVED',
] as const;
export type RangeType = (typeof RANGE_TYPES)[number];

export const TEST_CYCLES = [
  'MIDC_PART1',
  'MIDC_FULL',
  'ARAI',
  'WLTP',
  'C75',
  'REAL_WORLD_HIGHWAY',
  'REAL_WORLD_MIXED',
  'NONE',
] as const;
export type TestCycle = (typeof TEST_CYCLES)[number];

export const CONNECTOR_CODES = [
  'CCS2',
  'TYPE2_AC',
  'GBT_DC',
  'CHADEMO',
  'IEC_60309_15A',
  'BHARAT_AC001',
  'BHARAT_DC001',
] as const;
export type ConnectorCode = (typeof CONNECTOR_CODES)[number];

export const CURRENT_TYPES = ['AC', 'DC'] as const;
export type CurrentType = (typeof CURRENT_TYPES)[number];

export const STATION_STATUSES = [
  'AVAILABLE',
  'OCCUPIED',
  'UNAVAILABLE',
  'MAINTENANCE',
  'FAULTED',
  'UNKNOWN',
] as const;
export type StationStatus = (typeof STATION_STATUSES)[number];

export const CARRIAGEWAY_DIRECTIONS = [
  'EASTBOUND',
  'WESTBOUND',
  'BOTH',
  'OFF_HIGHWAY',
  'UNKNOWN',
] as const;
export type CarriagewayDirection = (typeof CARRIAGEWAY_DIRECTIONS)[number];

export const ACCESS_TYPES = ['PUBLIC', 'RESTRICTED', 'DEALERSHIP', 'HOTEL_GUEST'] as const;
export type AccessType = (typeof ACCESS_TYPES)[number];

export const PRICING_MODELS = [
  'PER_KWH',
  'PER_MINUTE',
  'FLAT_SESSION',
  'FREE',
  'UNKNOWN',
] as const;
export type PricingModel = (typeof PRICING_MODELS)[number];

export const REPORT_TYPES = [
  'WORKING',
  'OUTAGE',
  'CONNECTOR_FAULT',
  'WRONG_LOCATION',
  'WRONG_PRICE',
  'WRONG_HOURS',
  'QUEUE_WAIT',
  'ACCESS_BLOCKED',
] as const;
export type ReportType = (typeof REPORT_TYPES)[number];

export const MODERATION_STATUSES = ['PENDING', 'APPROVED', 'REJECTED'] as const;
export type ModerationStatus = (typeof MODERATION_STATUSES)[number];

export const CONSUMPTION_UNITS = ['WH_PER_KM', 'KM_PER_KWH'] as const;
export type ConsumptionUnit = (typeof CONSUMPTION_UNITS)[number];

export const LOCATION_KINDS = ['HOME', 'WORK', 'FAVORITE', 'DESTINATION'] as const;
export type LocationKind = (typeof LOCATION_KINDS)[number];

export const AMENITY_CODES = [
  'RESTROOM',
  'FOOD',
  'CAFE',
  'SHELTER',
  'PARKING',
  'WIFI',
  'LIGHTING',
  'SECURITY',
  'HOTEL',
  'FUEL_PUMP',
] as const;
export type AmenityCode = (typeof AMENITY_CODES)[number];

export const BATTERY_READING_SOURCES = ['MANUAL', 'ESTIMATED', 'TELEMATICS'] as const;
export type BatteryReadingSource = (typeof BATTERY_READING_SOURCES)[number];

/** Initial Phase 1 corridor anchor points (Nagpur -> Mumbai) */
export const NAGPUR_MUMBAI_CORRIDOR_BOUNDS = {
  nagpur: { lat: 21.1458, lng: 79.0882, label: 'Nagpur' },
  mumbai: { lat: 19.076, lng: 72.8777, label: 'Mumbai' },
  center: { lat: 20.12, lng: 75.85 },
} as const;
