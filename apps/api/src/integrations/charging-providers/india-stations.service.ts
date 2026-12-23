import type {
  ChargingStationSummaryDTO,
  ConnectorCode,
  CurrentType,
} from '@chargepilot/shared';
import { ensureUnifiedStationsLoaded, findNearbyUnified } from '../india-dataset/store.js';
import { loadLocalOcmStations } from './local-ocm-cache.js';
import { OpenChargeMapProvider } from './open-charge-map.adapter.js';
import { OsmOverpassProvider } from './osm-overpass.adapter.js';
import { haversineKm } from './resilient-fetch.js';
import type {
  ChargingStationProvider,
  ExternalStationRecord,
  ProviderFetchResult,
  StationAreaQuery,
} from './types.js';

export interface LiveIndiaSearchOptions extends StationAreaQuery {
  connector?: ConnectorCode;
  currentType?: CurrentType;
  minKw?: number;
  includeTwoWheelers?: boolean;
  limit?: number;
}

export interface LiveIndiaSearchResponse {
  stations: ChargingStationSummaryDTO[];
  total: number;
  providers: Array<{
    code: string;
    name: string;
    configured: boolean;
    count: number;
    fromCache: boolean;
    attribution: string;
    error?: string;
  }>;
  fetchedAt: string;
  notice: string;
}

function richnessScore(s: ExternalStationRecord): number {
  let score = s.connectors.length * 3;
  if (s.connectors.some((c) => c.maxPowerKw !== null)) score += 4;
  if (s.operatorName && !s.operatorName.toLowerCase().includes('unknown')) score += 2;
  if (s.pricePerKwhInr !== null) score += 2;
  if (s.providerCode === 'OPEN_CHARGE_MAP') score += 1;
  return score;
}

/** Deduplicates records within ~80 m while keeping whichever source has richer metadata. */
export function deduplicateExternalStations(
  records: ExternalStationRecord[],
): ExternalStationRecord[] {
  const kept: ExternalStationRecord[] = [];
  for (const candidate of records) {
    const existingIdx = kept.findIndex(
      (k) => haversineKm(k.lat, k.lng, candidate.lat, candidate.lng) < 0.08,
    );
    if (existingIdx === -1) {
      kept.push(candidate);
      continue;
    }
    const existing = kept[existingIdx]!;
    if (richnessScore(candidate) > richnessScore(existing)) {
      kept[existingIdx] = candidate;
    }
  }
  return kept;
}

function toSummaryDto(
  record: ExternalStationRecord,
  originLat: number,
  originLng: number,
): ChargingStationSummaryDTO {
  const connectorCodes = Array.from(new Set(record.connectors.map((c) => c.connectorCode)));
  const primaryCurrentTypes = Array.from(new Set(record.connectors.map((c) => c.currentType)));
  const maxPowerKw = record.connectors.reduce<number | null>((acc, c) => {
    if (c.maxPowerKw === null) return acc;
    return acc === null ? c.maxPowerKw : Math.max(acc, c.maxPowerKw);
  }, null);

  return {
    id: record.externalId,
    name: record.name,
    operatorName: record.operatorName,
    networkId: null,
    networkName: record.operatorName,
    networkCode: record.providerCode,
    lat: record.lat,
    lng: record.lng,
    address: record.address,
    city: record.city,
    state: record.state,
    highwayCode: null,
    carriagewayDirection: 'UNKNOWN',
    isWaysideAmenity: false,
    tollExitRequired: false,
    accessType: record.accessType,
    is24x7: record.is24x7,
    operatingHoursText: record.operatingHoursText,
    currentStatus: record.currentStatus,
    lastStatusAt: record.lastUpdatedAt,
    lastVerifiedAt: record.lastUpdatedAt,
    isSimulated: false,
    distanceKm: Math.round(haversineKm(originLat, originLng, record.lat, record.lng) * 10) / 10,
    maxPowerKw,
    primaryCurrentTypes,
    connectorCodes,
    lowestPricePerKwhInr: record.pricePerKwhInr,
    reliability: {
      score: null,
      confidenceLevel: 'INSUFFICIENT_DATA',
      observationCount: 0,
      outageReportCount: 0,
      avgUptime30dPct: null,
      dataFreshnessHours: null,
      computedAt: null,
    },
    amenities: [],
    sourceName: record.sourceName,
    sourceType: record.sourceType,
  };
}

const defaultProviders: ChargingStationProvider[] = [
  new OsmOverpassProvider(),
  new OpenChargeMapProvider(),
];

