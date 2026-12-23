# ChargePilot

**Your EV Journey. Intelligently Managed.**

EV mobility intelligence, journey planning, live monitoring, automatic recovery, and charging optimization platform built for India (initial deep corridor: **Nagpur → Mumbai** via Samruddhi Mahamarg & NH53, with nationwide OpenStreetMap/OCM station lookup).

## Status — All 5 Phases Complete

- **Phase 1 — Foundation:** Monorepo (`packages/shared`, `apps/api`, `apps/web`), normalized PostgreSQL 16 + PostGIS schema, auth (`scrypt` + JWT + refresh rotation/reuse detection), 16 Indian EV variants with provenance, Stage 1 physics range prediction, dual-theme animated dashboard (**Dark Obsidian & Gold** / **Light Alabaster & Gold**), MapLibre explorer, admin verification & report moderation.
- **Nationwide India Station Layer:** OpenStreetMap Overpass adapter (zero API key, cached, circuit breaker, 2W-hub filtering) + optional Open Charge Map v3 (`OPEN_CHARGE_MAP_API_KEY`), deduplication, `GET /api/v1/stations/live-india`, bulk admin importer `POST /api/v1/admin/stations/import`.
- **Phase 2 — Journey Planning & Optimization:** OSRM routing + Nagpur–Mumbai corridor fallback (with Kasara Ghat elevation profile), SOC-discretized DP **Charging Stop Optimizer** (`FASTEST` / `CHEAPEST` / `BALANCED`, DC taper curves, reserve enforcement, backup stops, explainability), `PlannerPage.tsx`.
- **Phase 3 — Live Journey Monitoring, Notifications & Recovery:** Idempotent GPS/SOC ingestion (`clientEventId` dedup + out-of-order rejection), 3-fix route deviation hysteresis, missed-stop detection, WebSocket gateway (`/ws`), deduplicated notification center, **Journey Recovery Engine** (standard → eco-speed rescue → emergency `112` / `1033` / OEM RSA), `LiveJourneyPage.tsx`.
- **Phase 4 — Advanced Intelligence, Offline Mode & Analytics:** Open-Meteo weather + seasonal fallback, IST traffic heuristic, Stage 2 EWMA personalized calibration, honest station reliability scoring (`INSUFFICIENT_DATA` guard), What-If Simulator (`SimulatorPage.tsx`), Service Worker + offline bundle/event sync queue (`sw.js`), Journey Analytics & CSV/JSON export (`AnalyticsPage.tsx`).
- **Phase 5 — Production Hardening:** Multi-stage Dockerfiles (`docker/Dockerfile.api`, `docker/Dockerfile.web`), `docker/nginx.conf`, `docker/docker-compose.prod.yml` (PostGIS + Redis + API + Web), GitHub Actions CI (`.github/workflows/ci.yml`), `SECURITY.md`, Vite code-splitting.

## Live website

[Open ChargePilot India](https://chargepilot-india.vercel.app/).
The web app and API use the same production domain. See [deployment notes](DOCS/DEPLOYMENT.md).

## Quick Start

```bash
cp .env.example .env
npm install

# Run API (stateless planning, live India OSM stations, recovery, simulator & analytics work even without DB!)
npm run dev:api

# Run Web Frontend (http://localhost:5173)
npm run dev:web
```

To enable full PostgreSQL/PostGIS persistence:
```bash
npm run db:up
npm run db:migrate
npm run db:seed
```

## Verification

```bash
npm run typecheck
npm test
npm run build
```

## Data Truthfulness Policy
- Certified (MIDC/ARAI/WLTP), real-world, and ChargePilot predicted ranges are strictly distinguished.
- Missing vehicle specifications remain `null`/unknown — never guessed silently.
- OpenStreetMap/Open Charge Map do not provide live EVSE availability; plug status stays honestly **`UNKNOWN`** until paired with licensed CPO / **OCPI 2.2.1** feeds.
- Simulated fixtures are strictly tagged **`is_simulated = true`**.
