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

interface OcmPoi {
  ID: number;
  UUID?: string;
  OperatorInfo?: { Title?: string };
  AddressInfo?: {
    Title?: string;
    AddressLine1?: string;
    Town?: string;
    StateOrProvince?: string;
    Latitude?: number;
    Longitude?: number;
  };
  UsageType?: { Title?: string };
  UsageCost?: string | null;
  StatusType?: { IsOperational?: boolean | null; Title?: string };
  DateLastStatusUpdate?: string | null;
  Connections?: Array<{
    ConnectionType?: { Title?: string };
    PowerKW?: number | null;
    Quantity?: number | null;
    CurrentType?: { Title?: string };
  }>;
}

function sanitizePowerKw(raw?: number | null): number | null {
  if (raw === null || raw === undefined || !Number.isFinite(raw)) return null;
  // Filter obvious crowdsourced unit typos (e.g., Watts entered into kW field like 1000000 kW)
  return raw > 0 && raw <= 500 ? raw : null;
}

function mapOcmConnector(
  conn: NonNullable<OcmPoi['Connections']>[number],
): ExternalConnectorRecord | null {
  const title = (conn.ConnectionType?.Title ?? '').toLowerCase();
  const isDc = (conn.CurrentType?.Title ?? '').toUpperCase().includes('DC');
  if (title.includes('ccs') || title.includes('combo')) {
    return {
      connectorCode: 'CCS2',
      displayName: 'CCS Type 2 (DC Fast)',
      currentType: 'DC',
      maxPowerKw: sanitizePowerKw(conn.PowerKW),
      count: conn.Quantity && conn.Quantity > 0 ? conn.Quantity : 1,
    };
  }
  if (title.includes('chademo')) {
    return {
      connectorCode: 'CHADEMO',
      displayName: 'CHAdeMO (DC)',
      currentType: 'DC',
      maxPowerKw: sanitizePowerKw(conn.PowerKW),
      count: conn.Quantity && conn.Quantity > 0 ? conn.Quantity : 1,
    };
  }
  if (title.includes('gb/t') || title.includes('gb-t')) {
    return {
      connectorCode: 'GBT_DC',
      displayName: 'GB/T (DC)',
      currentType: 'DC',
      maxPowerKw: sanitizePowerKw(conn.PowerKW),
      count: conn.Quantity && conn.Quantity > 0 ? conn.Quantity : 1,
    };
  }
  if (title.includes('type 2')) {
    return {
      connectorCode: 'TYPE2_AC',
      displayName: 'Type 2 Mennekes (AC)',
      currentType: isDc ? 'DC' : 'AC',
      maxPowerKw: sanitizePowerKw(conn.PowerKW),
      count: conn.Quantity && conn.Quantity > 0 ? conn.Quantity : 1,
    };
  }
  if (title.includes('bs 546') || title.includes('type d') || title.includes('15a')) {
    return {
      connectorCode: 'IEC_60309_15A',
      displayName: '15A Socket (AC)',
      currentType: 'AC',
      maxPowerKw: sanitizePowerKw(conn.PowerKW) ?? 3.3,
      count: conn.Quantity && conn.Quantity > 0 ? conn.Quantity : 1,
    };
  }
  return null;
}

function parsePriceInr(usageCost?: string | null): number | null {
  if (!usageCost) return null;
  const match = usageCost.match(/(?:₹|rs\.?|inr)\s*(\d+(?:\.\d+)?)\s*(?:\/\s*kwh|per\s*kwh)?/i);
  if (!match || !match[1]) return null;
  const val = Number(match[1]);
  return Number.isFinite(val) && val >= 0 && val <= 150 ? val : null;
}

