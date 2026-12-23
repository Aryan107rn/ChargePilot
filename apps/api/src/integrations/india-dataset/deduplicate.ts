import { createHash } from 'node:crypto';
import { haversineKm } from '../charging-providers/resilient-fetch.js';
import { summarizeConnectors, tokenJaccard } from './normalize.js';
import type { DataConfidence, UnifiedConnector, UnifiedStationRecord } from './types.js';

const GRID_DEG = 0.002; // ~220 m cells

function cellKey(lat: number, lng: number): string {
  return `${Math.floor(lat / GRID_DEG)}:${Math.floor(lng / GRID_DEG)}`;
}

function makeUnifiedId(first: UnifiedStationRecord): string {
  const seed = `${first.sourceNames[0] ?? 'src'}:${first.sourceRecords[0]?.sourceStationId ?? `${first.lat},${first.lng}`}`;
  return `in_${createHash('sha1').update(seed).digest('hex').slice(0, 12)}`;
}

function pickTimestampNewest(a: string | null, b: string | null): string | null {
  if (!a) return b;
  if (!b) return a;
  const ta = Date.parse(a);
  const tb = Date.parse(b);
  if (!Number.isFinite(ta)) return b;
  if (!Number.isFinite(tb)) return a;
  return tb > ta ? b : a;
}

function isNewerOrHigherTrust(candidate: UnifiedStationRecord, existing: UnifiedStationRecord): boolean {
  const candTier = Math.min(...candidate.sourceRecords.map((r) => r.trustTier));
  const existTier = Math.min(...existing.sourceRecords.map((r) => r.trustTier));
  if (candTier < existTier) return true;
  if (candTier > existTier) return false;
  const ct = candidate.lastUpdatedAt ? Date.parse(candidate.lastUpdatedAt) : 0;
  const et = existing.lastUpdatedAt ? Date.parse(existing.lastUpdatedAt) : 0;
  return ct > et;
}

function mergeConnectors(a: UnifiedConnector[], b: UnifiedConnector[]): UnifiedConnector[] {
  const map = new Map<string, UnifiedConnector>();
  for (const c of [...a, ...b]) {
    const key = `${c.connectorCode}:${c.currentType}:${c.powerKw ?? 'na'}`;
    const prev = map.get(key);
    if (!prev) {
      map.set(key, { ...c });
    } else {
      prev.count = Math.max(prev.count, c.count);
    }
  }
  return Array.from(map.values());
}

function shouldMerge(existing: UnifiedStationRecord, incoming: UnifiedStationRecord): boolean {
  // 1. Exact same source station ID always updates/merges
  for (const incRec of incoming.sourceRecords) {
    if (
      existing.sourceRecords.some(
        (exRec) =>
          exRec.sourceName === incRec.sourceName &&
          exRec.sourceStationId === incRec.sourceStationId,
      )
    ) {
      return true;
    }
  }

  const distM = haversineKm(existing.lat, existing.lng, incoming.lat, incoming.lng) * 1000;
  if (distM > 140) return false;

  const sameOp =
    existing.operatorName.toLowerCase() === incoming.operatorName.toLowerCase() &&
    existing.operatorName !== 'Unknown operator';

  // 2. Same operator within 45 m — safe merge
  if (sameOp && distM <= 45) return true;

  // 3. Very close (< 25 m) AND at least moderate name/address overlap (never blindly merge two different operators sharing a mall unless names agree)
  const nameSim = tokenJaccard(existing.name, incoming.name);
  const addrSim =
    existing.fullAddress && incoming.fullAddress
      ? tokenJaccard(existing.fullAddress, incoming.fullAddress)
      : 0;

  if (sameOp && distM <= 120 && (nameSim >= 0.45 || addrSim >= 0.4)) return true;
  if (distM <= 35 && (nameSim >= 0.55 || addrSim >= 0.55)) return true;
  if (distM <= 120 && nameSim >= 0.72) return true;

  return false;
}

function computeConfidence(rec: UnifiedStationRecord): DataConfidence {
  if (rec.locationQuality === 'suspect') return 'LOW';
  if (rec.sourceCount >= 2) return 'HIGH';
  const minTier = Math.min(...rec.sourceRecords.map((r) => r.trustTier));
  if (minTier <= 2) return 'MEDIUM';
  return 'LOW';
}

