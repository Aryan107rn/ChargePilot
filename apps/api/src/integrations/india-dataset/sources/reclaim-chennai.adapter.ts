import { createHash } from 'node:crypto';
import { fetchWithRetry } from '../../charging-providers/resilient-fetch.js';
import {
  canonicalOperator,
  inferVehicleScope,
  isValidIndiaCoord,
  mapConnectorStandard,
  normalizeStateName,
  normalizeWhitespace,
  parseInrPrice,
  sanitizePowerKw,
  summarizeConnectors,
} from '../normalize.js';
import type { SourceIngestionResult, UnifiedConnector, UnifiedStationRecord } from '../types.js';

const RECLAIM_URL =
  'https://raw.githubusercontent.com/reclaimchennai/india-ev-charging-dataset/main/data/charging_stations.json';
const SOURCE_NAME = 'reclaimchennai/india-ev-charging-dataset';
const LICENSE = 'ODbL v1.0';
const ATTRIBUTION =
  'EV Charge India dataset — ev.reclaim.city (ODbL v1.0). Incorporates MG eHUB, BESCOM EV Mithra, ChargeZone, Kia/Numocity, Ather Grid, Bolt.Earth, chargeMOD, Electriva, Relux Electric, MeeTicket, OpenChargeMap & OpenStreetMap.';

interface ReclaimRow {
  name?: string | null;
  operator?: string | null;
  network?: string | null;
  state?: string | null;
  district?: string | null;
  city?: string | null;
  address?: string | null;
  postcode?: string | null;
  lat?: number | null;
  lng?: number | null;
  connectors?: Array<{
    type?: string | null;
    power_kw?: number | null;
    current?: string | null;
    count?: number | null;
  }> | null;
  max_power_kw?: number | null;
  ac_points?: number | null;
  dc_points?: number | null;
  n_points?: number | null;
  pricing?: string | null;
  phone?: string | null;
  url?: string | null;
  sources?: string[] | string | null;
  n_sources?: number | null;
  last_updated?: string | null;
}

export function normalizeReclaimRow(row: ReclaimRow, index: number): UnifiedStationRecord | null {
  if (!isValidIndiaCoord(row.lat, row.lng)) return null;

  const lat = Number(row.lat);
  const lng = Number(row.lng);
  const operatorName = canonicalOperator(row.operator || row.network);
  const name = normalizeWhitespace(row.name) || `${operatorName} Station`;
  const address = normalizeWhitespace(row.address) || null;
  const city = normalizeWhitespace(row.city) || null;
  const district = normalizeWhitespace(row.district) || null;
  const state = normalizeStateName(row.state);

  const connectors: UnifiedConnector[] = (Array.isArray(row.connectors) ? row.connectors : []).map((c) => {
    const mapped = mapConnectorStandard(c.type, c.current);
    return {
      connectorCode: mapped.code,
      rawType: normalizeWhitespace(c.type) || mapped.code,
      currentType: mapped.currentType,
      powerKw: sanitizePowerKw(c.power_kw),
      count: typeof c.count === 'number' && c.count > 0 ? Math.round(c.count) : 1,
    };
  });

  const summary = summarizeConnectors(connectors);
  const maxPowerKw = summary.maxPowerKw ?? sanitizePowerKw(row.max_power_kw);
  const pricingText = normalizeWhitespace(row.pricing) || null;
  const pricePerKwhInr = parseInrPrice(pricingText);
  const sourceStationId = `rc_${createHash('sha1')
    .update(`${lat.toFixed(6)}:${lng.toFixed(6)}:${name.toLowerCase()}:${index}`)
    .digest('hex')
    .slice(0, 14)}`;

  const lastUpdatedAt =
    row.last_updated && Number.isFinite(Date.parse(row.last_updated)) ? row.last_updated : null;

  return {
    id: `in_${createHash('sha1').update(`${SOURCE_NAME}:${sourceStationId}`).digest('hex').slice(0, 12)}`,
    name,
    operatorName,
    networkName: normalizeWhitespace(row.network) || null,
    fullAddress: address,
    state,
    district,
    city,
    postcode: normalizeWhitespace(row.postcode) || null,
    lat,
    lng,
    connectors,
    connectorCodes: summary.connectorCodes,
    currentTypes: summary.currentTypes,
    totalConnectors:
      typeof row.n_points === 'number' && row.n_points > 0
        ? Math.max(summary.totalConnectors, Math.round(row.n_points))
        : summary.totalConnectors,
    acPoints: typeof row.ac_points === 'number' && row.ac_points >= 0 ? Math.round(row.ac_points) : null,
    dcPoints: typeof row.dc_points === 'number' && row.dc_points >= 0 ? Math.round(row.dc_points) : null,
    maxPowerKw,
    pricingText,
    pricePerKwhInr,
    operationalStatus: 'UNKNOWN',
    liveAvailability: 'UNKNOWN',
    hasLiveStatus: false,
    openingHours: null,
    amenities: [],
    contactPhone: normalizeWhitespace(row.phone) || null,
    sourceUrl: normalizeWhitespace(row.url) || 'https://github.com/reclaimchennai/india-ev-charging-dataset',
    vehicleScope: inferVehicleScope(operatorName, name, connectors),
    locationQuality: 'ok',
    dataFreshnessTier: 'STATIC',
    dataConfidence: (row.n_sources ?? 1) >= 2 ? 'HIGH' : 'MEDIUM',
    sourceNames: [SOURCE_NAME],
    sourceCount: 1,
    sourceRecords: [
      {
        sourceName: SOURCE_NAME,
        sourceStationId,
        sourceLicense: LICENSE,
        attribution: ATTRIBUTION,
        trustTier: 2,
        rawName: normalizeWhitespace(row.name) || null,
        rawOperator: normalizeWhitespace(row.operator) || null,
        rawAddress: address,
        rawLat: lat,
        rawLng: lng,
        sourceUpdatedAt: lastUpdatedAt,
        sourceUrl: normalizeWhitespace(row.url) || RECLAIM_URL,
      },
    ],
    lastUpdatedAt,
    lastVerifiedAt: null,
  };
}

export async function ingestReclaimChennai(): Promise<SourceIngestionResult> {
  const fetchedAt = new Date().toISOString();
  try {
    const res = await fetchWithRetry(
      RECLAIM_URL,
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

    const raw = (await res.json()) as ReclaimRow[];
    const rows = Array.isArray(raw) ? raw : [];
    const records: UnifiedStationRecord[] = [];
    let rejected = 0;
    for (let i = 0; i < rows.length; i++) {
      const normalized = normalizeReclaimRow(rows[i]!, i);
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
      notes: 'Loaded full multi-operator ODbL v1.0 India EV dataset (static snapshot, live status UNKNOWN).',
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
      notes: 'Failed to download reclaimchennai dataset.',
      error: err instanceof Error ? err.message : 'Unknown error',
      fetchedAt,
      records: [],
    };
  }
}