export async function searchLiveIndiaStations(
  options: LiveIndiaSearchOptions,
  providers: ChargingStationProvider[] = defaultProviders,
  includeLocalCache = providers === defaultProviders,
): Promise<LiveIndiaSearchResponse> {
  const configured = providers.filter((p) => p.isConfigured());
  const results: ProviderFetchResult[] = await Promise.all(
    configured.map((p) => p.fetchByArea(options)),
  );

  const combined: ExternalStationRecord[] = [];
  // Include instant local Open Charge Map India cache for any matching area in production
  if (includeLocalCache) {
    const localOcm = loadLocalOcmStations();
    const localInRadius = localOcm.filter(
      (s) => haversineKm(options.lat, options.lng, s.lat, s.lng) <= options.radiusKm,
    );
    combined.push(...localInRadius);
  }
  for (const r of results) combined.push(...r.stations);

  const deduped = deduplicateExternalStations(combined);

  // Fall back to the nationwide deduplicated India EV dataset (BEE + reclaimchennai/ODbL)
  // whenever live Overpass/OCM providers fail or return empty results.
  if (deduped.length === 0) {
    await ensureUnifiedStationsLoaded();
    const unified = findNearbyUnified(options.lat, options.lng, options.radiusKm, {
      connector: options.connector,
      currentType: options.currentType,
      minKw: options.minKw,
      excludeTwoWheelers: !options.includeTwoWheelers,
      limit: options.limit ?? 200,
    });
    for (const u of unified) {
      const connectors = u.connectors
        .filter((c) => c.connectorCode !== 'LEV_AC')
        .map((c) => ({
          connectorCode: c.connectorCode as ConnectorCode,
          displayName: c.rawType || c.connectorCode,
          currentType: c.currentType,
          maxPowerKw: c.powerKw,
          count: c.count,
        }));
      if (connectors.length === 0) continue;
      deduped.push({
        externalId: u.id,
        providerCode: 'OPEN_CHARGE_MAP',
        sourceName: u.sourceNames.join(' + ') || 'India Unified EV Dataset',
        sourceType: 'COMMUNITY',
        attribution: 'BEE (Ministry of Power) + ev.reclaim.city (ODbL v1.0)',
        name: u.name,
        operatorName: u.operatorName,
        address: u.fullAddress ?? `${u.lat.toFixed(4)}, ${u.lng.toFixed(4)}`,
        city: u.city ?? u.district ?? 'India',
        state: u.state ?? 'India',
        lat: u.lat,
        lng: u.lng,
        connectors,
        priceText: u.pricingText,
        pricePerKwhInr: u.pricePerKwhInr,
        operatingHoursText: u.openingHours,
        is24x7: u.openingHours ? u.openingHours.toLowerCase().includes('24') : false,
        accessType: 'PUBLIC',
        hasLiveStatus: false,
        currentStatus: 'UNKNOWN',
        lastUpdatedAt: u.lastUpdatedAt,
        vehicleScope: u.vehicleScope === 'TWO_WHEELER_ONLY' ? 'TWO_WHEELER_ONLY' : 'CAR_OR_UNKNOWN',
      });
    }
  }

  const filtered = deduped.filter((s) => {
    if (!options.includeTwoWheelers && s.vehicleScope === 'TWO_WHEELER_ONLY') return false;
    if (options.connector) {
      if (!s.connectors.some((c) => c.connectorCode === options.connector)) return false;
    }
    if (options.currentType) {
      if (!s.connectors.some((c) => c.currentType === options.currentType)) return false;
    }
    if (options.minKw !== undefined && options.minKw > 0) {
      const maxKw = s.connectors.reduce<number | null>(
        (acc, c) => (c.maxPowerKw === null ? acc : acc === null ? c.maxPowerKw : Math.max(acc, c.maxPowerKw)),
        null,
      );
      if (maxKw === null || maxKw < options.minKw) return false;
    }
    return true;
  });

  const summaries = filtered
    .map((s) => toSummaryDto(s, options.lat, options.lng))
    .sort((a, b) => (a.distanceKm ?? 0) - (b.distanceKm ?? 0))
    .slice(0, options.limit ?? 200);

  return {
    stations: summaries,
    total: summaries.length,
    providers: providers.map((p) => {
      const res = results.find((r) => r.providerCode === p.code);
      return {
        code: p.code,
        name: p.name,
        configured: p.isConfigured(),
        count: res?.stations.length ?? 0,
        fromCache: res?.fromCache ?? false,
        attribution: p.attribution,
        ...(res?.error ? { error: res.error } : {}),
      };
    }),
    fetchedAt: new Date().toISOString(),
    notice:
      'Live station locations come from OpenStreetMap Overpass (and Open Charge Map when API key is set). Real-time plug availability is NOT available from open datasets, so status stays honestly UNKNOWN.',
  };
}
