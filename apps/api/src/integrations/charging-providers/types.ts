import type {
  ChargingStationSummaryDTO,
  ConnectorCode,
  CurrentType,
  SourceType,
} from '@chargepilot/shared';

export interface StationAreaQuery {
  lat: number;
  lng: number;
  radiusKm: number;
  maxResults?: number;
}

export interface ExternalConnectorRecord {
  connectorCode: ConnectorCode;
  displayName: string;
  currentType: CurrentType;
  maxPowerKw: number | null;
  count: number;
}

export interface ExternalStationRecord {
  externalId: string;
  providerCode: 'OSM_OVERPASS' | 'OPEN_CHARGE_MAP';
  sourceName: string;
  sourceType: SourceType;
  attribution: string;
  name: string;
  operatorName: string;
  lat: number;
  lng: number;
  address: string;
  city: string;
  state: string;
  accessType: 'PUBLIC' | 'RESTRICTED' | 'DEALERSHIP' | 'HOTEL_GUEST';
  is24x7: boolean;
  operatingHoursText: string | null;
  connectors: ExternalConnectorRecord[];
  priceText: string | null;
  pricePerKwhInr: number | null;
  /** Strictly true only if the upstream feed reports live operational/availability state */
  hasLiveStatus: boolean;
  currentStatus: ChargingStationSummaryDTO['currentStatus'];
  lastUpdatedAt: string | null;
  vehicleScope: 'CAR_OR_UNKNOWN' | 'TWO_WHEELER_ONLY';
}

export interface ProviderFetchResult {
  providerCode: 'OSM_OVERPASS' | 'OPEN_CHARGE_MAP';
  sourceName: string;
  attribution: string;
  stations: ExternalStationRecord[];
  fetchedAt: string;
  fromCache: boolean;
  error?: string;
}

export interface ChargingStationProvider {
  readonly code: 'OSM_OVERPASS' | 'OPEN_CHARGE_MAP';
  readonly name: string;
  readonly attribution: string;
  isConfigured(): boolean;
  fetchByArea(query: StationAreaQuery): Promise<ProviderFetchResult>;
}
