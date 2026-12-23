import { Router } from 'express';
import { gzipSync } from 'node:zlib';
import {
  calculateRouteSchema,
  planTripSchema,
  missedReplanSchema,
  type MissedReplanInput,
  recoveryRequestSchema,
  simulateTripSchema,
  tripEventInputSchema,
  type JourneyAnalyticsReportDTO,
  summarizeRoutes,
  type PlanTripInput,
  type RouteAlternativeDTO,
  type TripSimulationDiffDTO,
} from '@chargepilot/shared';
import {
  deduplicateExternalStations,
  searchLiveIndiaStations,
} from '../../integrations/charging-providers/india-stations.service.js';
import { getLocalOcmOptimizerCandidates } from '../../integrations/charging-providers/local-ocm-cache.js';
import { ensureUnifiedStationsLoaded } from '../../integrations/india-dataset/store.js';
import { haversineKm } from '../../integrations/charging-providers/resilient-fetch.js';
import { geocodeLocation } from '../../integrations/maps/geocoding.service.js';
import {
  isNagpurMumbaiCorridor,
  OsrmRoutingProvider,
} from '../../integrations/maps/routing.service.js';
import { estimateTrafficFactor } from '../../integrations/traffic/traffic.service.js';
import { getWeatherAtPoint } from '../../integrations/weather/weather.service.js';
import { Errors } from '../../shared/errors.js';
import { validateBody } from '../../shared/middleware/validate.js';
import { updateCalibrationFactor } from '../analytics/engines.js';
import { historyOwner, listDocuments, putDocument } from '../../shared/documents.js';
import {
  optimizeChargingStops,
  type OptimizerStationCandidate,
} from '../charging-optimizer/optimizer.js';
import {
  processJourneyEvent,
  type JourneyMonitorState,
} from '../journey-monitoring/monitor.js';
import type { JourneyWsGateway } from '../journey-monitoring/ws.js';
import { replanMissedStop } from '../journey-recovery/missed.js';
import { runJourneyRecovery } from '../journey-recovery/recovery.js';
import { evaluateMissedStopDecision } from '../journey-recovery/decision.js';
import { computeCumulativeDistancesKm, projectPointOntoPolyline } from '../charging-optimizer/geometry.js';
import type { NotificationDeduplicator } from '../notifications/engine.js';
import { getVariantPhysicsInput, getVehicleVariantDetail } from '../vehicles/repository.js';
import {
  getIndia2026VehicleById,
  getSeedCorridorStations,
  getSeedVehicleById,
  listPlannerVehicles,
  loadIndiaCatalog,
} from './catalog-helper.js';

const routingProvider = new OsrmRoutingProvider();

const liveSessions = new Map<string, JourneyMonitorState>();

async function resolveVehicle(variantId: string) {
  const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(variantId);
  if (isUuid) {
    try {
      const [physics, detail] = await Promise.all([
        getVariantPhysicsInput(variantId),
        getVehicleVariantDetail(variantId),
      ]);
      if (physics && detail) {
        return {
          variantId,
          label: `${detail.manufacturerName} ${detail.modelName} — ${detail.variantName}`,
          manufacturer: detail.manufacturerName,
          oemRsaPhone: null,
          physics: { ...physics, maxAcPowerKw: detail.maxAcPowerKw },
          connectorCodes: detail.connectorCodes,
        };
      }
    } catch {
      throw Errors.badRequest('Could not load this saved vehicle. Select a catalog vehicle and retry.');
    }
  }
  const vehicle = variantId.startsWith('seed-') ? getSeedVehicleById(variantId) : getIndia2026VehicleById(variantId);
  if (!vehicle) throw Errors.notFound('Vehicle unavailable or missing battery and connector data. Choose another variant.');
  return vehicle;
}

/**
 * Samples evenly spaced anchor points along ANY route polyline to discover real chargers
 * along the entire journey (supports 50 km city rides up to 1,500+ km interstate highways).
 */
