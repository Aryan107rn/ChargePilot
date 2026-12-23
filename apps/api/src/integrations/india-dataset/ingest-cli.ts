import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';
import { deduplicateStations } from './deduplicate.js';
import { ingestBeeStations } from './sources/bee-stations.adapter.js';
import { ingestDatafulDataset } from './sources/dataful.adapter.js';
import { ingestOpenChargeMapLocal } from './sources/open-charge-map.adapter.js';
import { ingestReclaimChennai } from './sources/reclaim-chennai.adapter.js';
import type { IngestionSummaryReport } from './types.js';

const __dirname = dirname(fileURLToPath(import.meta.url));
dotenv.config({ path: resolve(__dirname, '../../../../../.env') });

export const UNIFIED_STATIONS_PATH = resolve(__dirname, '../../../data/india-unified-stations.json');
export const INGESTION_REPORT_PATH = resolve(__dirname, '../../../data/india-ingestion-report.json');

async function main() {
  const args = process.argv.slice(2);
  const datafulIdx = args.indexOf('--dataful-file');
  const datafulFile = datafulIdx >= 0 ? args[datafulIdx + 1] : undefined;

  console.log('=== ChargePilot India EV Station Data System Ingestion ===');
  console.log('Fetching free public datasets (no paid APIs, no scraping)...\n');

  const [reclaimRes, beeRes] = await Promise.all([
    ingestReclaimChennai(),
    ingestBeeStations(),
  ]);
  const ocmRes = ingestOpenChargeMapLocal();
  const datafulRes = ingestDatafulDataset(datafulFile);

  const sourceResults = [beeRes, reclaimRes, ocmRes, datafulRes];

  for (const r of sourceResults) {
    console.log(
      `[${r.status}] ${r.sourceName}: fetched=${r.recordsFetched} accepted=${r.recordsAccepted} rejected=${r.recordsRejected}` +
        (r.error ? ` (error: ${r.error})` : ''),
    );
  }

  // Order official BEE first (trustTier=1), then reclaimchennai (trustTier=2), then OCM (trustTier=3)
  const combinedRaw = [
    ...beeRes.records,
    ...reclaimRes.records,
    ...ocmRes.records,
    ...datafulRes.records,
  ];

  console.log(`\nDeduplicating ${combinedRaw.length} raw station records across India...`);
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

  const report: IngestionSummaryReport = {
    generatedAt: new Date().toISOString(),
    sources: sourceResults.map(({ records: _r, ...meta }) => meta),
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
      'All currently integrated open sources are static/community datasets. liveAvailability is strictly UNKNOWN until an OCPI/CPO live feed is connected.',
  };

  mkdirSync(dirname(UNIFIED_STATIONS_PATH), { recursive: true });
  writeFileSync(
    UNIFIED_STATIONS_PATH,
    JSON.stringify({ generatedAt: report.generatedAt, count: unified.length, stations: unified }),
    'utf8',
  );
  writeFileSync(INGESTION_REPORT_PATH, JSON.stringify(report, null, 2), 'utf8');

  console.log('\n=== Unified India EV Dataset Summary ===');
  console.log(`Total raw accepted:      ${report.totalRawAccepted}`);
  console.log(`Merged duplicates:       ${report.totalMergedDuplicates}`);
  console.log(`Unified stations saved:  ${report.totalUnifiedStations}`);
  console.log(`  Car-compatible (4W):   ${report.carCompatibleStations}`);
  console.log(`  2W/3W-only:            ${report.twoWheelerOnlyStations}`);
  console.log(`  Multi-source verified: ${report.multiSourceVerifiedStations}`);
  console.log(`  Known power (kW):      ${report.stationsWithKnownPower}`);
  console.log(`  Known pricing:         ${report.stationsWithKnownPricing}`);
  console.log(`States/UTs covered:      ${report.statesCovered}`);
  console.log(`Unique operators:        ${report.operatorsCovered}`);
  console.log(`\nSaved dataset: ${UNIFIED_STATIONS_PATH}`);
  console.log(`Saved report:  ${INGESTION_REPORT_PATH}`);
}

main().catch((err) => {
  console.error('Ingestion failed:', err);
  process.exit(1);
});
