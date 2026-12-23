import { createHash } from 'node:crypto';
import { fetchWithRetry } from '../../charging-providers/resilient-fetch.js';
import {
  canonicalOperator,
  inferVehicleScope,
  isValidIndiaCoord,
  mapConnectorStandard,
  normalizeStateName,
  normalizeWhitespace,
  sanitizePowerKw,
  summarizeConnectors,
} from '../normalize.js';
import type { SourceIngestionResult, UnifiedConnector, UnifiedStationRecord } from '../types.js';

const BEE_STATIONS_URL =
  'https://raw.githubusercontent.com/shrinivas-sn/ev-charging-stations-api/main/backend/data/stations.json';
const SOURCE_NAME = 'shrinivas-sn/ev-charging-stations-api (BEE)';
const LICENSE = 'MIT (API repo) / BEE public data with attribution';
const ATTRIBUTION =
  'Data: Bureau of Energy Efficiency (BEE), Ministry of Power, Government of India — "EV Public Charging Stations Data till 26th October 2025". Republished via shrinivas-sn/ev-charging-stations-api (MIT). Not an official BEE service.';

interface BeeRow {
  id?: string;
  operator?: string | null;
  ownership?: string | null;
  state?: string | null;
  district?: string | null;
  city?: string | null;
  address?: string | null;
  latitude?: number | null;
  longitude?: number | null;
  location_quality?: string | null;
  chargers?: Array<{
    type_raw?: string | null;
    standards?: string[] | null;
    charger_kw?: number | null;
    connectors_per_charger?: number | null;
    count?: number | null;
    guns?: Array<{ standard?: string | null; kw?: number | null }> | null;
  }> | null;
  total_connectors?: number | null;
  max_power_kw?: number | null;
  currents?: string[] | null;
  vehicle_classes?: string[] | null;
}

export function normalizeBeeRow(row: BeeRow): UnifiedStationRecord | null {
  if (!isValidIndiaCoord(row.latitude, row.longitude)) return null;

  const lat = Number(row.latitude);
  const lng = Number(row.longitude);
  const operatorName = canonicalOperator(row.operator);
  const city = normalizeWhitespace(row.city) || null;
  const district = normalizeWhitespace(row.district) || null;
  const state = normalizeStateName(row.state);
  const address = normalizeWhitespace(row.address) || null;
  const sourceStationId = row.id || `bee_${lat.toFixed(5)}_${lng.toFixed(5)}`;

  const connectors: UnifiedConnector[] = [];
  for (const ch of Array.isArray(row.chargers) ? row.chargers : []) {
    const chCount = typeof ch.count === 'number' && ch.count > 0 ? Math.round(ch.count) : 1;
    if (Array.isArray(ch.guns) && ch.guns.length > 0) {
      for (const gun of ch.guns) {
        const mapped = mapConnectorStandard(gun.standard || ch.type_raw);
        connectors.push({
          connectorCode: mapped.code,
          rawType: normalizeWhitespace(gun.standard || ch.type_raw) || mapped.code,
          currentType: mapped.currentType,
          powerKw: sanitizePowerKw(gun.kw ?? ch.charger_kw),
          count: chCount,
        });
      }
    } else {
      const std = ch.standards?.[0] ?? ch.type_raw;
      const mapped = mapConnectorStandard(std);
      connectors.push({
        connectorCode: mapped.code,
        rawType: normalizeWhitespace(ch.type_raw || std) || mapped.code,
        currentType: mapped.currentType,
        powerKw: sanitizePowerKw(ch.charger_kw),
        count: chCount * Math.max(1, ch.connectors_per_charger ?? 1),
      });
    }
  }

  const summary = summarizeConnectors(connectors);
  const name = city
    ? `${operatorName} — ${city}`
    : `${operatorName} Public Station`;
  const locationQuality = row.location_quality === 'ok' ? 'ok' : 'suspect';

  return {
    id: `in_${createHash('sha1').update(`${SOURCE_NAME}:${sourceStationId}`).digest('hex').slice(0, 12)}`,
    name,
    operatorName,
    networkName: operatorName,
    fullAddress: address,
    state,
    district,
    city,
    postcode: null,
    lat,
    lng,
    connectors,
    connectorCodes: summary.connectorCodes,
    currentTypes: summary.currentTypes,
    totalConnectors:
      typeof row.total_connectors === 'number' && row.total_connectors > 0
        ? Math.max(summary.totalConnectors, Math.round(row.total_connectors))
        : summary.totalConnectors,
    acPoints: connectors
      .filter((c) => c.currentType === 'AC')
      .reduce((sum, c) => sum + c.count, 0) || null,
    dcPoints: connectors
      .filter((c) => c.currentType === 'DC')
      .reduce((sum, c) => sum + c.count, 0) || null,
    maxPowerKw: summary.maxPowerKw ?? sanitizePowerKw(row.max_power_kw),
    pricingText: null,
    pricePerKwhInr: null,
    operationalStatus: 'UNKNOWN',
    liveAvailability: 'UNKNOWN',
    hasLiveStatus: false,
    openingHours: null,
    amenities: [],
    contactPhone: null,
    sourceUrl: 'https://github.com/shrinivas-sn/ev-charging-stations-api',
    vehicleScope: inferVehicleScope(operatorName, name, connectors, row.vehicle_classes ?? undefined),
    locationQuality,
    dataFreshnessTier: 'STATIC',
    dataConfidence: locationQuality === 'ok' ? 'MEDIUM' : 'LOW',
    sourceNames: [SOURCE_NAME],
    sourceCount: 1,
    sourceRecords: [
      {
        sourceName: SOURCE_NAME,
        sourceStationId,
        sourceLicense: LICENSE,
        attribution: ATTRIBUTION,
        trustTier: 1, // Official government BEE registry snapshot
        rawName: null,
        rawOperator: normalizeWhitespace(row.operator) || null,
        rawAddress: address,
        rawLat: lat,
        rawLng: lng,
        sourceUpdatedAt: '2025-10-26T00:00:00.000Z',
        sourceUrl: 'http://beeindia.gov.in/WriteReadData/RTF1984/EV_PCS_Data_29277.pdf',
      },
    ],
    lastUpdatedAt: '2025-10-26T00:00:00.000Z',
    lastVerifiedAt: '2025-10-26T00:00:00.000Z',
  };
}

