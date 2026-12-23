import type {
  AccessType,
  AmenityCode,
  BatteryChemistry,
  BodyType,
  CarriagewayDirection,
  ConfidenceLevel,
  ConnectorCode,
  ConsumptionUnit,
  CurrentType,
  Drivetrain,
  LocationKind,
  ModerationStatus,
  OptimizationMode,
  PricingModel,
  RangeType,
  ReliabilityConfidenceLevel,
  ReportType,
  SourceType,
  StationStatus,
  TestCycle,
  ThermalManagement,
  UserRole,
  VerificationStatus,
} from './enums.js';

export interface ApiErrorBody {
  code: string;
  message: string;
  details?: unknown;
  requestId?: string;
}

export interface AuthUserDTO {
  id: string;
  email: string;
  fullName: string;
  phone: string | null;
  role: UserRole;
  createdAt: string;
}

export interface UserPreferencesDTO {
  defaultMinEnrouteSocPct: number;
  defaultMinDestinationSocPct: number;
  defaultOptimizationMode: OptimizationMode;
  speedPreferenceKmh: number;
  acDefaultOn: boolean;
  consumptionUnit: ConsumptionUnit;
  lowBatteryAlertPct: number;
  upcomingStopAlertKm: number;
  pushEnabled: boolean;
  inAppEnabled: boolean;
  preferredNetworkIds: string[];
}

export interface SavedLocationDTO {
  id: string;
  label: string;
  address: string;
  lat: number;
  lng: number;
  kind: LocationKind;
}

export interface EmergencyContactDTO {
  id: string;
  name: string;
  phone: string;
  relationship: string;
  notifyOnEmergency: boolean;
}

export interface ManufacturerDTO {
  id: string;
  name: string;
  country: string;
  websiteUrl: string | null;
  rsaPhone: string | null;
}

export interface RangeSpecDTO {
  id: string;
  rangeType: RangeType;
  testCycle: TestCycle;
  rangeKm: number;
  conditionsNote: string | null;
  sourceName: string | null;
  sourceUrl: string | null;
  confidenceLevel: ConfidenceLevel;
  testedAt: string | null;
}

export interface ChargingCurvePointDTO {
  chargeType: CurrentType;
  socPct: number;
  maxPowerKw: number;
  isMeasured: boolean;
}

export interface VehicleConnectorDTO {
  connectorCode: ConnectorCode;
  displayName: string;
  currentType: CurrentType;
  maxPowerKw: number | null;
  isPrimary: boolean;
}

export interface VehicleVariantSummaryDTO {
  variantId: string;
  vehicleId: string;
  manufacturerId: string;
  manufacturerName: string;
  modelName: string;
  modelYear: number;
  variantName: string;
  bodyType: BodyType;
  grossCapacityKwh: number | null;
  usableCapacityKwh: number | null;
  chemistry: BatteryChemistry;
  certifiedRangeKm: number | null;
  certifiedTestCycle: TestCycle | null;
  independentRealWorldRangeKm: number | null;
  supportsDc: boolean;
  maxDcPowerKw: number | null;
  maxAcPowerKw: number | null;
  connectorCodes: ConnectorCode[];
  verificationStatus: VerificationStatus;
  confidenceLevel: ConfidenceLevel;
}

export interface VehicleVariantDetailDTO extends VehicleVariantSummaryDTO {
  drivetrain: Drivetrain;
  curbWeightKg: number | null;
  dragCoefficientCd: number | null;
  frontalAreaM2: number | null;
  nominalWhPerKm: number | null;
  thermalManagement: ThermalManagement;
  supportsAc: boolean;
  onboardChargerKw: number | null;
  dc10To80Minutes: number | null;
  sourceName: string | null;
  sourceType: SourceType | null;
  sourceUrl: string | null;
  verifiedAt: string | null;
  ranges: RangeSpecDTO[];
  connectors: VehicleConnectorDTO[];
  chargingCurve: ChargingCurvePointDTO[];
}

