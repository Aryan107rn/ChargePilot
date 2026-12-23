import type { ConnectorCode, StationStatus } from '@chargepilot/shared';

export type StationFreshnessTier = 'OPERATOR_LIVE' | 'COMMUNITY' | 'STATIC' | 'UNVERIFIED';
export type DataConfidence = 'HIGH' | 'MEDIUM' | 'LOW' | 'UNKNOWN';
export type VehicleScope = 'CAR_OR_UNKNOWN' | 'TWO_WHEELER_ONLY' | 'MIXED';
export type UnifiedConnectorCode = ConnectorCode | 'LEV_AC';

export interface UnifiedConnector {
  connectorCode: UnifiedConnectorCode;
  rawType: string;
  currentType: 'AC' | 'DC';
  powerKw: number | null;
  count: number;
}

export interface SourceRecordProvenance {
  sourceName: string;
  sourceStationId: string;
  sourceLicense: string;
  attribution: string;
  trustTier: number; // 1 (highest, e.g. official operator/BEE) .. 5 (lowest)
  rawName: string | null;
  rawOperator: string | null;
  rawAddress: string | null;
  rawLat: number;
  rawLng: number;
  sourceUpdatedAt: string | null;
  sourceUrl: string | null;
}

export interface UnifiedStationRecord {
  id: string; // deterministic unified id e.g. `in_...`
  name: string;
  operatorName: string;
  networkName: string | null;
  fullAddress: string | null;
  state: string | null;
  district: string | null;
  city: string | null;
  postcode: string | null;
  lat: number;
  lng: number;
  connectors: UnifiedConnector[];
  connectorCodes: UnifiedConnectorCode[];
  currentTypes: Array<'AC' | 'DC'>;
  totalConnectors: number;
  acPoints: number | null;
  dcPoints: number | null;
  maxPowerKw: number | null;
  pricingText: string | null;
  pricePerKwhInr: number | null;
  operationalStatus: StationStatus;
  liveAvailability: 'AVAILABLE' | 'OCCUPIED' | 'UNAVAILABLE' | 'UNKNOWN';
  hasLiveStatus: boolean;
  openingHours: string | null;
  amenities: string[];
  contactPhone: string | null;
  sourceUrl: string | null;
  vehicleScope: VehicleScope;
  locationQuality: 'ok' | 'suspect';
  dataFreshnessTier: StationFreshnessTier;
  dataConfidence: DataConfidence;
  sourceNames: string[];
  sourceCount: number;
  sourceRecords: SourceRecordProvenance[];
  lastUpdatedAt: string | null;
  lastVerifiedAt: string | null;
}

export interface SourceIngestionResult {
  sourceName: string;
  license: string;
  attribution: string;
  status: 'OK' | 'UNAVAILABLE' | 'SKIPPED';
  recordsFetched: number;
  recordsAccepted: number;
  recordsRejected: number;
  notes: string;
  error: string | null;
  fetchedAt: string;
  records: UnifiedStationRecord[];
}

export interface IngestionSummaryReport {
  generatedAt: string;
  sources: Array<Omit<SourceIngestionResult, 'records'>>;
  totalRawAccepted: number;
  totalMergedDuplicates: number;
  totalUnifiedStations: number;
  carCompatibleStations: number;
  twoWheelerOnlyStations: number;
  multiSourceVerifiedStations: number;
  stationsWithKnownPower: number;
  stationsWithKnownPricing: number;
  statesCovered: number;
  operatorsCovered: number;
  sampleFreshnessNote: string;
}