function mergeRecords(target: UnifiedStationRecord, incoming: UnifiedStationRecord): void {
  const preferIncoming = isNewerOrHigherTrust(incoming, target);

  // Merge non-null text fields without overwriting rich data with empty/worse values
  if (preferIncoming) {
    if (incoming.name && incoming.name.length >= 3) target.name = incoming.name;
    if (incoming.operatorName && incoming.operatorName !== 'Unknown operator') {
      target.operatorName = incoming.operatorName;
    }
    if (incoming.fullAddress && incoming.fullAddress.length > (target.fullAddress?.length ?? 0) * 0.7) {
      target.fullAddress = incoming.fullAddress;
    }
  } else {
    if ((!target.name || target.name === 'Charging Station') && incoming.name) target.name = incoming.name;
    if (target.operatorName === 'Unknown operator' && incoming.operatorName !== 'Unknown operator') {
      target.operatorName = incoming.operatorName;
    }
    if (!target.fullAddress && incoming.fullAddress) target.fullAddress = incoming.fullAddress;
  }

  if (!target.networkName && incoming.networkName) target.networkName = incoming.networkName;
  if (!target.state && incoming.state) target.state = incoming.state;
  if (!target.district && incoming.district) target.district = incoming.district;
  if (!target.city && incoming.city) target.city = incoming.city;
  if (!target.postcode && incoming.postcode) target.postcode = incoming.postcode;
  if (!target.pricingText && incoming.pricingText) target.pricingText = incoming.pricingText;
  if (target.pricePerKwhInr === null && incoming.pricePerKwhInr !== null) {
    target.pricePerKwhInr = incoming.pricePerKwhInr;
  }
  if (!target.openingHours && incoming.openingHours) target.openingHours = incoming.openingHours;
  if (!target.contactPhone && incoming.contactPhone) target.contactPhone = incoming.contactPhone;
  if (!target.sourceUrl && incoming.sourceUrl) target.sourceUrl = incoming.sourceUrl;

  if (incoming.amenities.length > 0) {
    target.amenities = Array.from(new Set([...target.amenities, ...incoming.amenities]));
  }

  // Connectors & point counts
  target.connectors = mergeConnectors(target.connectors, incoming.connectors);
  const summary = summarizeConnectors(target.connectors);
  target.connectorCodes = summary.connectorCodes;
  target.currentTypes = summary.currentTypes;
  target.totalConnectors = Math.max(target.totalConnectors, summary.totalConnectors, incoming.totalConnectors);
  target.maxPowerKw =
    target.maxPowerKw !== null && incoming.maxPowerKw !== null
      ? Math.max(target.maxPowerKw, incoming.maxPowerKw)
      : target.maxPowerKw ?? incoming.maxPowerKw;

  if (incoming.acPoints !== null) {
    target.acPoints = Math.max(target.acPoints ?? 0, incoming.acPoints);
  }
  if (incoming.dcPoints !== null) {
    target.dcPoints = Math.max(target.dcPoints ?? 0, incoming.dcPoints);
  }

  // Live availability only when genuinely provided
  if (incoming.hasLiveStatus && !target.hasLiveStatus) {
    target.hasLiveStatus = true;
    target.liveAvailability = incoming.liveAvailability;
    target.operationalStatus = incoming.operationalStatus;
    target.dataFreshnessTier = 'OPERATOR_LIVE';
  }

  // Vehicle scope: if either source shows 4W compatibility, keep CAR_OR_UNKNOWN
  if (target.vehicleScope === 'TWO_WHEELER_ONLY' && incoming.vehicleScope === 'CAR_OR_UNKNOWN') {
    target.vehicleScope = 'CAR_OR_UNKNOWN';
  }

  // Provenance preservation
  for (const srcRec of incoming.sourceRecords) {
    const exists = target.sourceRecords.some(
      (r) => r.sourceName === srcRec.sourceName && r.sourceStationId === srcRec.sourceStationId,
    );
    if (!exists) target.sourceRecords.push(srcRec);
  }
  target.sourceNames = Array.from(new Set([...target.sourceNames, ...incoming.sourceNames]));
  target.sourceCount = target.sourceNames.length;

  target.lastUpdatedAt = pickTimestampNewest(target.lastUpdatedAt, incoming.lastUpdatedAt);
  target.lastVerifiedAt = pickTimestampNewest(target.lastVerifiedAt, incoming.lastVerifiedAt);
  target.dataConfidence = computeConfidence(target);
}

export function deduplicateStations(records: UnifiedStationRecord[]): {
  unified: UnifiedStationRecord[];
  mergedCount: number;
} {
  const grid = new Map<string, UnifiedStationRecord[]>();
  const bySourceId = new Map<string, UnifiedStationRecord>();
  const unified: UnifiedStationRecord[] = [];
  let mergedCount = 0;

  for (const raw of records) {
    // 1. Check exact source station id first
    let matched: UnifiedStationRecord | undefined;
    for (const sr of raw.sourceRecords) {
      const hit = bySourceId.get(`${sr.sourceName}:${sr.sourceStationId}`);
      if (hit) {
        matched = hit;
        break;
      }
    }

    // 2. Check spatial neighbors in 3x3 grid cells (~440 m window)
    if (!matched) {
      const cx = Math.floor(raw.lat / GRID_DEG);
      const cy = Math.floor(raw.lng / GRID_DEG);
      outer: for (let dx = -1; dx <= 1; dx++) {
        for (let dy = -1; dy <= 1; dy++) {
          const bucket = grid.get(`${cx + dx}:${cy + dy}`);
          if (!bucket) continue;
          for (const candidate of bucket) {
            if (shouldMerge(candidate, raw)) {
              matched = candidate;
              break outer;
            }
          }
        }
      }
    }

    if (matched) {
      mergeRecords(matched, raw);
      for (const sr of raw.sourceRecords) {
        bySourceId.set(`${sr.sourceName}:${sr.sourceStationId}`, matched);
      }
      mergedCount += 1;
      continue;
    }

    const cloned: UnifiedStationRecord = {
      ...raw,
      id: raw.id || makeUnifiedId(raw),
      connectors: raw.connectors.map((c) => ({ ...c })),
      connectorCodes: [...raw.connectorCodes],
      currentTypes: [...raw.currentTypes],
      amenities: [...raw.amenities],
      sourceNames: [...raw.sourceNames],
      sourceRecords: raw.sourceRecords.map((sr) => ({ ...sr })),
    };
    cloned.sourceCount = cloned.sourceNames.length;
    cloned.dataConfidence = computeConfidence(cloned);

    unified.push(cloned);
    const ck = cellKey(cloned.lat, cloned.lng);
    const arr = grid.get(ck);
    if (arr) arr.push(cloned);
    else grid.set(ck, [cloned]);
    for (const sr of cloned.sourceRecords) {
      bySourceId.set(`${sr.sourceName}:${sr.sourceStationId}`, cloned);
    }
  }

  return { unified, mergedCount };
}
