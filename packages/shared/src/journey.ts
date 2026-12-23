import { z } from 'zod';
import { OPTIMIZATION_MODES, STATION_STATUSES } from './enums.js';

export const TRIP_STATUSES = [
  'PLANNED',
  'ACTIVE',
  'PAUSED',
  'COMPLETED',
  'CANCELLED',
  'EMERGENCY',
] as const;
export type TripStatus = (typeof TRIP_STATUSES)[number];

export const TRIP_EVENT_TYPES = [
  'TRIP_STARTED',
  'TRIP_PAUSED',
  'TRIP_RESUMED',
  'TRIP_ENDED',
  'GPS_FIX',
  'SOC_UPDATED',
  'STOP_ARRIVED',
  'STOP_DEPARTED',
  'STOP_MISSED',
  'ROUTE_DEVIATED',
  'RECOVERY_TRIGGERED',
  'PLAN_UPDATED',
  'EMERGENCY_MODE',
  'OFFLINE_SYNC',
] as const;
export type TripEventType = (typeof TRIP_EVENT_TYPES)[number];

export const NOTIFICATION_KINDS = [
  'LOW_BATTERY',
  'UPCOMING_STOP',
  'CHARGE_REMINDER',
  'MISSED_STOP',
  'RESERVE_WARNING',
  'STATION_UNAVAILABLE',
  'ALT_STATION',
  'ROUTE_DEVIATION',
  'PLAN_RECALCULATED',
  'ETA_UPDATED',
  'CHARGE_COMPLETE',
  'EMERGENCY',
] as const;
export type NotificationKind = (typeof NOTIFICATION_KINDS)[number];

export const NOTIFICATION_SEVERITIES = ['INFO', 'WARNING', 'CRITICAL'] as const;
export type NotificationSeverity = (typeof NOTIFICATION_SEVERITIES)[number];

export const RECOVERY_REASONS = [
  'MISSED_STOP',
  'STATION_UNAVAILABLE',
  'HIGH_CONSUMPTION',
  'ROUTE_DEVIATION',
  'MANUAL_REPLAN',
] as const;
export type RecoveryReason = (typeof RECOVERY_REASONS)[number];

export const latLngSchema = z.object({
  lat: z.number().min(6).max(38),
  lng: z.number().min(68).max(98),
  label: z.string().trim().max(160).optional(),
});
export type LatLngInput = z.infer<typeof latLngSchema>;

export const calculateRouteSchema = z.object({
  origin: latLngSchema,
  destination: latLngSchema,
  waypoints: z.array(latLngSchema).max(6).default([]),
  includeAlternatives: z.boolean().default(true),
});
export type CalculateRouteInput = z.infer<typeof calculateRouteSchema>;

export const planTripSchema = z.object({
  origin: latLngSchema,
  destination: latLngSchema,
  waypoints: z.array(latLngSchema).max(6).default([]),
  variantId: z.string().min(1),
  initialSocPct: z.number().min(5).max(100),
  enrouteMinSocPct: z.number().min(5).max(45).default(12),
  destinationMinSocPct: z.number().min(5).max(60).default(18),
  optimizationMode: z.enum(OPTIMIZATION_MODES).default('BALANCED'),
  stopPreference: z.enum(['OPTIMAL', 'FEWER', 'FEWEST']).default('OPTIMAL'),
  maxChargeLimitPct: z.number().min(50).max(100).default(100),
  minPowerKw: z.number().min(0).max(350).default(0),
  preferredNetworks: z.array(z.string().trim().max(80)).max(20).default([]),
  avoidedNetworks: z.array(z.string().trim().max(80)).max(20).default([]),
  forcedStationIds: z.array(z.string()).max(10).default([]),
  avoidTolls: z.boolean().default(false),
  avoidHighways: z.boolean().default(false),
  routeId: z.string().optional(),
  departureTimeIso: z.string().optional(),
  cruisingSpeedKmh: z.number().min(45).max(130).default(90),
  acOn: z.boolean().default(true),
  ambientTempC: z.number().min(-5).max(50).default(33),
  trafficFactor: z.number().min(1).max(1.5).default(1.05),
  headwindKmh: z.number().min(-50).max(50).default(0),
  rainIntensity: z.enum(['NONE', 'LIGHT', 'HEAVY']).default('NONE'),
  sohPct: z.number().min(50).max(100).optional(),
  blockedStationIds: z.array(z.string()).default([]),
  useLiveIndiaStations: z.boolean().default(false),
  includeReferenceHubs: z.boolean().default(false),
  saveTrip: z.boolean().default(false),
});
export type PlanTripInput = z.infer<typeof planTripSchema>;

