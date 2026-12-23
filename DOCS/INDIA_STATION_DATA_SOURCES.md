# ChargePilot — India EV Charging Station Data Sources & Licences

This document records every public dataset integrated into ChargePilot's unified India EV charging station database, its verified accessibility status, licence terms, attribution requirements, and setup instructions.

> **ORM note:** ChargePilot uses **Drizzle ORM** with raw SQL for PostGIS geospatial queries (`ST_SetSRID`, `ST_MakePoint`, `ST_DWithin`, `GEOGRAPHY(Point, 4326)`). Rather than adding a second ORM (Prisma) alongside Drizzle, the data system extends the existing schema via [0003_india_station_data_system.sql](../apps/api/src/db/migrations/0003_india_station_data_system.sql).

---

## Verified Data Sources & Licences

| # | Source | Status | Records Fetched | Records Accepted | Licence | Notes |
|---|--------|--------|-----------------|------------------|---------|-------|
| 1 | **shrinivas-sn/ev-charging-stations-api** (Official BEE snapshot till 26 Oct 2025) | **OK** | 29,184 | 29,069 (115 suspect/out-of-bounds rejected) | MIT (API repo) / BEE public data with attribution | Official Bureau of Energy Efficiency registry parsed from `EV_PCS_Data_29277.pdf`. No live status, pricing, or opening hours. |
| 2 | **reclaimchennai/india-ev-charging-dataset** (`charging_stations.json`) | **OK** | 30,601 | 30,601 | **ODbL v1.0** | Multi-source India dataset merging MG eHUB, BESCOM EV Mithra, ChargeZone, Kia/Numocity, Ather Grid, Bolt.Earth, chargeMOD, Electriva, Relux Electric, MeeTicket, OpenChargeMap & OpenStreetMap. Includes ₹/kWh pricing on 13k+ stations. |
| 3 | **Open Charge Map API** (`api.openchargemap.io/v3/poi/`) | **OK** (local cache via user API key) | 2,016 | 2,014 (2 rejected) | **CC BY 4.0** | Community database; live plug status is not exposed. Refresh with `npm run sync:ocm`. |
| 4 | **dataful.in/datasets/23369/** (BEE-based dataset) | **UNAVAILABLE** (no direct unauthenticated URL) | 0 | 0 | Verify package licence after download | Portal requires interactive browser download / account access. Never scraped or bypassed. Optional manual import supported via `--dataful-file <path>`. |

### Required Attributions
- **BEE / shrinivas-sn:** *"Data: Bureau of Energy Efficiency (BEE), Ministry of Power, Government of India — 'EV Public Charging Stations Data till 26th October 2025'. Republished with attribution via shrinivas-sn/ev-charging-stations-api (MIT); not an official BEE service."*
- **reclaimchennai:** *"EV Charge India dataset — ev.reclaim.city (Open Database License v1.0)."*
- **Open Charge Map:** *"Open Charge Map contributors (openchargemap.org, CC BY 4.0)."*
- **OpenStreetMap:** *"© OpenStreetMap contributors (ODbL)."*

---

## Actual Ingestion Run Summary (2026-12-21)

- **Raw records accepted:** `61,684`
- **Duplicates merged** (conservative spatial + operator + name/address matching): **`10,969`**
- **Unified stations saved:** **`50,715`**
  - Car-compatible (4W): **`36,592`**
  - 2W / 3W only: **`14,123`**
  - Multi-source cross-verified (`HIGH` confidence): **`6,980`**
  - Known rated power (`kW`, sanitized `<= 500 kW`): **`37,902`**
  - Known pricing (`₹/kWh` or tariff text): **`13,954`**
  - States/UTs values covered: **`48`** (includes raw variants pending boundary normalization)
  - Unique canonical operators: **`250`**

> **Live availability truthfulness:** None of the free public sources above provide real-time EVSE plug occupancy. All records are stored with `liveAvailability: 'UNKNOWN'` and `hasLiveStatus: false` until a commercial **OCPI 2.2.1** CPO feed is connected.

---

## Setup & Synchronization Commands

```bash
# 1. Refresh Open Charge Map India cache (optional; requires OPEN_CHARGE_MAP_API_KEY in .env)
npm run sync:ocm

# 2. Download, normalize, deduplicate & build the unified India EV dataset (50,715+ stations)
npm run sync:india-stations

# 2b. Optionally include a manually downloaded Dataful JSON export
npm run sync:india-stations -- --dataful-file /path/to/dataful-23369.json

# 3. Apply PostgreSQL/PostGIS schema migrations (requires running Postgres 16 + PostGIS)
npm run db:up
npm run db:migrate

# 4. Idempotently import unified stations & provenance into PostgreSQL/PostGIS
npm run db:import-stations
```

### Periodic Sync
Schedule `npm run sync:india-stations && npm run db:import-stations` weekly via cron or GitHub Actions. The importer uses `ON CONFLICT (unified_key)` and `station_source_records(source_name, source_station_id)` so re-runs never duplicate stations or overwrite higher-trust/newer data with older records.

---

## REST API Endpoints (`/api/stations`)

- `GET /api/stations` — paginated list with filters (`connector`, `currentType`, `minKw`, `maxKw`, `operator`, `state`, `city`, `availability`, `source`, `excludeTwoWheelers`, `q`, `limit`, `offset`)
- `GET /api/stations/:id` — full station detail + all contributing `sourceRecords[]` provenance
- `GET /api/stations/nearby?lat=&lng=&radius=` — nearby stations sorted by distance
- `GET /api/stations/search?city=&state=&operator=&q=` — city/state/operator/free-text search
- `GET /api/stations/filters` — facet counts for operators, states, connectors, AC/DC, power tiers, and sources
- `GET /api/stations/near-route?coords=lng,lat;lng,lat&radiusKm=20` (and `POST /api/stations/near-route`) — route corridor search
- `GET /api/stations/meta/report` — latest actual ingestion summary JSON
