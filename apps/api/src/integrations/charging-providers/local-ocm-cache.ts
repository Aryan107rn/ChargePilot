import { existsSync, readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { OptimizerStationCandidate } from '../../modules/charging-optimizer/optimizer.js';
import type { ExternalStationRecord } from './types.js';

const __dirname = dirname(fileURLToPath(import.meta.url));
export const OCM_CACHE_PATH = resolve(__dirname, '../../../data/india-ocm-stations.json');

let cachedRecords: ExternalStationRecord[] | null = null;
let cachedAtMtime = 0;

export function loadLocalOcmStations(): ExternalStationRecord[] {
  if (!existsSync(OCM_CACHE_PATH)) return [];
  try {
    const raw = readFileSync(OCM_CACHE_PATH, 'utf8');
    const parsed = JSON.parse(raw) as { stations?: ExternalStationRecord[]; fetchedAt?: string };
    const mtime = Date.parse(parsed.fetchedAt ?? '') || 1;
    if (cachedRecords && cachedAtMtime === mtime) return cachedRecords;
    cachedRecords = Array.isArray(parsed.stations) ? parsed.stations : [];
    cachedAtMtime = mtime;
    return cachedRecords;
  } catch {
    return [];
  }
}

export function getLocalOcmOptimizerCandidates(): OptimizerStationCandidate[] {
  const records = loadLocalOcmStations();
  return records
    .filter((r) => r.vehicleScope !== 'TWO_WHEELER_ONLY')
    .map((r) => ({
      id: r.externalId,
      name: r.name,
      operatorName: r.operatorName,
      city: r.city,
      lat: r.lat,
      lng: r.lng,
      connectorCodes:
        r.connectors.length > 0
          ? Array.from(new Set(r.connectors.map((c) => c.connectorCode)))
          : ['CCS2'],
      maxPowerKw: r.connectors.reduce<number | null>((acc, c) => {
        const kw = c.maxPowerKw !== null && Number.isFinite(c.maxPowerKw) && c.maxPowerKw > 0 && c.maxPowerKw <= 500
          ? c.maxPowerKw
          : null;
        return kw === null ? acc : acc === null ? kw : Math.max(acc, kw);
      }, null),
      pricePerKwhInr: r.pricePerKwhInr,
      currentStatus: r.currentStatus,
      reliabilityScore: null,
      isSimulated: false,
    }));
}
