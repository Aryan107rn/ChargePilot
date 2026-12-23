import { Router } from 'express';
import { desc, eq } from 'drizzle-orm';
import {
  createStationReportSchema,
  liveIndiaStationsQuerySchema,
  nearbyStationsQuerySchema,
  uuidSchema,
} from '@chargepilot/shared';
import { getDb } from '../../db/client.js';
import { chargingStations, stationReports, stationStatusHistory } from '../../db/schema.js';
import { searchLiveIndiaStations } from '../../integrations/charging-providers/india-stations.service.js';
import { ensureUnifiedStationsLoaded, findNearbyUnified } from '../../integrations/india-dataset/store.js';
import { Errors } from '../../shared/errors.js';
import { requireAuth } from '../../shared/middleware/auth.js';
import { validateBody, validateQuery } from '../../shared/middleware/validate.js';
import { findNearbyStations, getStationDetail, listChargingNetworks } from './repository.js';

export function createStationsRouter(): Router {
  const router = Router();

  router.get('/networks', async (_req, res, next) => {
    try {
      res.json({ networks: await listChargingNetworks() });
    } catch (err) {
      next(err);
    }
  });

  /**
   * Real nationwide India EV charging station lookup (for ANY ride/city in India).
   * Queries OpenStreetMap Overpass (no API key required) + Open Charge Map (when API key is set).
   * Works even when PostgreSQL is offline. Status stays strictly UNKNOWN without a live CPO feed.
   */
  router.get(
    '/live-india',
    validateQuery(liveIndiaStationsQuerySchema),
    async (_req, res, next) => {
      try {
        const result = await searchLiveIndiaStations(res.locals.validatedQuery);
        res.json(result);
      } catch (err) {
        next(err);
      }
    },
  );

  router.get('/nearby', validateQuery(nearbyStationsQuerySchema), async (_req, res) => {
    const q = res.locals.validatedQuery;
    try {
      const stations = await findNearbyStations(q);
      res.json({
        stations,
        total: stations.length,
        meta: {
          note: 'Stations marked isSimulated=true are demo corridor fixtures. UNKNOWN status means no verified live operator feed is connected.',
        },
      });
    } catch {
      await ensureUnifiedStationsLoaded();
      const fallback = findNearbyUnified(q.lat, q.lng, q.radiusKm ?? 25, {
        connector: q.connector,
        currentType: q.currentType,
        minKw: q.minKw,
        excludeTwoWheelers: true,
        limit: q.limit ?? 100,
      }).map((u) => ({
        id: u.id,
        name: u.name,
        operatorName: u.operatorName,
        city: u.city ?? u.district ?? u.state ?? 'India',
        state: u.state ?? 'India',
        lat: u.lat,
        lng: u.lng,
        distanceKm: u.distanceKm,
        connectorCodes: u.connectorCodes.filter((c) => c !== 'LEV_AC'),
        primaryCurrentTypes: u.currentTypes,
        maxPowerKw: u.maxPowerKw,
        minPricePerKwhInr: u.pricePerKwhInr,
        currentStatus: u.operationalStatus,
        lastStatusAt: null,
        reliabilityScore: u.sourceCount >= 2 ? 82 : null,
        reliabilityConfidence: u.sourceCount >= 2 ? 'MEDIUM' : 'INSUFFICIENT_DATA',
        isSimulated: false,
        isWaysideAmenity: false,
        tollExitRequired: false,
        carriagewayDirection: 'UNKNOWN',
        highwayCode: null,
        is24x7: u.openingHours ? u.openingHours.toLowerCase().includes('24') : false,
        sourceName: u.sourceNames.join(' + ') || 'India Unified EV Dataset',
      }));
      res.json({
        stations: fallback,
        total: fallback.length,
        meta: {
          source: 'UNIFIED_INDIA_FALLBACK',
          note: 'Returned from the deduplicated India open EV dataset (BEE + reclaimchennai/ODbL). Live plug availability is UNKNOWN without an OCPI/CPO feed.',
        },
      });
    }
  });

  router.get('/:id', async (req, res, next) => {
    try {
      const parsed = uuidSchema.safeParse(req.params.id);
      if (!parsed.success) throw Errors.badRequest('Invalid station UUID');
      const detail = await getStationDetail(parsed.data);
      if (!detail) throw Errors.notFound('Charging station not found');
      res.json(detail);
    } catch (err) {
      next(err);
    }
  });

  router.post(
    '/:id/reports',
    requireAuth,
    validateBody(createStationReportSchema),
    async (req, res, next) => {
      try {
        const parsed = uuidSchema.safeParse(req.params.id);
        if (!parsed.success) throw Errors.badRequest('Invalid station UUID');
        const db = getDb();
        const [st] = await db
          .select({ id: chargingStations.id })
          .from(chargingStations)
          .where(eq(chargingStations.id, parsed.data));
        if (!st) throw Errors.notFound('Charging station not found');

        const [report] = await db
          .insert(stationReports)
          .values({
            stationId: parsed.data,
            userId: req.user!.sub,
            reportType: req.body.reportType,
            severity: req.body.severity,
            comment: req.body.comment ?? null,
            moderationStatus: 'PENDING',
          })
          .returning();
        res.status(201).json({ report });
      } catch (err) {
        next(err);
      }
    },
  );

  router.get('/:id/status-history', async (req, res, next) => {
    try {
      const parsed = uuidSchema.safeParse(req.params.id);
      if (!parsed.success) throw Errors.badRequest('Invalid station UUID');
      const db = getDb();
      const history = await db
        .select({
          id: stationStatusHistory.id,
          status: stationStatusHistory.status,
          connectorId: stationStatusHistory.connectorId,
          observedAt: stationStatusHistory.observedAt,
        })
        .from(stationStatusHistory)
        .where(eq(stationStatusHistory.stationId, parsed.data))
        .orderBy(desc(stationStatusHistory.observedAt))
        .limit(100);
      res.json({ history });
    } catch (err) {
      next(err);
    }
  });

  return router;
}
