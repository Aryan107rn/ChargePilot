import { z } from 'zod';
import {
  ACCESS_TYPES,
  AMENITY_CODES,
  BATTERY_CHEMISTRIES,
  BODY_TYPES,
  CARRIAGEWAY_DIRECTIONS,
  CONNECTOR_CODES,
  CONSUMPTION_UNITS,
  CURRENT_TYPES,
  DRIVETRAINS,
  LOCATION_KINDS,
  MODERATION_STATUSES,
  OPTIMIZATION_MODES,
  PRICING_MODELS,
  RANGE_TYPES,
  REPORT_TYPES,
  STATION_STATUSES,
  TEST_CYCLES,
  THERMAL_MANAGEMENT,
  VERIFICATION_STATUSES,
} from './enums.js';

export const uuidSchema = z.string().uuid();

export const registerSchema = z.object({
  email: z.string().trim().email().max(255),
  password: z
    .string()
    .min(8, 'Password must be at least 8 characters')
    .max(128, 'Password must be at most 128 characters'),
  fullName: z.string().trim().min(2).max(120),
  phone: z.string().trim().min(7).max(20).optional(),
});
export type RegisterInput = z.infer<typeof registerSchema>;

export const loginSchema = z.object({
  email: z.string().trim().email(),
  password: z.string().min(1),
});
export type LoginInput = z.infer<typeof loginSchema>;

export const updatePreferencesSchema = z.object({
  defaultMinEnrouteSocPct: z.number().min(5).max(50).optional(),
  defaultMinDestinationSocPct: z.number().min(5).max(60).optional(),
  defaultOptimizationMode: z.enum(OPTIMIZATION_MODES).optional(),
  speedPreferenceKmh: z.number().min(40).max(140).optional(),
  acDefaultOn: z.boolean().optional(),
  consumptionUnit: z.enum(CONSUMPTION_UNITS).optional(),
  lowBatteryAlertPct: z.number().min(5).max(40).optional(),
  upcomingStopAlertKm: z.number().min(5).max(100).optional(),
  pushEnabled: z.boolean().optional(),
  inAppEnabled: z.boolean().optional(),
  preferredNetworkIds: z.array(uuidSchema).max(20).optional(),
});
export type UpdatePreferencesInput = z.infer<typeof updatePreferencesSchema>;

export const createSavedLocationSchema = z.object({
  label: z.string().trim().min(1).max(80),
  address: z.string().trim().min(1).max(300),
  lat: z.number().min(-90).max(90),
  lng: z.number().min(-180).max(180),
  kind: z.enum(LOCATION_KINDS).default('FAVORITE'),
});
export type CreateSavedLocationInput = z.infer<typeof createSavedLocationSchema>;

export const createEmergencyContactSchema = z.object({
  name: z.string().trim().min(2).max(120),
  phone: z.string().trim().min(7).max(20),
  relationship: z.string().trim().min(1).max(60),
  notifyOnEmergency: z.boolean().default(true),
});
export type CreateEmergencyContactInput = z.infer<typeof createEmergencyContactSchema>;

export const vehicleQuerySchema = z.object({
  manufacturerId: uuidSchema.optional(),
  bodyType: z.enum(BODY_TYPES).optional(),
  q: z.string().trim().max(100).optional(),
  dcOnly: z
    .enum(['true', 'false'])
    .transform((v) => v === 'true')
    .optional(),
});
export type VehicleQueryInput = z.infer<typeof vehicleQuerySchema>;

export const addUserVehicleSchema = z.object({
  variantId: uuidSchema,
  nickname: z.string().trim().min(1).max(80).optional(),
  registrationLast4: z
    .string()
    .trim()
    .regex(/^[A-Za-z0-9]{4}$/, 'Provide exactly 4 characters')
    .optional(),
  currentSocPct: z.number().min(0).max(100).optional(),
  batteryHealthSohPct: z.number().min(50).max(100).optional(),
  isDefault: z.boolean().optional(),
});
export type AddUserVehicleInput = z.infer<typeof addUserVehicleSchema>;

