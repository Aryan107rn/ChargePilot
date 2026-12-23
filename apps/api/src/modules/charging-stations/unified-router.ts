import { Router } from 'express';
import { z } from 'zod';
import {
  ensureUnifiedStationsLoaded,
  filterUnifiedStations,
  findNearbyUnified,
  findNearRouteUnified,
  getUnifiedFilterOptions,
  getUnifiedGeneratedAt,
  loadIngestionReport,
  loadUnifiedStations,
  type UnifiedStationFilter,
} from '../../integrations/india-dataset/store.js';
import { Errors } from '../../shared/errors.js';

const baseFilterSchema = z.object({
  q: z.string().trim().max(120).optional(),
  city: z.string().trim().max(80).optional(),
  state: z.string().trim().max(80).optional(),
  operator: z.string().trim().max(80).optional(),
  connector: z.string().trim().max(30).optional(),
  currentType: z.enum(['AC', 'DC']).optional(),
  minKw: z.coerce.number().min(0).max(500).optional(),
  maxKw: z.coerce.number().min(0).max(500).optional(),
  availability: z.enum(['AVAILABLE', 'OCCUPIED', 'UNAVAILABLE', 'UNKNOWN']).optional(),
  source: z.string().trim().max(100).optional(),
  excludeTwoWheelers: z
    .enum(['true', 'false'])
    .transform((v) => v === 'true')
    .optional(),
  limit: z.coerce.number().int().min(1).max(500).default(100),
  offset: z.coerce.number().int().min(0).default(0),
});

const nearbySchema = baseFilterSchema.extend({
  lat: z.coerce.number().min(6).max(38),
  lng: z.coerce.number().min(68).max(98),
  radius: z.coerce.number().min(1).max(500).default(25),
});

const nearRouteBodySchema = z.object({
  coordinates: z.array(z.tuple([z.number(), z.number()])).min(2).max(5000),
  radiusKm: z.number().min(1).max(100).default(20),
  connector: z.string().optional(),
  currentType: z.enum(['AC', 'DC']).optional(),
  minKw: z.number().min(0).max(500).optional(),
  operator: z.string().optional(),
  excludeTwoWheelers: z.boolean().default(true),
  limit: z.number().int().min(1).max(500).default(250),
});

function toFilter(parsed: z.infer<typeof baseFilterSchema>): UnifiedStationFilter {
  return {
    q: parsed.q,
    city: parsed.city,
    state: parsed.state,
    operator: parsed.operator,
    connector: parsed.connector,
    currentType: parsed.currentType,
    minKw: parsed.minKw,
    maxKw: parsed.maxKw,
    availability: parsed.availability,
    source: parsed.source,
    excludeTwoWheelers: parsed.excludeTwoWheelers,
    limit: parsed.limit,
    offset: parsed.offset,
  };
}

/**
 * ChargePilot Unified India EV Charging Station REST API.
 * Mounted at `/api/stations`.
 * Backed by the deduplicated multi-source India EV dataset (50,000+ real stations).
 * PostGIS migrations + batch importer live in `apps/api/src/db/migrations/0003_india_station_data_system.sql`
 * and `apps/api/src/integrations/india-dataset/import-to-db.ts`.
 */
