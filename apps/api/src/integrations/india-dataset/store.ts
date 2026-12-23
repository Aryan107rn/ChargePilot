import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { haversineKm } from '../charging-providers/resilient-fetch.js';
import {
  computeCumulativeDistancesKm,
  projectPointOntoPolyline,
} from '../../modules/charging-optimizer/geometry.js';
import { deduplicateStations } from './deduplicate.js';
import { ingestBeeStations } from './sources/bee-stations.adapter.js';
import { ingestReclaimChennai } from './sources/reclaim-chennai.adapter.js';
import type { IngestionSummaryReport, UnifiedStationRecord } from './types.js';

const __dirname = dirname(fileURLToPath(import.meta.url));
export const UNIFIED_STATIONS_PATH = resolve(__dirname, '../../../data/india-unified-stations.json');
export const INGESTION_REPORT_PATH = resolve(__dirname, '../../../data/india-ingestion-report.json');
const TMP_STATIONS_PATH = '/tmp/chargepilot-india-unified-stations.json';
const TMP_REPORT_PATH = '/tmp/chargepilot-india-ingestion-report.json';

let cachedStations: UnifiedStationRecord[] | null = null;
let cachedGeneratedAt = '';
let cachedReport: IngestionSummaryReport | null = null;
let inflightLoad: Promise<UnifiedStationRecord[]> | null = null;
let lastFailedFetchMs = 0;
const RETRY_COOLDOWN_MS = 60_000;

function readStationsFromDisk(filePath: string): boolean {
  if (!existsSync(filePath)) return false;
  try {
    const raw = readFileSync(filePath, 'utf8');
    const parsed = JSON.parse(raw) as { generatedAt?: string; stations?: UnifiedStationRecord[] };
    if (Array.isArray(parsed.stations) && parsed.stations.length > 0) {
      cachedStations = parsed.stations;
      cachedGeneratedAt = parsed.generatedAt ?? '';
      return true;
    }
    return false;
  } catch {
    return false;
  }
}

export function loadUnifiedStations(): UnifiedStationRecord[] {
  if (cachedStations && cachedStations.length > 0) return cachedStations;
  if (readStationsFromDisk(UNIFIED_STATIONS_PATH)) return cachedStations!;
  if (readStationsFromDisk(TMP_STATIONS_PATH)) return cachedStations!;
  return [];
}

/**
 * Ensures the deduplicated nationwide India EV charging dataset (BEE + reclaimchennai/ODbL)
 * is available in memory. In serverless environments where local `apps/api/data/` isn't bundled,
 * performs a single-flight fetch from the public upstream GitHub datasets and caches to `/tmp`.
 */
export async function ensureUnifiedStationsLoaded(): Promise<UnifiedStationRecord[]> {
  const existing = loadUnifiedStations();
  if (existing.length > 0) return existing;

  if (inflightLoad) return inflightLoad;
  if (Date.now() - lastFailedFetchMs < RETRY_COOLDOWN_MS) return [];

  inflightLoad = (async () => {
    try {
      const [beeRes, reclaimRes] = await Promise.all([
        ingestBeeStations(),
        ingestReclaimChennai(),
      ]);
      const combinedRaw = [...beeRes.records, ...reclaimRes.records];
      if (combinedRaw.length === 0) {
        lastFailedFetchMs = Date.now();
        return [];
      }

      const { unified, mergedCount } = deduplicateStations(combinedRaw);
      const states = new Set<string>();
      const operators = new Set<string>();
      let carCompatible = 0;
      let twoWheelerOnly = 0;
      let multiSourceVerified = 0;
      let knownPower = 0;
      let knownPricing = 0;

      for (const s of unified) {
        if (s.state) states.add(s.state);
        if (s.operatorName && s.operatorName !== 'Unknown operator') operators.add(s.operatorName);
        if (s.vehicleScope === 'TWO_WHEELER_ONLY') twoWheelerOnly += 1;
        else carCompatible += 1;
        if (s.sourceCount >= 2) multiSourceVerified += 1;
        if (s.maxPowerKw !== null) knownPower += 1;
        if (s.pricePerKwhInr !== null || s.pricingText) knownPricing += 1;
      }

      const generatedAt = new Date().toISOString();
      const report: IngestionSummaryReport = {
        generatedAt,
        sources: [beeRes, reclaimRes].map(({ records: _r, ...meta }) => meta),
        totalRawAccepted: combinedRaw.length,
        totalMergedDuplicates: mergedCount,
        totalUnifiedStations: unified.length,
        carCompatibleStations: carCompatible,
        twoWheelerOnlyStations: twoWheelerOnly,
        multiSourceVerifiedStations: multiSourceVerified,
        stationsWithKnownPower: knownPower,
        stationsWithKnownPricing: knownPricing,
        statesCovered: states.size,
        operatorsCovered: operators.size,
        sampleFreshnessNote:
          'Open static/community datasets (BEE + reclaimchennai/ODbL). liveAvailability is strictly UNKNOWN until an OCPI/CPO live feed is connected.',
      };

      cachedStations = unified;
      cachedGeneratedAt = generatedAt;
      cachedReport = report;

      const writeTarget = process.env.VERCEL ? TMP_STATIONS_PATH : UNIFIED_STATIONS_PATH;
      const reportTarget = process.env.VERCEL ? TMP_REPORT_PATH : INGESTION_REPORT_PATH;
      try {
        mkdirSync(dirname(writeTarget), { recursive: true });
        writeFileSync(
          writeTarget,
          JSON.stringify({ generatedAt, count: unified.length, stations: unified }),
          'utf8',
        );
        writeFileSync(reportTarget, JSON.stringify(report, null, 2), 'utf8');
      } catch {
        // Read-only filesystem fallback — in-memory cache stays warm
      }

      return unified;
    } catch {
      lastFailedFetchMs = Date.now();
      return [];
    } finally {
      inflightLoad = null;
    }
  })();

  return inflightLoad;
}

