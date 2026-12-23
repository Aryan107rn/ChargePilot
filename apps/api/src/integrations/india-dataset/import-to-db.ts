import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';
import { sql } from 'drizzle-orm';
import { getDb, closeDb } from '../../db/client.js';
import { loadUnifiedStations } from './store.js';

const __dirname = dirname(fileURLToPath(import.meta.url));
dotenv.config({ path: resolve(__dirname, '../../../../../.env') });

/**
 * Idempotent PostgreSQL + PostGIS importer for ChargePilot's unified India EV dataset.
 * Uses Drizzle ORM + raw SQL PostGIS geography points (ST_SetSRID(ST_MakePoint(lng, lat), 4326)::geography).
 * Preserves provenance in `station_source_records` and logs stats in `ingestion_runs`.
 */
async function main() {
  const stations = loadUnifiedStations();
  if (stations.length === 0) {
    console.error('No unified dataset found. Run `npm run sync:india-stations` first.');
    process.exit(1);
  }

  const db = getDb();
  const runRes = await db.execute<{ id: string }>(sql`
    INSERT INTO ingestion_runs (source_name, status, records_fetched)
    VALUES ('india-unified-import', 'RUNNING', ${stations.length})
    RETURNING id
  `);
  const runId = runRes.rows?.[0]?.id;

  // Ensure canonical data sources exist
  const sourceMap = new Map<string, string>();
  const uniqueSources = new Set<string>();
  for (const s of stations) {
    for (const sr of s.sourceRecords) uniqueSources.add(sr.sourceName);
  }

  for (const name of uniqueSources) {
    const srcType = name.includes('Open Charge Map') ? 'COMMUNITY' : 'OSM';
    const res = await db.execute(sql`
      INSERT INTO data_sources (name, source_type, trust_tier)
      VALUES (${name}, ${srcType}, 2)
      ON CONFLICT (name) DO UPDATE SET name = EXCLUDED.name
      RETURNING id
    `);
    const id = (res.rows?.[0] as { id?: string } | undefined)?.id;
    if (id) sourceMap.set(name, id);
  }

  let inserted = 0;
  let errors = 0;

  for (const s of stations) {
    try {
      const primarySrc = s.sourceRecords[0];
      const primarySrcId = primarySrc ? sourceMap.get(primarySrc.sourceName) : undefined;
      if (!primarySrcId) continue;

      const res = await db.execute(sql`
        INSERT INTO charging_stations (
          operator_name, external_id, source_id, name, lat, lng, location,
          address, city, district, state, postcode, pricing_text, contact_phone,
          source_url, amenities_json, ac_points, dc_points, total_points,
          has_live_status, data_freshness_tier, data_confidence, source_count,
          location_quality, vehicle_scope, current_status, last_verified_at,
          is_simulated, unified_key
        ) VALUES (
          ${s.operatorName},
          ${s.id},
          ${primarySrcId}::uuid,
          ${s.name},
          ${s.lat},
          ${s.lng},
          ST_SetSRID(ST_MakePoint(${s.lng}, ${s.lat}), 4326)::geography,
          ${s.fullAddress ?? `${s.lat.toFixed(4)}, ${s.lng.toFixed(4)}`},
          ${s.city ?? 'India'},
          ${s.district},
          ${s.state ?? 'India'},
          ${s.postcode},
          ${s.pricingText},
          ${s.contactPhone},
          ${s.sourceUrl},
          ${JSON.stringify(s.amenities)}::jsonb,
          ${s.acPoints},
          ${s.dcPoints},
          ${s.totalConnectors},
          ${s.hasLiveStatus},
          ${s.dataFreshnessTier}::station_freshness_tier,
          ${s.dataConfidence}::confidence_level,
          ${s.sourceCount},
          ${s.locationQuality},
          ${s.vehicleScope},
          ${s.operationalStatus}::station_status,
          ${s.lastVerifiedAt ? new Date(s.lastVerifiedAt).toISOString() : null},
          FALSE,
          ${s.id}
        )
        ON CONFLICT (unified_key) DO UPDATE SET
          name = EXCLUDED.name,
          operator_name = EXCLUDED.operator_name,
          source_count = GREATEST(charging_stations.source_count, EXCLUDED.source_count),
          data_confidence = EXCLUDED.data_confidence,
          total_points = GREATEST(COALESCE(charging_stations.total_points, 0), COALESCE(EXCLUDED.total_points, 0)),
          updated_at = NOW()
        RETURNING id
      `);
      const stationUuid = (res.rows?.[0] as { id?: string } | undefined)?.id;
      if (stationUuid) {
        for (const sr of s.sourceRecords) {
          const srcUuid = sourceMap.get(sr.sourceName);
          if (!srcUuid) continue;
          await db.execute(sql`
            INSERT INTO station_source_records (
              station_id, data_source_id, source_name, source_station_id,
              raw_name, raw_operator, raw_address, raw_lat, raw_lng,
              source_license, source_updated_at
            ) VALUES (
              ${stationUuid}::uuid, ${srcUuid}::uuid, ${sr.sourceName}, ${sr.sourceStationId},
              ${sr.rawName}, ${sr.rawOperator}, ${sr.rawAddress}, ${sr.rawLat}, ${sr.rawLng},
              ${sr.sourceLicense}, ${sr.sourceUpdatedAt ? new Date(sr.sourceUpdatedAt).toISOString() : null}
            )
            ON CONFLICT (source_name, source_station_id) DO NOTHING
          `);
        }
      }
      inserted += 1;
      if (inserted % 1000 === 0) console.log(`Imported ${inserted}/${stations.length}...`);
    } catch {
      errors += 1;
    }
  }

  if (runId) {
    await db.execute(sql`
      UPDATE ingestion_runs
      SET status = ${errors > 0 ? 'PARTIAL' : 'COMPLETED'}::ingestion_run_status,
          records_accepted = ${stations.length},
          records_inserted = ${inserted},
          records_rejected = ${errors},
          finished_at = NOW()
      WHERE id = ${runId}::uuid
    `);
  }

  console.log(`Done! Imported/updated ${inserted} stations (${errors} errors).`);
  await closeDb();
}

main().catch(async (err) => {
  console.error('Database import failed:', err);
  await closeDb();
  process.exit(1);
});