export function mapOcmPoi(poi: OcmPoi): ExternalStationRecord | null {
  const lat = poi.AddressInfo?.Latitude;
  const lng = poi.AddressInfo?.Longitude;
  if (lat === undefined || lng === undefined || !Number.isFinite(lat) || !Number.isFinite(lng)) {
    return null;
  }

  const connectors: ExternalConnectorRecord[] = [];
  for (const c of poi.Connections ?? []) {
    const mapped = mapOcmConnector(c);
    if (mapped) connectors.push(mapped);
  }

  const usageTitle = (poi.UsageType?.Title ?? '').toLowerCase();
  const accessType: ExternalStationRecord['accessType'] = usageTitle.includes('private')
    ? 'RESTRICTED'
    : 'PUBLIC';

  // Strictly honest status: OCM is crowdsourced, not live EVSE telemetry, so always UNKNOWN
  // unless explicitly marked non-operational recently.
  const isReportedDown = poi.StatusType?.IsOperational === false;

  return {
    externalId: `ocm:${poi.ID}`,
    providerCode: 'OPEN_CHARGE_MAP',
    sourceName: 'Open Charge Map',
    sourceType: 'COMMUNITY',
    attribution: 'Open Charge Map (CC BY 4.0)',
    name: poi.AddressInfo?.Title ?? `OCM Station #${poi.ID}`,
    operatorName: poi.OperatorInfo?.Title ?? 'Unknown operator (OCM)',
    lat,
    lng,
    address:
      poi.AddressInfo?.AddressLine1 ??
      poi.AddressInfo?.Town ??
      `${lat.toFixed(4)}, ${lng.toFixed(4)}`,
    city: poi.AddressInfo?.Town ?? 'India',
    state: poi.AddressInfo?.StateOrProvince ?? 'India',
    accessType,
    is24x7: false,
    operatingHoursText: null,
    connectors,
    priceText: poi.UsageCost ?? null,
    pricePerKwhInr: parsePriceInr(poi.UsageCost),
    hasLiveStatus: false,
    currentStatus: isReportedDown ? 'UNAVAILABLE' : 'UNKNOWN',
    lastUpdatedAt: poi.DateLastStatusUpdate ?? null,
    vehicleScope: 'CAR_OR_UNKNOWN',
  };
}

export class OpenChargeMapProvider implements ChargingStationProvider {
  public readonly code = 'OPEN_CHARGE_MAP' as const;
  public readonly name = 'Open Charge Map API';
  public readonly attribution = 'Open Charge Map (CC BY 4.0)';
  private readonly breaker = new CircuitBreaker({ failureThreshold: 3, openDurationMs: 45_000 });
  private readonly cache = new TtlCache<ProviderFetchResult>();

  isConfigured(): boolean {
    const cfg = getConfig();
    return Boolean(cfg.OPEN_CHARGE_MAP_API_KEY && cfg.OPEN_CHARGE_MAP_API_KEY.trim().length > 0);
  }

  async fetchByArea(query: StationAreaQuery): Promise<ProviderFetchResult> {
    const cfg = getConfig();
    if (!this.isConfigured()) {
      return {
        providerCode: this.code,
        sourceName: this.name,
        attribution: this.attribution,
        stations: [],
        fetchedAt: new Date().toISOString(),
        fromCache: false,
        error: 'OPEN_CHARGE_MAP_API_KEY not configured (optional).',
      };
    }

    const radiusKm = Math.min(Math.max(query.radiusKm, 2), 250);
    const cacheKey = `${query.lat.toFixed(2)}:${query.lng.toFixed(2)}:${Math.round(radiusKm / 5)}`;
    const cached = this.cache.get(cacheKey);
    if (cached) return { ...cached, fromCache: true };

    if (!this.breaker.canExecute()) {
      return {
        providerCode: this.code,
        sourceName: this.name,
        attribution: this.attribution,
        stations: [],
        fetchedAt: new Date().toISOString(),
        fromCache: false,
        error: 'Open Charge Map circuit open after recent failures.',
      };
    }

    const params = new URLSearchParams({
      output: 'json',
      countrycode: 'IN',
      latitude: query.lat.toFixed(5),
      longitude: query.lng.toFixed(5),
      distance: String(Math.round(radiusKm)),
      distanceunit: 'KM',
      maxresults: String(Math.min(query.maxResults ?? 150, 250)),
      compact: 'false',
      verbose: 'false',
    });

    try {
      const response = await fetchWithRetry(
        `${cfg.OPEN_CHARGE_MAP_BASE_URL}/poi/?${params.toString()}`,
        {
          headers: {
            'X-API-Key': cfg.OPEN_CHARGE_MAP_API_KEY,
            'User-Agent': 'ChargePilot-India-EV/0.1',
          },
        },
        { timeoutMs: 12_000, retries: 1 },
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
          error: `Open Charge Map responded with HTTP ${response.status}`,
        };
      }

      const data = (await response.json()) as OcmPoi[];
      const stations: ExternalStationRecord[] = [];
      for (const poi of Array.isArray(data) ? data : []) {
        const mapped = mapOcmPoi(poi);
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
        error: err instanceof Error ? err.message : 'Unable to reach Open Charge Map API',
      };
    }
  }
}