export const simulateTripSchema = planTripSchema.extend({
  label: z.string().trim().max(80).default('What-If Scenario'),
});
export type SimulateTripInput = z.infer<typeof simulateTripSchema>;

export const tripEventInputSchema = z.object({
  clientEventId: z.string().uuid(),
  eventType: z.enum(TRIP_EVENT_TYPES),
  lat: z.number().min(-90).max(90).optional(),
  lng: z.number().min(-180).max(180).optional(),
  speedKmh: z.number().min(0).max(200).optional(),
  headingDeg: z.number().min(0).max(360).optional(),
  socPct: z.number().min(0).max(100).optional(),
  recordedAt: z.string().datetime(),
  payload: z.record(z.unknown()).optional(),
});
export type TripEventInput = z.infer<typeof tripEventInputSchema>;

export const recoveryRequestSchema = z.object({
  variantId: z.string().min(1),
  currentLocation: latLngSchema,
  destination: latLngSchema,
  currentSocPct: z.number().min(0).max(100),
  socLastUpdatedMinutesAgo: z.number().min(0).max(10080).default(0),
  enrouteMinSocPct: z.number().min(5).max(45).default(12),
  destinationMinSocPct: z.number().min(5).max(60).default(15),
  cruisingSpeedKmh: z.number().min(45).max(130).default(85),
  acOn: z.boolean().default(true),
  ambientTempC: z.number().min(-5).max(50).default(33),
  reason: z.enum(RECOVERY_REASONS),
  unavailableStationIds: z.array(z.string()).default([]),
});
export type RecoveryRequestInput = z.infer<typeof recoveryRequestSchema>;

export const bulkImportStationsSchema = z.object({
  dryRun: z.boolean().default(true),
  sourceName: z.string().trim().min(2).max(120).default('Bulk Admin Import'),
  sourceType: z.enum(['OSM', 'CPO_FEED', 'OCPI', 'COMMUNITY', 'SIMULATED']).default('COMMUNITY'),
  stations: z
    .array(
      z.object({
        externalId: z.string().trim().max(120).optional(),
        name: z.string().trim().min(2).max(180),
        operatorName: z.string().trim().min(1).max(120).default('Unknown operator'),
        lat: z.number().min(6).max(38),
        lng: z.number().min(68).max(98),
        address: z.string().trim().max(350).default('India'),
        city: z.string().trim().max(100).default('India'),
        state: z.string().trim().max(100).default('India'),
        connectorCode: z.enum(['CCS2', 'TYPE2_AC', 'GBT_DC', 'CHADEMO', 'IEC_60309_15A']).default('CCS2'),
        maxPowerKw: z.number().positive().max(500).nullable().optional(),
        connectorCount: z.number().int().min(1).max(30).default(1),
        pricePerKwhInr: z.number().min(0).max(200).nullable().optional(),
        currentStatus: z.enum(STATION_STATUSES).default('UNKNOWN'),
        isSimulated: z.boolean().default(false),
      }),
    )
    .min(1)
    .max(5000),
});
export type BulkImportStationsInput = z.infer<typeof bulkImportStationsSchema>;

/* -------------------- Shared DTOs -------------------- */

export interface ElevationSampleDTO {
  distanceKm: number;
  elevationM: number;
}