export function clearUnifiedStationsCache() {
  cachedStations = null;
  cachedGeneratedAt = '';
  cachedReport = null;
  lastFailedFetchMs = 0;
}

export function getUnifiedGeneratedAt(): string {
  if (!cachedGeneratedAt) {
    loadUnifiedStations();
  }
  return cachedGeneratedAt;
}

export function loadIngestionReport(): IngestionSummaryReport | null {
  if (cachedReport) return cachedReport;
  for (const p of [INGESTION_REPORT_PATH, TMP_REPORT_PATH]) {
    if (!existsSync(p)) continue;
    try {
      cachedReport = JSON.parse(readFileSync(p, 'utf8')) as IngestionSummaryReport;
      return cachedReport;
    } catch {
      // ignore corrupt cache
    }
  }
  return null;
}

export interface UnifiedStationFilter {
  q?: string;
  city?: string;
  state?: string;
  operator?: string;
  connector?: string;
  currentType?: 'AC' | 'DC';
  minKw?: number;
  maxKw?: number;
  availability?: 'AVAILABLE' | 'OCCUPIED' | 'UNAVAILABLE' | 'UNKNOWN';
  source?: string;
  excludeTwoWheelers?: boolean;
  limit?: number;
  offset?: number;
}

export function filterUnifiedStations(
  stations: UnifiedStationRecord[],
  f: UnifiedStationFilter,
): UnifiedStationRecord[] {
  const qLow = f.q?.trim().toLowerCase() ?? '';
  const cityLow = f.city?.trim().toLowerCase() ?? '';
  const stateLow = f.state?.trim().toLowerCase() ?? '';
  const opLow = f.operator?.trim().toLowerCase() ?? '';
  const connUp = f.connector?.trim().toUpperCase() ?? '';
  const srcLow = f.source?.trim().toLowerCase() ?? '';

  return stations.filter((s) => {
    if (f.excludeTwoWheelers && s.vehicleScope === 'TWO_WHEELER_ONLY') return false;
    if (connUp && !s.connectorCodes.some((c) => c === connUp)) return false;
    if (f.currentType && !s.currentTypes.includes(f.currentType)) return false;
    if (f.minKw !== undefined && (s.maxPowerKw === null || s.maxPowerKw < f.minKw)) return false;
    if (f.maxKw !== undefined && (s.maxPowerKw === null || s.maxPowerKw > f.maxKw)) return false;
    if (f.availability && s.liveAvailability !== f.availability) return false;
    if (stateLow && !(s.state ?? '').toLowerCase().includes(stateLow)) return false;
    if (cityLow && !(s.city ?? '').toLowerCase().includes(cityLow) && !(s.district ?? '').toLowerCase().includes(cityLow)) {
      return false;
    }
    if (opLow && !s.operatorName.toLowerCase().includes(opLow)) return false;
    if (srcLow && !s.sourceNames.some((n) => n.toLowerCase().includes(srcLow))) return false;
    if (qLow) {
      const hay = `${s.name} ${s.operatorName} ${s.city ?? ''} ${s.district ?? ''} ${s.state ?? ''} ${s.fullAddress ?? ''}`.toLowerCase();
      if (!hay.includes(qLow)) return false;
    }
    return true;
  });
}