export const updateUserVehicleSchema = z.object({
  nickname: z.string().trim().min(1).max(80).nullable().optional(),
  currentSocPct: z.number().min(0).max(100).optional(),
  batteryHealthSohPct: z.number().min(50).max(100).nullable().optional(),
  isDefault: z.boolean().optional(),
});
export type UpdateUserVehicleInput = z.infer<typeof updateUserVehicleSchema>;

export const createBatteryReadingSchema = z.object({
  socPct: z.number().min(0).max(100),
  odometerKm: z.number().min(0).max(2_000_000).optional(),
  lat: z.number().min(-90).max(90).optional(),
  lng: z.number().min(-180).max(180).optional(),
  recordedAt: z.string().datetime().optional(),
});
export type CreateBatteryReadingInput = z.infer<typeof createBatteryReadingSchema>;

export const rangePredictRequestSchema = z.object({
  variantId: z.union([uuidSchema, z.string().max(160).regex(/^(?:seed-[a-z0-9-]+|india-2026:ev-in-\d{3}(?::[a-z0-9-]+)?)$/)]),
  socPct: z.number().min(0).max(100),
  distanceKm: z.number().positive().max(2500).optional(),
  avgSpeedKmh: z.number().min(15).max(150).default(85),
  acOn: z.boolean().default(true),
  ambientTempC: z.number().min(-10).max(55).default(32),
  elevationGainM: z.number().min(0).max(8000).default(0),
  elevationLossM: z.number().min(0).max(8000).default(0),
  trafficFactor: z.number().min(1).max(1.5).default(1),
  headwindKmh: z.number().min(-60).max(60).default(0),
  payloadKg: z.number().min(0).max(600).default(150),
  rainIntensity: z.enum(['NONE', 'LIGHT', 'HEAVY']).default('NONE'),
  sohPct: z.number().min(50).max(100).optional(),
  calibrationFactor: z.number().min(0.75).max(1.35).optional(),
  drivingStyle: z.enum(['ECO', 'NORMAL', 'SPIRITED']).default('NORMAL'),
  socLastUpdatedMinutesAgo: z.number().min(0).max(10080).optional(),
});
export type RangePredictRequest = z.infer<typeof rangePredictRequestSchema>;

export const nearbyStationsQuerySchema = z.object({
  lat: z.coerce.number().min(-90).max(90),
  lng: z.coerce.number().min(-180).max(180),
  radiusKm: z.coerce.number().min(1).max(500).default(100),
  variantId: uuidSchema.optional(),
  connector: z.enum(CONNECTOR_CODES).optional(),
  currentType: z.enum(CURRENT_TYPES).optional(),
  minKw: z.coerce.number().min(0).max(500).optional(),
  maxPriceInr: z.coerce.number().min(0).max(200).optional(),
  networkId: uuidSchema.optional(),
  status: z.enum(STATION_STATUSES).optional(),
  includeUnknown: z
    .enum(['true', 'false'])
    .default('true')
    .transform((v) => v === 'true'),
  includeSimulated: z
    .enum(['true', 'false'])
    .default('true')
    .transform((v) => v === 'true'),
  limit: z.coerce.number().int().min(1).max(200).default(100),
});
export type NearbyStationsQuery = z.infer<typeof nearbyStationsQuerySchema>;

export const liveIndiaStationsQuerySchema = z.object({
  lat: z.coerce.number().min(6).max(38), // India geographic latitude bounds
  lng: z.coerce.number().min(68).max(98), // India geographic longitude bounds
  radiusKm: z.coerce.number().min(2).max(250).default(50),
  connector: z.enum(CONNECTOR_CODES).optional(),
  currentType: z.enum(CURRENT_TYPES).optional(),
  minKw: z.coerce.number().min(0).max(500).optional(),
  includeTwoWheelers: z
    .enum(['true', 'false'])
    .default('false')
    .transform((v) => v === 'true'),
  limit: z.coerce.number().int().min(1).max(300).default(200),
});
export type LiveIndiaStationsQuery = z.infer<typeof liveIndiaStationsQuerySchema>;

export const createStationReportSchema = z.object({
  reportType: z.enum(REPORT_TYPES),
  severity: z.number().int().min(1).max(3).default(2),
  comment: z.string().trim().max(1000).optional(),
});
export type CreateStationReportInput = z.infer<typeof createStationReportSchema>;