export const STOP_PREFERENCES = ['OPTIMAL', 'FEWER', 'FEWEST'] as const;
export type StopPreference = (typeof STOP_PREFERENCES)[number];

export interface AlternativeRouteStopPreviewDTO {
  stationId: string;
  stationName: string;
  operatorName: string;
  city: string;
  effectivePowerKw: number;
  predictedArrivalSocPct: number;
  targetDepartureSocPct: number;
  chargeDurationMin: number;
  estimatedCostInr?: number;
  lat?: number;
  lng?: number;
  connectorCode?: string;
  energyToChargeKwh?: number;
  pricing?: PlannedStopDTO['pricing'];
  isSimulated?: boolean;
}

export interface AlternativeRoutePlanSummaryDTO {
  routeId: string;
  label: string;
  distanceKm: number;
  durationMin: number;
  totalJourneyTimeMin: number;
  totalChargeTimeMin?: number;
  totalChargingCostInr?: number;
  totalEnergyKwh?: number;
  elevationGainM?: number;
  elevationLossM?: number;
  stopsCount: number;
  stops?: AlternativeRouteStopPreviewDTO[];
  feasible: boolean;
  predictedArrivalSocPct: number;
  conservativeArrivalSocPct?: number;
  deltaMinFromBest: number;
}

export interface RouteAlternativeDTO {
  id: string;
  label: string;
  provider: 'OSRM_OSM' | 'CORRIDOR_FIXTURE' | 'ESTIMATED_FALLBACK';
  coordinates: Array<[number, number]>; // [lng, lat]
  distanceKm: number;
  durationMin: number;
  legs?: Array<{ distanceKm: number; durationMin: number; snapDistanceM?: number }>;
  tollEstimateInr: number | null;
  tollIsApproximate: boolean;
  elevationGainM: number;
  elevationLossM: number;
  elevationProfile: ElevationSampleDTO[];
  warnings: string[];
}

export interface PlannedStopDTO {
  stopOrder: number;
  stationId: string;
  stationName: string;
  operatorName: string;
  city: string;
  lat: number;
  lng: number;
  distanceFromOriginKm: number;
  detourDistanceKm: number;
  detourTimeMin: number;
  predictedArrivalSocPct: number;
  conservativeArrivalSocPct: number;
  targetDepartureSocPct: number;
  energyToChargeKwh: number;
  effectivePowerKw: number;
  chargeDurationMin: number;
  overheadMin: number;
  estimatedCostInr: number;
  /** Absent on plans cached before station pricing was included. */
  pricing?: {
    rateInrPerKwh: number;
    sessionFeeInr: number;
    usedFallbackRate: boolean;
  };
  connectorCode: string;
  stationStatus: string;
  isSimulated: boolean;
  curveIsEstimated: boolean;
  lastSafeTurnoffKm: number;
  backupStation: {
    stationId: string;
    stationName: string;
    city: string;
    lat: number;
    lng: number;
    distanceFromOriginKm: number;
    predictedArrivalSocPct: number;
  } | null;
  reasons: string[];
}

export interface SocTrajectoryPointDTO {
  distanceKm: number;
  label: string;
  socPct: number;
  conservativeSocPct: number;
  event: 'START' | 'ARRIVE_CHARGE' | 'DEPART_CHARGE' | 'WAYPOINT' | 'DESTINATION';
}

export interface OptimizedPlanDTO {
  mode: (typeof OPTIMIZATION_MODES)[number];
  feasible: boolean;
  infeasibilityReason: string | null;
  route: RouteAlternativeDTO;
  stops: PlannedStopDTO[];
  totalDistanceKm: number;
  totalDriveTimeMin: number;
  totalChargeTimeMin: number;
  totalOverheadTimeMin: number;
  totalJourneyTimeMin: number;
  totalEnergyKwh: number;
  totalChargingCostInr: number;
  estimatedTollInr: number | null;
  predictedArrivalSocPct: number;
  conservativeArrivalSocPct: number;
  socTrajectory: SocTrajectoryPointDTO[];
  weatherSummary: {
    source: string;
    ambientTempC: number;
    rainIntensity: 'NONE' | 'LIGHT' | 'HEAVY';
    headwindKmh: number;
    isFallback: boolean;
  };
  warnings: string[];
  dataHonestyNote: string;
}

