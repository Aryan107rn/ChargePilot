import dotenv from 'dotenv';
import { mkdir, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
dotenv.config({ path: resolve(__dirname, '../../../../.env') });
dotenv.config(); // fallback to local cwd .env if present
import { getConfig } from '../config/env.js';
import { OCM_CACHE_PATH } from '../integrations/charging-providers/local-ocm-cache.js';
import { mapOcmPoi } from '../integrations/charging-providers/open-charge-map.adapter.js';
import type { ExternalStationRecord } from '../integrations/charging-providers/types.js';

/**
 * Downloads India EV charging station registry from the official Open Charge Map API (countrycode=IN)
 * using the user's free OPEN_CHARGE_MAP_API_KEY and saves a clean normalized local cache.
 *
 * Usage:
 *   1. Get a free API key at https://openchargemap.org/site/develop/api
 *   2. Add OPEN_CHARGE_MAP_API_KEY=your_key to .env
 *   3. Run: npm run sync:ocm
 */
async function syncOcmIndia(): Promise<void> {
  const cfg = getConfig();
  const apiKey = cfg.OPEN_CHARGE_MAP_API_KEY?.trim();
  if (!apiKey) {
    console.error('Missing OPEN_CHARGE_MAP_API_KEY in .env.');
    console.error('Get a free key at https://openchargemap.org/site/develop/api and re-run: npm run sync:ocm');
    process.exit(1);
  }

  const url = `${cfg.OPEN_CHARGE_MAP_BASE_URL}/poi/?output=json&countrycode=IN&maxresults=10000&compact=false&verbose=false`;
  console.log('Fetching India EV charging stations from Open Charge Map API...');

  const res = await fetch(url, {
    headers: {
      'X-API-Key': apiKey,
      'User-Agent': 'ChargePilot-India-EV/0.2',
    },
    signal: AbortSignal.timeout(45_000),
  });

  if (!res.ok) {
    throw new Error(`Open Charge Map API returned HTTP ${res.status}. Verify your API key.`);
  }

  const raw = (await res.json()) as Parameters<typeof mapOcmPoi>[0][];
  const stations: ExternalStationRecord[] = [];
  for (const poi of Array.isArray(raw) ? raw : []) {
    const mapped = mapOcmPoi(poi);
    if (mapped) stations.push(mapped);
  }

  await mkdir(dirname(OCM_CACHE_PATH), { recursive: true });
  await writeFile(
    OCM_CACHE_PATH,
    JSON.stringify(
      {
        source: 'Open Charge Map API (countrycode=IN)',
        attribution: 'Open Charge Map (CC BY 4.0) — live EVSE availability is UNKNOWN.',
        fetchedAt: new Date().toISOString(),
        totalCount: stations.length,
        stations,
      },
      null,
      2,
    ),
    'utf8',
  );

  console.log(`Saved ${stations.length} Open Charge Map India stations to ${OCM_CACHE_PATH}`);
}

syncOcmIndia().catch((err) => {
  console.error('OCM sync failed:', err instanceof Error ? err.message : err);
  process.exit(1);
});