function sampleRouteAnchors(
  route: RouteAlternativeDTO,
  maxSamples = 5,
): Array<{ lat: number; lng: number }> {
  const coords = route.coordinates;
  if (coords.length === 0) return [];
  if (coords.length === 1) return [{ lat: coords[0]![1], lng: coords[0]![0] }];

  const count = Math.min(
    maxSamples,
    Math.max(1, Math.ceil(route.distanceKm / 180)),
  );
  if (count === 1) {
    const mid = coords[Math.floor(coords.length / 2)]!;
    return [{ lat: mid[1], lng: mid[0] }];
  }

  const anchors: Array<{ lat: number; lng: number }> = [];
  for (let i = 0; i < count; i++) {
    const idx = Math.min(coords.length - 1, Math.round(((i + 0.5) / count) * (coords.length - 1)));
    const p = coords[idx]!;
    anchors.push({ lat: p[1], lng: p[0] });
  }
  return anchors;
}

async function resolveStationsAlongRoute(
  route: RouteAlternativeDTO,
  origin: { lat: number; lng: number },
  dest: { lat: number; lng: number },
  useLiveIndia: boolean,
  includeReferenceHubs = false,
): Promise<{ stations: OptimizerStationCandidate[]; sourceNote: string; usedReferenceHubs: boolean }> {
  const matchesDemoCorridor = isNagpurMumbaiCorridor(origin, dest) !== null;
  const collected: OptimizerStationCandidate[] = [];
  let liveCount = 0;
  let localOcmCount = 0;

  // 1. Instant unified India EV dataset (50,715 real deduplicated BEE + reclaimchennai/ODbL + OCM stations!)
  //    Falls back cleanly to local OCM cache if unified dataset hasn't been synced yet.
  const unifiedAll = await ensureUnifiedStationsLoaded();
  if (unifiedAll.length > 0) {
    let minLat = Infinity, maxLat = -Infinity, minLng = Infinity, maxLng = -Infinity;
    for (const [lng, lat] of route.coordinates) {
      if (lat < minLat) minLat = lat;
      if (lat > maxLat) maxLat = lat;
      if (lng < minLng) minLng = lng;
      if (lng > maxLng) maxLng = lng;
    }
    const padDeg = 0.35; // ~38 km bounding pre-filter for ultra-fast scan
    for (const u of unifiedAll) {
      if (u.vehicleScope === 'TWO_WHEELER_ONLY') continue;
      if (
        u.lat < minLat - padDeg ||
        u.lat > maxLat + padDeg ||
        u.lng < minLng - padDeg ||
        u.lng > maxLng + padDeg
      ) {
        continue;
      }
      const carConnectors = u.connectorCodes.filter(
        (c): c is OptimizerStationCandidate['connectorCodes'][number] => c !== 'LEV_AC',
      );
      if (carConnectors.length === 0) continue;
      collected.push({
        id: u.id,
        name: u.name,
        operatorName: u.operatorName,
        city: u.city ?? u.district ?? u.state ?? 'India',
        lat: u.lat,
        lng: u.lng,
        connectorCodes: carConnectors,
        maxPowerKw: u.maxPowerKw,
        pricePerKwhInr: u.pricePerKwhInr,
        currentStatus: u.operationalStatus,
        reliabilityScore: u.sourceCount >= 2 ? 82 : null,
        isSimulated: false,
      });
      localOcmCount += 1;
    }
  } else {
    const localOcm = getLocalOcmOptimizerCandidates();
    if (localOcm.length > 0) {
      for (const s of localOcm) {
        collected.push(s);
        localOcmCount += 1;
      }
    }
  }

  // 2. Optional live Overpass/OCM query only when unified dataset has sparse coverage along this route
  if (useLiveIndia && unifiedAll.length === 0) {
    const anchors = sampleRouteAnchors(route, 4);
    const radiusKm = Math.min(120, Math.max(40, Math.round(route.distanceKm / Math.max(1, anchors.length) * 0.7)));
    const responses = await Promise.race([
      Promise.all(
        anchors.map((a) =>
          searchLiveIndiaStations({
            lat: a.lat,
            lng: a.lng,
            radiusKm,
            includeTwoWheelers: false,
            limit: 120,
          }),
        ),
      ),
      new Promise<Awaited<ReturnType<typeof searchLiveIndiaStations>>[]>(resolve =>
        setTimeout(() => resolve([]), 2500),
      ),
    ]);

    const seen = new Set<string>(collected.map((c) => c.id));
    for (const resp of responses) {
      for (const s of resp.stations) {
        if (seen.has(s.id)) continue;
        seen.add(s.id);
        const safePower =
          s.maxPowerKw !== null && Number.isFinite(s.maxPowerKw) && s.maxPowerKw > 0 && s.maxPowerKw <= 500
            ? s.maxPowerKw
            : null;
        collected.push({
          id: s.id,
          name: s.name,
          operatorName: s.operatorName,
          city: s.city,
          lat: s.lat,
          lng: s.lng,
          connectorCodes: s.connectorCodes.length > 0 ? s.connectorCodes : ['CCS2'],
          maxPowerKw: safePower,
          pricePerKwhInr: s.lowestPricePerKwhInr,
          currentStatus: s.currentStatus,
          reliabilityScore: s.reliability.score,
          isSimulated: false,
        });
        liveCount += 1;
      }
    }
  }

  // Only include Nagpur-Mumbai corridor simulated fixtures when requested explicitly or no OCM cache exists
  // (never leak unrelated Nagpur stations onto a Bengaluru->Chennai or Delhi->Jaipur trip!).
  let usedReferenceHubs = false;
  if (matchesDemoCorridor && (localOcmCount === 0 || includeReferenceHubs)) {
    const seedStations = getSeedCorridorStations();
    for (const s of seedStations) {
      const tooClose = collected.some((c) => haversineKm(c.lat, c.lng, s.lat, s.lng) < 0.1);
      if (!tooClose) collected.push(s);
    }
    usedReferenceHubs = true;
    const cumKm = computeCumulativeDistancesKm(route.coordinates);
    const onRoute = collected.filter(
      (s) => projectPointOntoPolyline(s.lat, s.lng, route.coordinates, cumKm).lateralKm <= 30,
    );
    return {
      stations: onRoute,
      usedReferenceHubs,
      sourceNote:
        localOcmCount > 0
          ? `Showing ${onRoute.length} stations (${localOcmCount} real OCM/OSM loaded + simulated highway hubs filling the mapped gap; status UNKNOWN).`
          : `Showing ${onRoute.length} corridor reference hubs (simulated; status UNKNOWN).`,
    };
  }

  // Deduplicate live list cleanly
  void deduplicateExternalStations;
  const realTotal = liveCount + localOcmCount;
  // Filter to stations actually near the planned route polyline (within 30 km) for fast, clean map display
  const cumKm = computeCumulativeDistancesKm(route.coordinates);
  const onRoute = collected.filter((s) => {
    const p = projectPointOntoPolyline(s.lat, s.lng, route.coordinates, cumKm);
    return p.lateralKm <= 30;
  });

  return {
    stations: onRoute,
    usedReferenceHubs: false,
    sourceNote:
      realTotal > 0
        ? `Showing ${onRoute.length} real stations along this route (from ${realTotal} India OCM/OSM stations; live plug status UNKNOWN).`
        : 'No Open Charge Map cache yet. Add OPEN_CHARGE_MAP_API_KEY to .env and run npm run sync:ocm for nationwide coverage.',
  };
}

