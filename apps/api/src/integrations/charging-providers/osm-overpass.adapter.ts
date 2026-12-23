import { getConfig } from '../../config/env.js';
import {
  CircuitBreaker,
  fetchWithRetry,
  TtlCache,
} from './resilient-fetch.js';
import type {
  ChargingStationProvider,
  ExternalConnectorRecord,
  ExternalStationRecord,
  ProviderFetchResult,
  StationAreaQuery,
} from './types.js';

interface OverpassElement {
  type: 'node' | 'way' | 'relation';
  id: number;
  lat?: number;
  lon?: number;
  center?: { lat: number; lon: number };
  tags?: Record<string, string>;
}

const KNOWN_2W_ONLY_BRANDS = /\b(ather|ola\s+hypercharger|vida|yulu|bounce\s+infinity|sun\s+mobility)\b/i;

function parsePowerKw(raw?: string): number | null {
  if (!raw) return null;
  const match = raw.replace(/,/g, '.').match(/(\d+(?:\.\d+)?)\s*(kW|W)?/i);
  if (!match || !match[1]) return null;
  const value = Number(match[1]);
  if (!Number.isFinite(value) || value <= 0) return null;
  if (match[2]?.toLowerCase() === 'w') return Math.round((value / 1000) * 10) / 10;
  return value;
}

function parseCount(raw?: string): number {
  if (!raw) return 1;
  const n = Number.parseInt(raw, 10);
  return Number.isFinite(n) && n >= 1 ? Math.min(n, 50) : 1;
}

function parseOsmConnectors(tags: Record<string, string>): ExternalConnectorRecord[] {
  const connectors: ExternalConnectorRecord[] = [];
  const push = (
    connectorCode: ExternalConnectorRecord['connectorCode'],
    displayName: string,
    currentType: ExternalConnectorRecord['currentType'],
    countTag?: string,
    powerTag?: string,
  ) => {
    if (!countTag || countTag === 'no' || countTag === '0') return;
    connectors.push({
      connectorCode,
      displayName,
      currentType,
      count: parseCount(countTag),
      maxPowerKw: parsePowerKw(powerTag),
    });
  };

  push(
    'CCS2',
    'CCS Type 2 (DC Fast)',
    'DC',
    tags['socket:type2_combo'] ?? tags['socket:ccs2'] ?? tags['socket:ccs'],
    tags['socket:type2_combo:output'] ?? tags['socket:ccs2:output'] ?? tags['socket:ccs:output'],
  );
  push(
    'TYPE2_AC',
    'Type 2 Mennekes (AC)',
    'AC',
    tags['socket:type2'] ?? tags['socket:type2_cable'],
    tags['socket:type2:output'] ?? tags['socket:type2_cable:output'],
  );
  push(
    'CHADEMO',
    'CHAdeMO (DC)',
    'DC',
    tags['socket:chademo'],
    tags['socket:chademo:output'],
  );
  push(
    'GBT_DC',
    'GB/T (DC)',
    'DC',
    tags['socket:gb_t'] ?? tags['socket:gb_dc'],
    tags['socket:gb_t:output'] ?? tags['socket:gb_dc:output'],
  );
  push(
    'IEC_60309_15A',
    '15A / Industrial Socket (AC)',
    'AC',
    tags['socket:schuko'] ?? tags['socket:cee_blue'] ?? tags['socket:typed'],
    tags['socket:schuko:output'] ?? tags['socket:cee_blue:output'],
  );

  return connectors;
}

function classifyAccessType(tags: Record<string, string>): ExternalStationRecord['accessType'] {
  const access = (tags.access ?? '').toLowerCase();
  if (access === 'private' || access === 'no' || access === 'permissive') return 'RESTRICTED';
  if (access === 'customers') {
    const desc = `${tags.name ?? ''} ${tags.operator ?? ''} ${tags.description ?? ''}`.toLowerCase();
    if (desc.includes('hotel') || desc.includes('resort')) return 'HOTEL_GUEST';
    if (desc.includes('dealer') || desc.includes('showroom') || desc.includes('motors')) return 'DEALERSHIP';
    return 'RESTRICTED';
  }
  return 'PUBLIC';
}

function classifyVehicleScope(tags: Record<string, string>): ExternalStationRecord['vehicleScope'] {
  if (tags.motorcar === 'no') return 'TWO_WHEELER_ONLY';
  const combined = `${tags.name ?? ''} ${tags.brand ?? ''} ${tags.operator ?? ''}`;
  if (KNOWN_2W_ONLY_BRANDS.test(combined) && tags.motorcar !== 'yes') {
    return 'TWO_WHEELER_ONLY';
  }
  return 'CAR_OR_UNKNOWN';
}