export function createUnifiedStationsRouter(): Router {
  const router = Router();

  // 1. Ingestion report / provenance summary
  router.get('/meta/report', async (_req, res) => {
    await ensureUnifiedStationsLoaded();
    const report = loadIngestionReport();
    if (!report) {
      res.status(404).json({
        error: 'No ingestion report found. Run `npm run sync:india-stations`.',
      });
      return;
    }
    res.json(report);
  });

  // 2. Filter facet options (operators, states, connectors, AC/DC, power tiers, sources)
  router.get('/filters', async (_req, res) => {
    await ensureUnifiedStationsLoaded();
    res.json(getUnifiedFilterOptions());
  });

  // 3. Nearby search (PostGIS ST_DWithin equivalent)
  router.get('/nearby', async (req, res, next) => {
    try {
      const parsed = nearbySchema.safeParse(req.query);
      if (!parsed.success) {
        throw Errors.badRequest('Invalid nearby query parameters (expected lat, lng, radius)');
      }
      await ensureUnifiedStationsLoaded();
      const stations = findNearbyUnified(
        parsed.data.lat,
        parsed.data.lng,
        parsed.data.radius,
        toFilter(parsed.data),
      );
      res.json({
        stations,
        total: stations.length,
        query: {
          lat: parsed.data.lat,
          lng: parsed.data.lng,
          radiusKm: parsed.data.radius,
        },
        freshness: {
          datasetGeneratedAt: getUnifiedGeneratedAt() || null,
          liveFeedConnected: false,
          note: 'Live plug availability is UNKNOWN without an OCPI/CPO feed.',
        },
      });
    } catch (err) {
      next(err);
    }
  });

  // 4. Search by city, state, operator, or free text
  router.get('/search', async (req, res, next) => {
    try {
      const parsed = baseFilterSchema.safeParse(req.query);
      if (!parsed.success) throw Errors.badRequest('Invalid search parameters');
      const allStations = await ensureUnifiedStationsLoaded();
      const allMatches = filterUnifiedStations(allStations, toFilter(parsed.data));
      const items = allMatches.slice(parsed.data.offset, parsed.data.offset + parsed.data.limit);
      res.json({
        stations: items,
        total: allMatches.length,
        limit: parsed.data.limit,
        offset: parsed.data.offset,
        generatedAt: getUnifiedGeneratedAt() || null,
      });
    } catch (err) {
      next(err);
    }
  });

  // 5. Route corridor search (GET ?coords=lng,lat;lng,lat&radiusKm=20)
  router.get('/near-route', async (req, res, next) => {
    try {
      const rawCoords = typeof req.query.coords === 'string' ? req.query.coords : '';
      const coordinates: Array<[number, number]> = rawCoords
        .split(';')
        .map((pair) => pair.split(',').map(Number))
        .filter((p): p is [number, number] => p.length === 2 && Number.isFinite(p[0]) && Number.isFinite(p[1]))
        .map(([lng, lat]) => [lng, lat]);

      if (coordinates.length < 2) {
        throw Errors.badRequest('Provide at least 2 route coordinates via ?coords=lng,lat;lng,lat');
      }
      await ensureUnifiedStationsLoaded();
      const radiusKm = Math.min(100, Math.max(1, Number(req.query.radiusKm ?? 20) || 20));
      const parsed = baseFilterSchema.safeParse(req.query);
      const stations = findNearRouteUnified(
        coordinates,
        radiusKm,
        parsed.success ? toFilter(parsed.data) : { limit: 250, excludeTwoWheelers: true },
      );
      res.json({
        stations,
        total: stations.length,
        radiusKm,
        generatedAt: getUnifiedGeneratedAt() || null,
      });
    } catch (err) {
      next(err);
    }
  });

  // 5b. Route corridor search (POST body with GeoJSON-style coordinate array)
  router.post('/near-route', async (req, res, next) => {
    try {
      const parsed = nearRouteBodySchema.safeParse(req.body);
      if (!parsed.success) throw Errors.badRequest('Invalid near-route request body');
      await ensureUnifiedStationsLoaded();
      const stations = findNearRouteUnified(parsed.data.coordinates, parsed.data.radiusKm, {
        connector: parsed.data.connector,
        currentType: parsed.data.currentType,
        minKw: parsed.data.minKw,
        operator: parsed.data.operator,
        excludeTwoWheelers: parsed.data.excludeTwoWheelers,
        limit: parsed.data.limit,
      });
      res.json({
        stations,
        total: stations.length,
        radiusKm: parsed.data.radiusKm,
        generatedAt: getUnifiedGeneratedAt() || null,
      });
    } catch (err) {
      next(err);
    }
  });

  // 6. Paginated list with all filters
  router.get('/', async (req, res, next) => {
    try {
      const parsed = baseFilterSchema.safeParse(req.query);
      if (!parsed.success) throw Errors.badRequest('Invalid query parameters');
      const allStations = await ensureUnifiedStationsLoaded();
      const allMatches = filterUnifiedStations(allStations, toFilter(parsed.data));
      const items = allMatches.slice(parsed.data.offset, parsed.data.offset + parsed.data.limit);
      res.json({
        stations: items,
        total: allMatches.length,
        limit: parsed.data.limit,
        offset: parsed.data.offset,
        generatedAt: getUnifiedGeneratedAt() || null,
        dataHonestyNote:
          'Static/community dataset across India (BEE, reclaimchennai/ODbL, Open Charge Map). Live plug status is UNKNOWN without an OCPI/CPO feed.',
      });
    } catch (err) {
      next(err);
    }
  });

  // 7. Single unified station detail with full source provenance
  router.get('/:id', async (req, res, next) => {
    try {
      const id = req.params.id;
      const allStations = await ensureUnifiedStationsLoaded();
      const found = allStations.find((s) => s.id === id);
      if (!found) throw Errors.notFound(`Unified charging station not found: ${id}`);
      res.json({
        station: found,
        generatedAt: getUnifiedGeneratedAt() || null,
      });
    } catch (err) {
      next(err);
    }
  });

  return router;
}