export interface RecoveryOptionDTO {
  optionId: string;
  rankLabel: string;
  strategy: (typeof OPTIMIZATION_MODES)[number] | 'ECO_RESCUE';
  recommendedSpeedKmh: number;
  acRecommended: boolean;
  reachableAboveReserve: boolean;
  plan: OptimizedPlanDTO;
  summary: string;
}

export interface RecoveryResponseDTO {
  reason: RecoveryReason;
  status: 'RECOVERY_AVAILABLE' | 'ECO_RESCUE_REQUIRED' | 'EMERGENCY_NO_STATION';
  reachableBudgetKm: number;
  conservativeReachableKm: number;
  staleSocWarning: boolean;
  options: RecoveryOptionDTO[];
  emergencyInfo: {
    nationalEmergency: string;
    highwayHelpline: string;
    oemRsaPhone: string | null;
    message: string;
  };
}

export interface TripSimulationDiffDTO {
  baseline: OptimizedPlanDTO;
  scenario: OptimizedPlanDTO;
  deltas: {
    journeyTimeMin: number;
    chargeTimeMin: number;
    stopsCount: number;
    chargingCostInr: number;
    energyKwh: number;
    arrivalSocPct: number;
  };
}

export interface NotificationDTO {
  id: string;
  tripId: string | null;
  kind: NotificationKind;
  severity: NotificationSeverity;
  title: string;
  body: string;
  dedupKey: string;
  readAt: string | null;
  createdAt: string;
}

export interface JourneyAnalyticsReportDTO {
  measurementsEstimated?: boolean;
  tripId: string;
  originLabel: string;
  destinationLabel: string;
  actualDistanceKm: number;
  predictedEnergyKwh: number;
  actualEnergyKwh: number;
  avgWhPerKm: number;
  predictedVsActualErrorPct: number;
  chargingSessionCount: number;
  totalChargeTimeMin: number;
  predictedCostInr: number;
  actualCostInr: number;
  efficiencyScore: number;
  updatedCalibrationFactor: number;
  completedAt: string;
}

export const INDIA_EMERGENCY_NUMBERS = {
  nationalEmergency: '112',
  nhaiHighwayHelpline: '1033',
} as const;

export const POPULAR_INDIA_CORRIDORS = [
  {
    id: 'nagpur-mumbai',
    label: 'Nagpur → Mumbai',
    subtitle: 'Samruddhi Mahamarg · ~790 km',
    origin: { lat: 21.1458, lng: 79.0882, label: 'Nagpur' },
    destination: { lat: 19.076, lng: 72.8777, label: 'Mumbai' },
  },
  {
    id: 'mumbai-pune',
    label: 'Mumbai → Pune',
    subtitle: 'Mumbai–Pune Expressway · ~150 km',
    origin: { lat: 19.076, lng: 72.8777, label: 'Mumbai' },
    destination: { lat: 18.5204, lng: 73.8567, label: 'Pune' },
  },
  {
    id: 'pune-nashik',
    label: 'Pune → Nashik',
    subtitle: 'NH-60 Corridor · ~210 km',
    origin: { lat: 18.5204, lng: 73.8567, label: 'Pune' },
    destination: { lat: 19.9975, lng: 73.7898, label: 'Nashik' },
  },
  {
    id: 'bengaluru-chennai',
    label: 'Bengaluru → Chennai',
    subtitle: 'NH-48 / Expressway · ~345 km',
    origin: { lat: 12.9716, lng: 77.5946, label: 'Bengaluru' },
    destination: { lat: 13.0827, lng: 80.2707, label: 'Chennai' },
  },
  {
    id: 'delhi-jaipur',
    label: 'Delhi → Jaipur',
    subtitle: 'NE-4 / NH-48 · ~275 km',
    origin: { lat: 28.6139, lng: 77.209, label: 'Delhi' },
    destination: { lat: 26.9124, lng: 75.7873, label: 'Jaipur' },
  },
  {
    id: 'hyderabad-vijayawada',
    label: 'Hyderabad → Vijayawada',
    subtitle: 'NH-65 Corridor · ~275 km',
    origin: { lat: 17.385, lng: 78.4867, label: 'Hyderabad' },
    destination: { lat: 16.5062, lng: 80.648, label: 'Vijayawada' },
  },
] as const;

