import { createHash } from 'node:crypto';
import { loadLocalOcmStations } from '../../charging-providers/local-ocm-cache.js';
import {
  canonicalOperator,
  inferVehicleScope,
  isValidIndiaCoord,
  normalizeStateName,
  normalizeWhitespace,
  parseInrPrice,
  sanitizePowerKw,
  summarizeConnectors,
} from '../normalize.js';
import type { SourceIngestionResult, UnifiedConnector, UnifiedStationRecord } from '../types.js';

const SOURCE_NAME = 'Open Charge Map';
const LICENSE = 'CC BY 4.0';
const ATTRIBUTION = 'Open Charge Map contributors (openchargemap.org, CC BY 4.0)';

export function ingestOpenChargeMapLocal(): SourceIngestionResult {
  const fetchedAt = new Date().toISOString();
  const cached = loadLocalOcmStations();
  if (cached.length === 0) {
    return {
      sourceName: SOURCE_NAME,
      license: LICENSE,
      attribution: ATTRIBUTION,
      status: 'SKIPPED',
      recordsFetched: 0,
      recordsAccepted: 0,
      recordsRejected: 0,
      notes: 'Local india-ocm-stations.json not found. Run npm run sync:ocm with OPEN_CHARGE_MAP_API_KEY first.',
      error: null,
      fetchedAt,
      records: [],
    };
  }

  const records: UnifiedStationRecord[] = [];
  let rejected = 0;

  for (const r of cached) {
    if (!isValidIndiaCoord(r.lat, r.lng)) {
      rejected += 1;
      continue;
    }
    const operatorName = canonicalOperator(r.operatorName);
    const name = normalizeWhitespace(r.name) || `${operatorName} (OCM)`;
    const connectors: UnifiedConnector[] = r.connectors.map((c) => ({
      connectorCode: c.connectorCode,
      rawType: c.displayName,
      currentType: c.currentType,
      powerKw: sanitizePowerKw(c.maxPowerKw),
      count: Math.max(1, c.count || 1),
    }));
    const summary = summarizeConnectors(connectors);
    const pricingText = normalizeWhitespace(r.priceText) || null;
    const pricePerKwhInr = r.pricePerKwhInr ?? parseInrPrice(pricingText);
    const sourceStationId = r.externalId;

    records.push({
      id: `in_${createHash('sha1').update(`${SOURCE_NAME}:${sourceStationId}`).digest('hex').slice(0, 12)}`,
      name,
      operatorName,
      networkName: operatorName !== 'Unknown operator' ? operatorName : null,
      fullAddress: normalizeWhitespace(r.address) || null,
      state: normalizeStateName(r.state),
      district: null,
      city: normalizeWhitespace(r.city) || null,
      postcode: null,
      lat: r.lat,
      lng: r.lng,
      connectors,
      connectorCodes: summary.connectorCodes,
      currentTypes: summary.currentTypes,
      totalConnectors: summary.totalConnectors,
      acPoints: connectors.filter((c) => c.currentType === 'AC').reduce((sum, c) => sum + c.count, 0) || null,
      dcPoints: connectors.filter((c) => c.currentType === 'DC').reduce((sum, c) => sum + c.count, 0) || null,
      maxPowerKw: summary.maxPowerKw,
      pricingText,
      pricePerKwhInr,
      operationalStatus: r.currentStatus,
      liveAvailability: 'UNKNOWN',
      hasLiveStatus: false,
      openingHours: r.operatingHoursText ?? null,
      amenities: [],
      contactPhone: null,
      sourceUrl: `https://openchargemap.org/site/poi/details/${r.externalId.replace('ocm:', '')}`,
      vehicleScope: inferVehicleScope(operatorName, name, connectors),
      locationQuality: 'ok',
      dataFreshnessTier: 'COMMUNITY',
      dataConfidence: 'MEDIUM',
      sourceNames: [SOURCE_NAME],
      sourceCount: 1,
      sourceRecords: [
        {
          sourceName: SOURCE_NAME,
          sourceStationId,
          sourceLicense: LICENSE,
          attribution: ATTRIBUTION,
          trustTier: 3, // Community crowdsourced
          rawName: name,
          rawOperator: r.operatorName,
          rawAddress: r.address,
          rawLat: r.lat,
          rawLng: r.lng,
          sourceUpdatedAt: r.lastUpdatedAt,
          sourceUrl: `https://openchargemap.org/site/poi/details/${r.externalId.replace('ocm:', '')}`,
        },
      ],
      lastUpdatedAt: r.lastUpdatedAt,
      lastVerifiedAt: null,
    });
  }

  return {
    sourceName: SOURCE_NAME,
    license: LICENSE,
    attribution: ATTRIBUTION,
    status: 'OK',
    recordsFetched: cached.length,
    recordsAccepted: records.length,
    recordsRejected: rejected,
    notes: 'Loaded from verified local Open Charge Map India cache (CC BY 4.0; live plug status UNKNOWN).',
    error: null,
    fetchedAt,
    records,
  };
}