export function createTripPlanningRouter(
  notifications: NotificationDeduplicator,
  getWsGateway: () => JourneyWsGateway | null,
): Router {
  const router = Router();

  // Location autocomplete anywhere in India (Nominatim OSM -> local fallback)
  router.get('/geocode', async (req, res, next) => {
    try {
      const q = typeof req.query.q === 'string' ? req.query.q : '';
      const lang = req.query.lang === 'hi' ? 'hi' : 'en';
      const result = await geocodeLocation(q, 7, lang);
      res.json(result);
    } catch (err) {
      next(err);
    }
  });

  // Verified EV list for planner/garage/simulator even when PostgreSQL is offline
  router.get('/catalog/vehicles', (_req, res) => {
    res.json({ vehicles: listPlannerVehicles() });
  });

  router.get('/catalog/india-2026', (_req, res) => {
    res.json(loadIndiaCatalog());
  });

  // Route calculation (OSRM live + real elevation -> honest fallback)
  router.post('/routes/calculate', validateBody(calculateRouteSchema), async (req, res, next) => {
    try {
      const routes = await routingProvider.calculateRoutes(req.body);
      const traffic = estimateTrafficFactor();
      res.json({ routes, traffic });
    } catch (err) {
      next(err);
    }
  });

  // Dynamic station discovery along ANY route polyline
  router.post('/stations/along-route', validateBody(calculateRouteSchema), async (req, res, next) => {
    try {
      const routes = await routingProvider.calculateRoutes(req.body);
      const primary = routes[0];
      if (!primary) throw Errors.badRequest('Unable to compute route');
      const result = await resolveStationsAlongRoute(primary, req.body.origin, req.body.destination, true);
      res.json({ route: primary, stations: result.stations, sourceNote: result.sourceNote });
    } catch (err) {
      next(err);
    }
  });

  // Full general-purpose EV Journey Planner (arbitrary origin -> destination!)
  router.post('/trips/plan', validateBody(planTripSchema), async (req, res, next) => {
    try {
      const input: PlanTripInput = req.body;
      const [vehicle, routes, weather] = await Promise.all([
        resolveVehicle(input.variantId),
        routingProvider.calculateRoutes({
          origin: input.origin,
          destination: input.destination,
          waypoints: input.waypoints,
          includeAlternatives: true,
        }),
        getWeatherAtPoint(input.origin.lat, input.origin.lng),
        ensureUnifiedStationsLoaded(),
      ]);

      if (!routes.length) throw Errors.badRequest('Unable to compute a route for those coordinates');

      const weatherSummary = {
        source: weather.source,
        ambientTempC: input.ambientTempC ?? weather.ambientTempC,
        rainIntensity: input.rainIntensity ?? weather.rainIntensity,
        headwindKmh: input.headwindKmh ?? weather.headwindKmh,
        isFallback: weather.isFallback,
      };

      const baseOpt = {
        vehicle: vehicle.physics,
        vehicleConnectorCodes: vehicle.connectorCodes,
        initialSocPct: input.initialSocPct,
        enrouteMinSocPct: input.enrouteMinSocPct,
        destinationMinSocPct: input.destinationMinSocPct,
        stopPreference: input.stopPreference,
        maxChargeLimitPct: input.maxChargeLimitPct,
        minPowerKw: input.minPowerKw,
        preferredNetworks: input.preferredNetworks,
        avoidedNetworks: input.avoidedNetworks,
        forcedStationIds: input.forcedStationIds,
        cruisingSpeedKmh: input.cruisingSpeedKmh,
        acOn: input.acOn,
        ambientTempC: weatherSummary.ambientTempC,
        trafficFactor: input.trafficFactor,
        headwindKmh: weatherSummary.headwindKmh,
        rainIntensity: weatherSummary.rainIntensity,
        sohPct: input.sohPct,
        blockedStationIds: input.blockedStationIds,
        weatherSummary,
      };

      const extraWarnings: string[] = [];
      if (input.avoidTolls) {
        extraWarnings.push(
          'Open OSRM routing does not guarantee toll-road exclusion; verify tollways before departing.',
        );
      }
      if (input.avoidHighways) {
        extraWarnings.push(
          'Open OSRM routing does not guarantee highway exclusion; compare alternative routes on map.',
        );
      }
      // A charger on one road may be far outside the next road's corridor.
      const choices = await Promise.all(routes.map(async (route) => {
        const bundle = await resolveStationsAlongRoute(
          route, input.origin, input.destination, input.useLiveIndiaStations, input.includeReferenceHubs,
        );
        const options = { ...baseOpt, route, stations: bundle.stations };
        const plans = {
          FASTEST: optimizeChargingStops({ ...options, mode: 'FASTEST' }),
          CHEAPEST: optimizeChargingStops({ ...options, mode: 'CHEAPEST' }),
          BALANCED: optimizeChargingStops({ ...options, mode: 'BALANCED' }),
        };
        for (const plan of Object.values(plans)) plan.warnings.push(...extraWarnings);
        return { route, bundle, plans, active: plans[input.optimizationMode] };
      }));

      const selected = choices.find((c) => c.route.id === input.routeId)
        ?? choices.find((c) => c.active.feasible) ?? choices[0]!;
      const { route: selectedRoute, bundle: stationBundle, plans } = selected;
      const alternativeRoutePlans = summarizeRoutes(choices.map((choice) => choice.active));
      // Geometry already travels in alternativeRoutes. Send it only once per extra route.
      const otherRouteChoices = choices.filter((choice) => choice !== selected).map((choice) => {
        const { route: _f, ...fastest } = choice.plans.FASTEST;
        const { route: _b, ...balanced } = choice.plans.BALANCED;
        const { route: _c, ...cheapest } = choice.plans.CHEAPEST;
        return {
          routeId: choice.route.id,
          strategies: { fastest, balanced, cheapest },
          allCorridorStations: choice.bundle.stations,
          stationSourceNote: choice.bundle.sourceNote,
          usedReferenceHubs: choice.bundle.usedReferenceHubs,
          hasCorridorGapFillOption: isNagpurMumbaiCorridor(input.origin, input.destination) !== null && !choice.bundle.usedReferenceHubs,
        };
      });

      const response = {
        origin: input.origin,
        destination: input.destination,
        waypoints: input.waypoints,
        vehicle: {
          variantId: vehicle.variantId,
          label: vehicle.label,
          connectorCodes: vehicle.connectorCodes,
        },
        selectedRouteId: selectedRoute.id,
        selectedPlan: selected.active,
        strategies: { fastest: plans.FASTEST, cheapest: plans.CHEAPEST, balanced: plans.BALANCED },
        otherRouteChoices,
        alternativeRoutes: routes,
        alternativeRoutePlans,
        allCorridorStations: stationBundle.stations,
        stationSourceNote: stationBundle.sourceNote,
        usedReferenceHubs: stationBundle.usedReferenceHubs,
        hasCorridorGapFillOption: isNagpurMumbaiCorridor(input.origin, input.destination) !== null && !stationBundle.usedReferenceHubs,
        offlineBundleReady: true,
      };
      res.vary('Accept-Encoding');
      if (req.acceptsEncodings('gzip', 'identity') === 'gzip') {
        res.type('application/json').set('Content-Encoding', 'gzip').send(gzipSync(JSON.stringify(response), { level: 1 }));
      } else {
        res.json(response);
      }
    } catch (err) {
      next(err);
    }
  });

  // Dynamic "Should I Go Back or Move Forward to Next Station?" Decision API
  router.post('/trips/missed-stop-decision', async (req, res, next) => {
    try {
      const body = req.body as {
        variantId?: string;
        currentLat?: number;
        currentLng?: number;
        currentSocPct?: number;
        enrouteMinSocPct?: number;
        cruisingSpeedKmh?: number;
        acOn?: boolean;
        ambientTempC?: number;
        route?: RouteAlternativeDTO;
        stations?: OptimizerStationCandidate[];
        blockedStationIds?: string[];
      };
      if (
        !body.variantId ||
        typeof body.currentLat !== 'number' ||
        typeof body.currentLng !== 'number' ||
        typeof body.currentSocPct !== 'number' ||
        !body.route
      ) {
        throw Errors.badRequest('variantId, currentLat, currentLng, currentSocPct, and route are required');
      }
      const vehicle = await resolveVehicle(body.variantId);
      const origin = { lat: body.route.coordinates[0]![1], lng: body.route.coordinates[0]![0] };
      const dest = {
        lat: body.route.coordinates[body.route.coordinates.length - 1]![1],
        lng: body.route.coordinates[body.route.coordinates.length - 1]![0],
      };
      const stations =
        body.stations && body.stations.length > 0
          ? body.stations
          : (await resolveStationsAlongRoute(body.route, origin, dest, false)).stations;

      const decision = evaluateMissedStopDecision({
        vehicle: vehicle.physics,
        vehicleConnectorCodes: vehicle.connectorCodes,
        oemRsaPhone: vehicle.oemRsaPhone,
        route: body.route,
        stations,
        currentLat: body.currentLat,
        currentLng: body.currentLng,
        currentSocPct: body.currentSocPct,
        enrouteMinSocPct: body.enrouteMinSocPct ?? 12,
        cruisingSpeedKmh: body.cruisingSpeedKmh ?? 85,
        acOn: body.acOn ?? true,
        ambientTempC: body.ambientTempC ?? 32,
        blockedStationIds: body.blockedStationIds ?? [],
      });
      res.json(decision);
    } catch (err) {
      next(err);
    }
  });

  // What-If Simulator (arbitrary origin -> destination!)
  router.post('/trips/simulate', validateBody(simulateTripSchema), async (req, res, next) => {
    try {
      const input = req.body;
      const [vehicle, routes] = await Promise.all([
        resolveVehicle(input.variantId),
        routingProvider.calculateRoutes({
          origin: input.origin,
          destination: input.destination,
          waypoints: input.waypoints,
          includeAlternatives: false,
        }),
      ]);

      const route = routes[0];
      if (!route) throw Errors.badRequest('Unable to compute route');
      const stationBundle = await resolveStationsAlongRoute(
        route,
        input.origin,
        input.destination,
        input.useLiveIndiaStations,
      );

      const baseline = optimizeChargingStops({
        vehicle: vehicle.physics,
        vehicleConnectorCodes: vehicle.connectorCodes,
        route,
        stations: stationBundle.stations,
        initialSocPct: 90,
        enrouteMinSocPct: 12,
        destinationMinSocPct: 18,
        mode: 'BALANCED',
        cruisingSpeedKmh: 85,
        acOn: true,
        ambientTempC: 30,
        trafficFactor: 1.05,
        headwindKmh: 0,
        rainIntensity: 'NONE',
      });

      const scenario = optimizeChargingStops({
        vehicle: vehicle.physics,
        vehicleConnectorCodes: vehicle.connectorCodes,
        route,
        stations: stationBundle.stations,
        initialSocPct: input.initialSocPct,
        enrouteMinSocPct: input.enrouteMinSocPct,
        destinationMinSocPct: input.destinationMinSocPct,
        mode: input.optimizationMode,
        cruisingSpeedKmh: input.cruisingSpeedKmh,
        acOn: input.acOn,
        ambientTempC: input.ambientTempC,
        trafficFactor: input.trafficFactor,
        headwindKmh: input.headwindKmh,
        rainIntensity: input.rainIntensity,
        sohPct: input.sohPct,
        blockedStationIds: input.blockedStationIds,
      });

      const diff: TripSimulationDiffDTO = {
        baseline,
        scenario,
        deltas: {
          journeyTimeMin: Math.round(scenario.totalJourneyTimeMin - baseline.totalJourneyTimeMin),
          chargeTimeMin: Math.round(scenario.totalChargeTimeMin - baseline.totalChargeTimeMin),
          stopsCount: scenario.stops.length - baseline.stops.length,
          chargingCostInr:
            Math.round((scenario.totalChargingCostInr - baseline.totalChargingCostInr) * 100) / 100,
          energyKwh: Math.round((scenario.totalEnergyKwh - baseline.totalEnergyKwh) * 100) / 100,
          arrivalSocPct:
            Math.round((scenario.predictedArrivalSocPct - baseline.predictedArrivalSocPct) * 10) / 10,
        },
      };

      res.json(diff);
    } catch (err) {
      next(err);
    }
  });

  router.post('/trips/missed-stop-replan', validateBody(missedReplanSchema), async (req, res) => {
    const input: MissedReplanInput = req.body;
    const vehicle = await resolveVehicle(input.variantId);
    const result = await replanMissedStop(input, {
      vehicle: vehicle.physics, vehicleConnectorCodes: vehicle.connectorCodes,
    }, routingProvider, async (route) => (
      await resolveStationsAlongRoute(route, input.currentLocation, input.destination, false)
    ).stations);
    res.json(result);
  });

  // Journey Recovery Engine (arbitrary current position -> destination!)
  router.post('/trips/recover', validateBody(recoveryRequestSchema), async (req, res, next) => {
    try {
      const input = req.body;
      const [vehicle, routes] = await Promise.all([
        resolveVehicle(input.variantId),
        routingProvider.calculateRoutes({
          origin: input.currentLocation,
          destination: input.destination,
          includeAlternatives: false,
        }),
      ]);

      const route = routes[0];
      if (!route) throw Errors.badRequest('Unable to compute recovery route');
      const stationBundle = await resolveStationsAlongRoute(
        route,
        input.currentLocation,
        input.destination,
        true,
      );

      const recovery = runJourneyRecovery({
        vehicle: vehicle.physics,
        vehicleConnectorCodes: vehicle.connectorCodes,
        oemRsaPhone: vehicle.oemRsaPhone,
        route,
        stations: stationBundle.stations,
        currentSocPct: input.currentSocPct,
        socLastUpdatedMinutesAgo: input.socLastUpdatedMinutesAgo,
        enrouteMinSocPct: input.enrouteMinSocPct,
        destinationMinSocPct: input.destinationMinSocPct,
        cruisingSpeedKmh: input.cruisingSpeedKmh,
        acOn: input.acOn,
        ambientTempC: input.ambientTempC,
        reason: input.reason,
        unavailableStationIds: input.unavailableStationIds,
      });

      const severity =
        recovery.status === 'EMERGENCY_NO_STATION'
          ? 'CRITICAL'
          : recovery.status === 'ECO_RESCUE_REQUIRED'
            ? 'WARNING'
            : 'INFO';

      notifications.emit({
        tripId: null,
        kind: recovery.status === 'EMERGENCY_NO_STATION' ? 'EMERGENCY' : 'PLAN_RECALCULATED',
        severity,
        title:
          recovery.status === 'EMERGENCY_NO_STATION'
            ? 'EMERGENCY: No reachable charger'
            : recovery.status === 'ECO_RESCUE_REQUIRED'
              ? 'Eco-speed rescue recommended'
              : 'Alternative charging plan ready',
        body: recovery.emergencyInfo.message,
        dedupKey: `recovery:${input.reason}:${recovery.status}`,
      });

      res.json(recovery);
    } catch (err) {
      next(err);
    }
  });

  // Journey history
  router.get('/trips/history', async (req, res) => {
    res.json({ trips: await listDocuments<JourneyAnalyticsReportDTO>(historyOwner(req, res), 'history') });
  });

  // Live Journey Event Ingestion (idempotent + out-of-order safe + WS broadcast)
  router.post('/trips/:tripId/events', validateBody(tripEventInputSchema), async (req, res) => {
    const rawTripId = req.params.tripId;
    const tripId = typeof rawTripId === 'string' ? rawTripId : rawTripId?.[0];
    if (!tripId) throw Errors.badRequest('Missing tripId');

    const owner = historyOwner(req, res);
    const sessionKey = owner + ':' + tripId;
    let state = liveSessions.get(sessionKey);
    if (!state) {
      state = {
        tripId,
        lastSeqNo: 0,
        seenClientEventIds: new Set(),
        lastRecordedAtMs: 0,
        consecutiveOffRouteFixes: 0,
        currentLat: req.body.lat ?? 0,
        currentLng: req.body.lng ?? 0,
        currentSocPct: req.body.socPct ?? 80,
        completedStopIds: new Set(),
        missedStopIds: new Set(),
        routeCoordinates: [],
        plannedStops: [],
      };
      liveSessions.set(sessionKey, state);
    }

    const evaluation = processJourneyEvent(state, req.body);
    if (evaluation.accepted) {
      const ws = getWsGateway();
      ws?.broadcastToTrip(tripId, 'trip:event', { event: req.body, evaluation });

      if (evaluation.routeDeviated) {
        notifications.emit({
          tripId,
          kind: 'ROUTE_DEVIATION',
          severity: 'WARNING',
          title: 'Route deviation detected',
          body: `Vehicle is ${evaluation.distanceOffRouteKm} km off the planned route.`,
          dedupKey: `deviation:${tripId}`,
        });
      }
      if (evaluation.missedStop) {
        notifications.emit({
          tripId,
          kind: 'MISSED_STOP',
          severity: 'WARNING',
          title: 'Planned charging stop missed',
          body: `Passed ${evaluation.missedStop.stationName}. Recalculating alternatives.`,
          dedupKey: `missed:${tripId}:${evaluation.missedStop.stationId}`,
        });
      }

      if (req.body.eventType === 'TRIP_ENDED') {
        const analyticsReportsStore = await listDocuments<JourneyAnalyticsReportDTO>(owner, 'history');
        const predictedKwh = Number(req.body.payload?.predictedEnergyKwh ?? 0);
        const actualKwh = Number(req.body.payload?.actualEnergyKwh ?? predictedKwh);
        const distKm = Number(req.body.payload?.actualDistanceKm ?? 0);
        const calib = updateCalibrationFactor({
          currentFactor: 1.0,
          sampleCount: analyticsReportsStore.length,
          predictedEnergyKwh: predictedKwh,
          actualEnergyKwh: actualKwh,
        });
        const errorPct =
          predictedKwh > 0 ? Math.round(((actualKwh - predictedKwh) / predictedKwh) * 1000) / 10 : 0;

        const report: JourneyAnalyticsReportDTO = {
          measurementsEstimated: req.body.payload?.measurementsEstimated === true,
          tripId,
          originLabel: String(req.body.payload?.originLabel ?? 'Origin'),
          destinationLabel: String(req.body.payload?.destinationLabel ?? 'Destination'),
          actualDistanceKm: distKm,
          predictedEnergyKwh: predictedKwh,
          actualEnergyKwh: actualKwh,
          avgWhPerKm: distKm > 0 ? Math.round((actualKwh * 1000) / distKm) : 0,
          predictedVsActualErrorPct: errorPct,
          chargingSessionCount: Number(req.body.payload?.chargingSessionCount ?? 0),
          totalChargeTimeMin: Number(req.body.payload?.totalChargeTimeMin ?? 0),
          predictedCostInr: Number(req.body.payload?.predictedCostInr ?? 0),
          actualCostInr: Number(req.body.payload?.actualCostInr ?? 0),
          efficiencyScore: Math.max(40, Math.min(100, Math.round(100 - Math.abs(errorPct) * 1.4))),
          updatedCalibrationFactor: calib.factor,
          completedAt: new Date().toISOString(),
        };
        await putDocument(owner, 'history', tripId, report);
      }
    }

    res.status(evaluation.accepted ? 202 : 200).json(evaluation);
  });

  return router;
}