export const adminVerifyVariantSchema = z.object({
  status: z.enum(VERIFICATION_STATUSES),
  notes: z.string().trim().max(1000).optional(),
});
export type AdminVerifyVariantInput = z.infer<typeof adminVerifyVariantSchema>;

export const adminModerateReportSchema = z.object({
  moderationStatus: z.enum(MODERATION_STATUSES),
});
export type AdminModerateReportInput = z.infer<typeof adminModerateReportSchema>;

export const adminCreateStationSchema = z.object({
  name: z.string().trim().min(2).max(180),
  networkId: uuidSchema.optional(),
  operatorName: z.string().trim().min(1).max(120),
  lat: z.number().min(-90).max(90),
  lng: z.number().min(-180).max(180),
  address: z.string().trim().min(2).max(350),
  city: z.string().trim().min(1).max(100),
  state: z.string().trim().min(1).max(100),
  highwayCode: z.string().trim().max(60).optional(),
  carriagewayDirection: z.enum(CARRIAGEWAY_DIRECTIONS).default('UNKNOWN'),
  isWaysideAmenity: z.boolean().default(false),
  tollExitRequired: z.boolean().default(false),
  accessType: z.enum(ACCESS_TYPES).default('PUBLIC'),
  operatingHoursText: z.string().trim().max(120).optional(),
  is24x7: z.boolean().default(true),
  isSimulated: z.boolean().default(false),
  amenities: z.array(z.enum(AMENITY_CODES)).default([]),
  connectors: z
    .array(
      z.object({
        connectorCode: z.enum(CONNECTOR_CODES),
        unitMaxPowerKw: z.number().positive().max(500).nullable().optional(),
        connectorMaxPowerKw: z.number().positive().max(500).nullable().optional(),
        connectorCount: z.number().int().min(1).max(20).default(1),
      }),
    )
    .min(1),
  tariff: z
    .object({
      currentType: z.enum(CURRENT_TYPES),
      pricingModel: z.enum(PRICING_MODELS).default('UNKNOWN'),
      pricePerKwhInr: z.number().min(0).max(200).nullable().optional(),
      pricePerMinInr: z.number().min(0).max(100).nullable().optional(),
      sessionFeeInr: z.number().min(0).max(500).default(0),
      gstIncluded: z.boolean().default(true),
    })
    .optional(),
});
export type AdminCreateStationInput = z.infer<typeof adminCreateStationSchema>;

export const adminCreateVariantSchema = z.object({
  vehicleId: uuidSchema,
  modelYear: z.number().int().min(2015).max(2030),
  variantName: z.string().trim().min(1).max(120),
  drivetrain: z.enum(DRIVETRAINS).default('UNKNOWN'),
  curbWeightKg: z.number().positive().max(5000).nullable().optional(),
  dragCoefficientCd: z.number().min(0.15).max(0.8).nullable().optional(),
  frontalAreaM2: z.number().min(1.2).max(5.0).nullable().optional(),
  nominalWhPerKm: z.number().min(60).max(400).nullable().optional(),
  battery: z.object({
    chemistry: z.enum(BATTERY_CHEMISTRIES).default('UNKNOWN'),
    grossCapacityKwh: z.number().positive().max(250).nullable().optional(),
    usableCapacityKwh: z.number().positive().max(250).nullable().optional(),
    thermalManagement: z.enum(THERMAL_MANAGEMENT).default('UNKNOWN'),
  }),
  charging: z.object({
    supportsAc: z.boolean(),
    maxAcPowerKw: z.number().positive().max(50).nullable().optional(),
    supportsDc: z.boolean(),
    maxDcPowerKw: z.number().positive().max(500).nullable().optional(),
    dc10To80Minutes: z.number().positive().max(300).nullable().optional(),
  }),
  ranges: z
    .array(
      z.object({
        rangeType: z.enum(RANGE_TYPES),
        testCycle: z.enum(TEST_CYCLES),
        rangeKm: z.number().positive().max(2000),
        conditionsNote: z.string().max(300).optional(),
        sourceUrl: z.string().url().optional(),
      }),
    )
    .default([]),
  connectorCodes: z.array(z.enum(CONNECTOR_CODES)).min(1),
  sourceUrl: z.string().url(),
});
export type AdminCreateVariantInput = z.infer<typeof adminCreateVariantSchema>;