export interface UserVehicleDTO {
  id: string;
  variantId: string;
  nickname: string | null;
  registrationLast4: string | null;
  currentSocPct: number | null;
  lastSocUpdatedAt: string | null;
  batteryHealthSohPct: number | null;
  calibratedWhPerKmFactor: number;
  calibrationSampleCount: number;
  isDefault: boolean;
  variant: VehicleVariantSummaryDTO;
}

export interface RangeFactorDTO {
  code: string;
  label: string;
  impactWhPerKm: number;
  impactPct: number;
  note: string;
}

export interface RangePredictionDTO {
  variantId: string;
  socPct: number;
  usableCapacityKwh: number;
  capacityBasis: 'USABLE_VERIFIED' | 'GROSS_DERATED_ESTIMATE';
  availableEnergyKwh: number;
  predictedWhPerKm: number;
  predictedKmPerKwh: number;
  estimatedRangeMidKm: number;
  estimatedRangeMinKm: number;
  estimatedRangeMaxKm: number;
  distanceEvaluatedKm: number | null;
  estimatedEnergyForDistanceKwh: number | null;
  predictedArrivalSocMidPct: number | null;
  predictedArrivalSocMinPct: number | null;
  predictedArrivalSocMaxPct: number | null;
  confidenceLevel: ConfidenceLevel;
  calibrationApplied: boolean;
  assumptions: string[];
  disclaimer: string;
  factors: RangeFactorDTO[];
}

export interface StationConnectorDTO {
  id: string;
  connectorCode: ConnectorCode;
  displayName: string;
  currentType: CurrentType;
  unitCode: string | null;
  unitMaxPowerKw: number | null;
  connectorMaxPowerKw: number | null;
  connectorCount: number;
  currentStatus: StationStatus;
  lastStatusAt: string | null;
}

export interface StationTariffDTO {
  id: string;
  currentType: CurrentType;
  pricingModel: PricingModel;
  pricePerKwhInr: number | null;
  pricePerMinInr: number | null;
  sessionFeeInr: number;
  gstIncluded: boolean;
}

export interface StationReliabilityDTO {
  score: number | null;
  confidenceLevel: ReliabilityConfidenceLevel;
  observationCount: number;
  outageReportCount: number;
  avgUptime30dPct: number | null;
  dataFreshnessHours: number | null;
  computedAt: string | null;
}

export interface StationReportDTO {
  id: string;
  stationId: string;
  reportType: ReportType;
  severity: number;
  comment: string | null;
  moderationStatus: ModerationStatus;
  createdAt: string;
  reporterName: string;
}

export interface ChargingStationSummaryDTO {
  id: string;
  name: string;
  operatorName: string;
  networkId: string | null;
  networkName: string | null;
  networkCode: string | null;
  lat: number;
  lng: number;
  address: string;
  city: string;
  state: string;
  highwayCode: string | null;
  carriagewayDirection: CarriagewayDirection;
  isWaysideAmenity: boolean;
  tollExitRequired: boolean;
  accessType: AccessType;
  is24x7: boolean;
  operatingHoursText: string | null;
  currentStatus: StationStatus;
  lastStatusAt: string | null;
  lastVerifiedAt: string | null;
  isSimulated: boolean;
  distanceKm: number | null;
  maxPowerKw: number | null;
  primaryCurrentTypes: CurrentType[];
  connectorCodes: ConnectorCode[];
  lowestPricePerKwhInr: number | null;
  reliability: StationReliabilityDTO;
  amenities: AmenityCode[];
  sourceName: string | null;
  sourceType: SourceType | null;
}

export interface ChargingStationDetailDTO extends ChargingStationSummaryDTO {
  connectors: StationConnectorDTO[];
  tariffs: StationTariffDTO[];
  recentReports: StationReportDTO[];
}