export async function ingestBeeStations(): Promise<SourceIngestionResult> {
  const fetchedAt = new Date().toISOString();
  try {
    const res = await fetchWithRetry(
      BEE_STATIONS_URL,
      { headers: { 'User-Agent': 'ChargePilot-India-EV/0.1' } },
      { timeoutMs: 45_000, retries: 2 },
    );
    if (!res.ok) {
      return {
        sourceName: SOURCE_NAME,
        license: LICENSE,
        attribution: ATTRIBUTION,
        status: 'UNAVAILABLE',
        recordsFetched: 0,
        recordsAccepted: 0,
        recordsRejected: 0,
        notes: `GitHub raw download returned HTTP ${res.status}`,
        error: `HTTP ${res.status}`,
        fetchedAt,
        records: [],
      };
    }

    const parsed = (await res.json()) as BeeRow[] | { data?: BeeRow[]; stations?: BeeRow[] };
    const rows = Array.isArray(parsed)
      ? parsed
      : Array.isArray(parsed?.stations)
        ? parsed.stations
        : Array.isArray(parsed?.data)
          ? parsed.data
          : [];

    const records: UnifiedStationRecord[] = [];
    let rejected = 0;
    for (const row of rows) {
      const normalized = normalizeBeeRow(row);
      if (normalized) records.push(normalized);
      else rejected += 1;
    }

    return {
      sourceName: SOURCE_NAME,
      license: LICENSE,
      attribution: ATTRIBUTION,
      status: 'OK',
      recordsFetched: rows.length,
      recordsAccepted: records.length,
      recordsRejected: rejected,
      notes: 'Loaded official BEE public charging station snapshot till 26 Oct 2025 (no live status, pricing, or hours).',
      error: null,
      fetchedAt,
      records,
    };
  } catch (err) {
    return {
      sourceName: SOURCE_NAME,
      license: LICENSE,
      attribution: ATTRIBUTION,
      status: 'UNAVAILABLE',
      recordsFetched: 0,
      recordsAccepted: 0,
      recordsRejected: 0,
      notes: 'Failed to download BEE snapshot from shrinivas-sn/ev-charging-stations-api.',
      error: err instanceof Error ? err.message : 'Unknown error',
      fetchedAt,
      records: [],
    };
  }
}