/** Recompute the comparison whenever the charging strategy changes. */
export function summarizeRoutes(plans: OptimizedPlanDTO[]): AlternativeRoutePlanSummaryDTO[] {
  const best = Math.min(...plans.filter((p) => p.feasible).map((p) => p.totalJourneyTimeMin));
  return plans.map((p) => ({
    routeId: p.route.id,
    label: p.route.label,
    distanceKm: p.route.distanceKm,
    durationMin: p.route.durationMin,
    elevationGainM: p.route.elevationGainM,
    elevationLossM: p.route.elevationLossM,
    totalJourneyTimeMin: p.totalJourneyTimeMin,
    totalChargeTimeMin: p.totalChargeTimeMin,
    totalChargingCostInr: p.totalChargingCostInr,
    totalEnergyKwh: p.totalEnergyKwh,
    feasible: p.feasible,
    predictedArrivalSocPct: p.predictedArrivalSocPct,
    conservativeArrivalSocPct: p.conservativeArrivalSocPct,
    deltaMinFromBest: p.feasible ? p.totalJourneyTimeMin - best : 0,
    stopsCount: p.stops.length,
    stops: p.stops.map((st) => ({
      stationId: st.stationId,
      stationName: st.stationName,
      operatorName: st.operatorName,
      city: st.city,
      lat: st.lat,
      lng: st.lng,
      effectivePowerKw: st.effectivePowerKw,
      connectorCode: st.connectorCode,
      predictedArrivalSocPct: st.predictedArrivalSocPct,
      targetDepartureSocPct: st.targetDepartureSocPct,
      chargeDurationMin: st.chargeDurationMin,
      energyToChargeKwh: st.energyToChargeKwh,
      pricing: st.pricing,
      estimatedCostInr: st.estimatedCostInr,
      isSimulated: st.isSimulated,
    })),
  }));
}

export const missedReplanSchema = recoveryRequestSchema.omit({reason: true}).extend({
  missedStationId: z.string().min(1).max(256).optional(),
  originalCoordinates: z.array(z.tuple([z.number().min(-180).max(180), z.number().min(-90).max(90)])).min(2).max(100000),
  remainingWaypoints: z.array(latLngSchema).max(6).default([]),
  maxChargeLimitPct: z.number().min(50).max(100).default(100),
  sohPct: z.number().min(50).max(100).default(100),
  trafficFactor: z.number().min(1).max(1.5).default(1.05),
  headwindKmh: z.number().min(-50).max(50).default(0),
  rainIntensity: z.enum(['NONE', 'LIGHT', 'HEAVY']).default('NONE'),
});
export type MissedReplanInput = z.infer<typeof missedReplanSchema>;
export interface StationCheck {
  direction: 'AHEAD' | 'RETURN';
  name: string;
  distanceKm?: number;
  driveMin?: number;
  arrivalPct?: number;
  status: 'UNVERIFIED' | 'BELOW_RESERVE' | 'ONWARD_GAP' | 'REACHABLE';
  stop?: PlannedStopDTO;
}
export interface MissedReplan {
  verdict: 'DIRECT' | 'CONTINUE_FORWARD' | 'TURN_BACK' | 'NO_PLAN';
  checks: StationCheck[];
  plan: OptimizedPlanDTO | null;
  remainingWaypoints: LatLngInput[];
}