export function findNearbyUnified(
  lat: number,
  lng: number,
  radiusKm: number,
  filters: UnifiedStationFilter = {},
): Array<UnifiedStationRecord & { distanceKm: number }> {
  const base = filterUnifiedStations(loadUnifiedStations(), filters);
  const results: Array<UnifiedStationRecord & { distanceKm: number }> = [];
  const limit = Math.min(Math.max(filters.limit ?? 100, 1), 500);

  for (const s of base) {
    const d = haversineKm(lat, lng, s.lat, s.lng);
    if (d <= radiusKm) {
      results.push({ ...s, distanceKm: Math.round(d * 100) / 100 });
    }
  }
  results.sort((a, b) => a.distanceKm - b.distanceKm);
  return results.slice(0, limit);
}

export function findNearRouteUnified(
  coordinates: Array<[number, number]>,
  corridorKm = 20,
  filters: UnifiedStationFilter = {},
): Array<UnifiedStationRecord & { lateralKm: number; distanceFromOriginKm: number }> {
  if (coordinates.length < 2) return [];
  const base = filterUnifiedStations(loadUnifiedStations(), filters);
  const cumKm = computeCumulativeDistancesKm(coordinates);
  const limit = Math.min(Math.max(filters.limit ?? 200, 1), 500);

  // Quick bounding-box pre-filter for speed across 40k+ stations
  let minLat = Infinity, maxLat = -Infinity, minLng = Infinity, maxLng = -Infinity;
  for (const [lng, lat] of coordinates) {
    if (lat < minLat) minLat = lat;
    if (lat > maxLat) maxLat = lat;
    if (lng < minLng) minLng = lng;
    if (lng > maxLng) maxLng = lng;
  }
  const padDeg = Math.max(0.15, corridorKm / 100);
  const out: Array<UnifiedStationRecord & { lateralKm: number; distanceFromOriginKm: number }> = [];

  for (const s of base) {
    if (
      s.lat < minLat - padDeg ||
      s.lat > maxLat + padDeg ||
      s.lng < minLng - padDeg ||
      s.lng > maxLng + padDeg
    ) {
      continue;
    }
    const proj = projectPointOntoPolyline(s.lat, s.lng, coordinates, cumKm);
    if (proj.lateralKm <= corridorKm) {
      out.push({
        ...s,
        lateralKm: Math.round(proj.lateralKm * 10) / 10,
        distanceFromOriginKm: Math.round(proj.distanceFromOriginKm * 10) / 10,
      });
    }
  }
  out.sort((a, b) => a.distanceFromOriginKm - b.distanceFromOriginKm);
  return out.slice(0, limit);
}

export function getUnifiedFilterOptions() {
  const stations = loadUnifiedStations();
  const states = new Map<string, number>();
  const operators = new Map<string, number>();
  const connectors = new Map<string, number>();
  const sources = new Map<string, number>();
  let acCount = 0;
  let dcCount = 0;
  let liveCount = 0;

  for (const s of stations) {
    if (s.state) states.set(s.state, (states.get(s.state) ?? 0) + 1);
    if (s.operatorName) operators.set(s.operatorName, (operators.get(s.operatorName) ?? 0) + 1);
    for (const c of s.connectorCodes) connectors.set(c, (connectors.get(c) ?? 0) + 1);
    for (const src of s.sourceNames) sources.set(src, (sources.get(src) ?? 0) + 1);
    if (s.currentTypes.includes('AC')) acCount += 1;
    if (s.currentTypes.includes('DC')) dcCount += 1;
    if (s.hasLiveStatus) liveCount += 1;
  }

  return {
    totalStations: stations.length,
    generatedAt: getUnifiedGeneratedAt() || null,
    states: Array.from(states.entries())
      .sort((a, b) => b[1] - a[1])
      .map(([name, count]) => ({ name, count })),
    operators: Array.from(operators.entries())
      .sort((a, b) => b[1] - a[1])
      .slice(0, 60)
      .map(([name, count]) => ({ name, count })),
    connectors: Array.from(connectors.entries())
      .sort((a, b) => b[1] - a[1])
      .map(([code, count]) => ({ code, count })),
    sources: Array.from(sources.entries())
      .sort((a, b) => b[1] - a[1])
      .map(([name, count]) => ({ name, count })),
    currentTypes: [
      { code: 'DC', count: dcCount },
      { code: 'AC', count: acCount },
    ],
    powerTiersKw: [0, 7, 22, 30, 50, 60, 120, 180],
    liveStatusStations: liveCount,
    freshnessSummary:
      liveCount > 0
        ? `${liveCount} stations have operator-provided live status.`
        : 'Static & community datasets only — live plug status is UNKNOWN until an OCPI/CPO feed is connected.',
  };
}