export function mapOverpassElement(el: OverpassElement): ExternalStationRecord | null {
  const lat = el.lat ?? el.center?.lat;
  const lon = el.lon ?? el.center?.lon;
  if (lat === undefined || lon === undefined || !Number.isFinite(lat) || !Number.isFinite(lon)) {
    return null;
  }
  const tags = el.tags ?? {};
  const operatorName = tags.operator ?? tags.brand ?? tags.network ?? 'Unknown operator (OSM)';
  const name =
    tags.name ??
    (tags.operator || tags.brand
      ? `${tags.operator ?? tags.brand} Charging Station`
      : 'EV Charging Station (OSM)');

  const addressParts = [
    tags['addr:street'],
    tags['addr:suburb'] ?? tags['addr:neighbourhood'],
    tags['addr:city'] ?? tags['addr:town'],
    tags['addr:state'],
  ].filter(Boolean);

  const openingHours = tags.opening_hours ?? null;
  const is24x7 = openingHours === '24/7';
  const connectors = parseOsmConnectors(tags);

  return {
    externalId: `osm:${el.type}:${el.id}`,
    providerCode: 'OSM_OVERPASS',
    sourceName: 'OpenStreetMap (Overpass)',
    sourceType: 'OSM',
    attribution: '© OpenStreetMap contributors (ODbL)',
    name,
    operatorName,
    lat,
    lng: lon,
    address: addressParts.length > 0 ? addressParts.join(', ') : `${lat.toFixed(4)}, ${lon.toFixed(4)}`,
    city: tags['addr:city'] ?? tags['addr:town'] ?? tags['addr:district'] ?? 'India',
    state: tags['addr:state'] ?? 'India',
    accessType: classifyAccessType(tags),
    is24x7,
    operatingHoursText: openingHours,
    connectors,
    priceText: tags.fee ? (tags.fee === 'no' ? 'Free (per OSM)' : tags['charge'] ?? 'Paid (price unknown)') : null,
    pricePerKwhInr: null,
    hasLiveStatus: false,
    currentStatus: 'UNKNOWN',
    lastUpdatedAt: null,
    vehicleScope: classifyVehicleScope(tags),
  };
}

export class OsmOverpassProvider implements ChargingStationProvider {
  public readonly code = 'OSM_OVERPASS' as const;
  public readonly name = 'OpenStreetMap (Overpass API)';
  public readonly attribution = '© OpenStreetMap contributors (ODbL)';
  private readonly breaker = new CircuitBreaker({ failureThreshold: 3, openDurationMs: 45_000 });
  private readonly cache = new TtlCache<ProviderFetchResult>();

  isConfigured(): boolean {
    return true; // OpenStreetMap Overpass requires no API key
  }

  async fetchByArea(query: StationAreaQuery): Promise<ProviderFetchResult> {
    const cfg = getConfig();
    const clampedRadiusMeters = Math.round(Math.min(Math.max(query.radiusKm, 2), 250) * 1000);
    const maxResults = Math.min(query.maxResults ?? 200, 300);

    // Bucket cache key by ~2 km grid and rounded radius so panning smoothly reuses cache
    const cacheKey = `${query.lat.toFixed(2)}:${query.lng.toFixed(2)}:${Math.round(clampedRadiusMeters / 5000)}`;
    const cached = this.cache.get(cacheKey);
    if (cached) {
      return { ...cached, fromCache: true };
    }

    if (!this.breaker.canExecute()) {
      return {
        providerCode: this.code,
        sourceName: this.name,
        attribution: this.attribution,
        stations: [],
        fetchedAt: new Date().toISOString(),
        fromCache: false,
        error: 'Overpass API circuit open after recent failures; please retry shortly.',
      };
    }

    const ql = `[out:json][timeout:18];
(
  node["amenity"="charging_station"](around:${clampedRadiusMeters},${query.lat.toFixed(5)},${query.lng.toFixed(5)});
  way["amenity"="charging_station"](around:${clampedRadiusMeters},${query.lat.toFixed(5)},${query.lng.toFixed(5)});
);
out center ${maxResults};`;

    try {
      const response = await fetchWithRetry(
        cfg.OVERPASS_API_URL,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/x-www-form-urlencoded;charset=UTF-8',
            'User-Agent': 'ChargePilot-India-EV/0.1 (local-dev; fair-use)',
          },
          body: `data=${encodeURIComponent(ql)}`,
        },
        { timeoutMs: 20_000, retries: 1, retryDelayMs: 900 },
      );

      if (!response.ok) {
        this.breaker.recordFailure();
        return {
          providerCode: this.code,
          sourceName: this.name,
          attribution: this.attribution,
          stations: [],
          fetchedAt: new Date().toISOString(),
          fromCache: false,
          error: `Overpass API responded with HTTP ${response.status}`,
        };
      }

      const json = (await response.json()) as { elements?: OverpassElement[] };
      const stations: ExternalStationRecord[] = [];
      for (const el of json.elements ?? []) {
        const mapped = mapOverpassElement(el);
        if (mapped) stations.push(mapped);
      }

      this.breaker.recordSuccess();
      const result: ProviderFetchResult = {
        providerCode: this.code,
        sourceName: this.name,
        attribution: this.attribution,
        stations,
        fetchedAt: new Date().toISOString(),
        fromCache: false,
      };
      this.cache.set(cacheKey, result, cfg.EXTERNAL_STATION_CACHE_TTL_MS);
      return result;
    } catch (err) {
      this.breaker.recordFailure();
      return {
        providerCode: this.code,
        sourceName: this.name,
        attribution: this.attribution,
        stations: [],
        fetchedAt: new Date().toISOString(),
        fromCache: false,
        error: err instanceof Error ? err.message : 'Unable to reach OpenStreetMap Overpass API',
      };
    }
  }
}
