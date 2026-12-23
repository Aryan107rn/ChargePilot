import { existsSync, readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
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
import type { SourceIngestionResult, UnifiedStationRecord } from '../types.js';

const SOURCE_NAME = 'dataful.in/datasets/23369 (BEE)';
const LICENSE = 'Dataful / BEE attribution (verify downloaded package licence)';
const ATTRIBUTION = 'Dataful dataset #23369 — Bureau of Energy Efficiency (BEE) India EV charging stations.';

/**
 * Dataful dataset #23369 serves downloads through its interactive web UI / account flow
 * and does NOT expose a direct unauthenticated JSON/CSV endpoint.
 * Never scrape or bypass login walls: support optional manual file import via `--dataful-file <path>`.
 */
export function ingestDatafulDataset(localFilePath?: string): SourceIngestionResult {
  const fetchedAt = new Date().toISOString();
  if (!localFilePath || !existsSync(localFilePath)) {
    return {
      sourceName: SOURCE_NAME,
      license: LICENSE,
      attribution: ATTRIBUTION,
      status: 'UNAVAILABLE',
      recordsFetched: 0,
      recordsAccepted: 0,
      recordsRejected: 0,
      notes:
        'No direct unauthenticated download URL is exposed by https://dataful.in/datasets/23369/. Download the CSV/JSON manually from Dataful and pass --dataful-file <path> to import it. (Official BEE data is already imported via shrinivas-sn/ev-charging-stations-api.)',
      error: localFilePath ? `File not found: ${localFilePath}` : 'Manual download / auth required on Dataful web portal',
      fetchedAt,
      records: [],
    };
  }

  try {
    const raw = readFileSync(localFilePath, 'utf8');
    const parsed = JSON.parse(raw) as Array<Record<string, unknown>>;
    const rows = Array.isArray(parsed) ? parsed : [];
    const records: UnifiedStationRecord[] = [];
    let rejected = 0;

    for (let i = 0; i < rows.length; i++) {
      const r = rows[i]!;
      const lat = Number(r.latitude ?? r.lat);
      const lng = Number(r.longitude ?? r.lng);
      if (!isValidIndiaCoord(lat, lng)) {
        rejected += 1;
        continue;
      }
      const operatorName = canonicalOperator(String(r.operator ?? r.network ?? ''));
      const name = normalizeWhitespace(String(r.name ?? r.station_name ?? operatorName));
      const mapped = mapConnectorStandard(String(r.connector_type ?? r.type ?? 'CCS2'));
      const connectors = [
        {
          connectorCode: mapped.code,
          rawType: String(r.connector_type ?? r.type ?? mapped.code),
          currentType: mapped.currentType,
          powerKw: sanitizePowerKw(r.power_kw ?? r.max_power_kw),
          count: 1,
        },
      ];
      const summary = summarizeConnectors(connectors);
      const sourceStationId = String(r.id ?? `df_${i}`);

      records.push({
        id: `in_${createHash('sha1').update(`${SOURCE_NAME}:${sourceStationId}`).digest('hex').slice(0, 12)}`,
        name,
        operatorName,
        networkName: operatorName,
        fullAddress: normalizeWhitespace(String(r.address ?? '')) || null,
        state: normalizeStateName(String(r.state ?? '')),
        district: normalizeWhitespace(String(r.district ?? '')) || null,
        city: normalizeWhitespace(String(r.city ?? '')) || null,
        postcode: null,
        lat,
        lng,
        connectors,
        connectorCodes: summary.connectorCodes,
        currentTypes: summary.currentTypes,
        totalConnectors: summary.totalConnectors,
        acPoints: null,
        dcPoints: null,
        maxPowerKw: summary.maxPowerKw,
        pricingText: null,
        pricePerKwhInr: null,
        operationalStatus: 'UNKNOWN',
        liveAvailability: 'UNKNOWN',
        hasLiveStatus: false,
        openingHours: null,
        amenities: [],
        contactPhone: null,
        sourceUrl: 'https://dataful.in/datasets/23369/',
        vehicleScope: inferVehicleScope(operatorName, name, connectors),
        locationQuality: 'ok',
        dataFreshnessTier: 'STATIC',
        dataConfidence: 'MEDIUM',
        sourceNames: [SOURCE_NAME],
        sourceCount: 1,
        sourceRecords: [
          {
            sourceName: SOURCE_NAME,
            sourceStationId,
            sourceLicense: LICENSE,
            attribution: ATTRIBUTION,
            trustTier: 2,
            rawName: name,
            rawOperator: operatorName,
            rawAddress: normalizeWhitespace(String(r.address ?? '')) || null,
            rawLat: lat,
            rawLng: lng,
            sourceUpdatedAt: null,
            sourceUrl: 'https://dataful.in/datasets/23369/',
          },
        ],
        lastUpdatedAt: null,
        lastVerifiedAt: null,
      });
    }

    return {
      sourceName: SOURCE_NAME,
      license: LICENSE,
      attribution: ATTRIBUTION,
      status: 'OK',
      recordsFetched: rows.length,
      recordsAccepted: records.length,
      recordsRejected: rejected,
      notes: `Imported from local Dataful file: ${localFilePath}`,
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
      notes: 'Unable to parse Dataful file (expected JSON array).',
      error: err instanceof Error ? err.message : 'Unknown error',
      fetchedAt,
      records: [],
    };
  }
}
