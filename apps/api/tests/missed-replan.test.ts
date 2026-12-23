import { describe, expect, it } from 'vitest';
import { missedReplanSchema, type RouteAlternativeDTO } from '@chargepilot/shared';
import type { MapRoutingProvider } from '../src/integrations/maps/routing.service.js';
import { replanMissedStop } from '../src/modules/journey-recovery/missed.js';
import { getSeedCorridorStations, getSeedVehicleById } from '../src/modules/trip-planning/catalog-helper.js';

const ev = getSeedVehicleById('seed-tata-motors-nexon-ev-45-kwh-long-range')!;
const vehicle = { vehicle: ev.physics, vehicleConnectorCodes: ev.connectorCodes };
const stations = [74.96, 75.2].map((lng, i) => ({
  ...getSeedCorridorStations()[0]!, id: String(i), name: i ? 'Next' : 'Missed',
  lat: 20, lng, currentStatus: 'UNKNOWN' as const, pricePerKwhInr: 16, isSimulated: false,
}));
const input = missedReplanSchema.parse({
  variantId: ev.variantId, currentLocation: { lat: 20, lng: 75 },
  destination: { lat: 20, lng: 76.5 }, currentSocPct: 30,
  missedStationId: '0', originalCoordinates: [[74, 20], [76.5, 20]],
});

function routing(forwardKm: number, returnKm: number, fallback = false): MapRoutingProvider {
  return {
    name: 'test',
    async calculateRoutes({ origin, destination, waypoints }) {
      const via = waypoints?.[0];
      const distance = via && via.lng > origin.lng ? forwardKm : returnKm;
      const route: RouteAlternativeDTO = {
        id: 'road', label: 'Test', provider: fallback ? 'ESTIMATED_FALLBACK' : 'OSRM_OSM',
        coordinates: [origin, ...waypoints ?? [], destination].map((p) => [p.lng, p.lat]),
        legs: via ? [{ distanceKm: distance, durationMin: distance, snapDistanceM: 10 }] : [],
        elevationProfile: [], elevationGainM: 0, elevationLossM: 0,
        tollEstimateInr: null, tollIsApproximate: false, warnings: [],
        distanceKm: 170, durationMin: 150,
      };
      return [route];
    },
  };
}

describe('Missed charging stop', () => {
  it('looks for chargers on the new GPS corridor after leaving the original road', async () => {
    const r = await replanMissedStop({ ...input, missedStationId: undefined, originalCoordinates: [[74,21],[76,21]] },
      vehicle, routing(20,5), async route => route.coordinates[0]?.[1] === 20 ? stations : []);
    expect(r.verdict).toBe('CONTINUE_FORWARD');
    expect(r.plan?.stops[0]?.stationId).toBe('1');
  });
  it('replaces the missed stop with a billed forward stop and a complete new route', async () => {
    const r = await replanMissedStop(input, vehicle, routing(20, 5), async () => stations);
    expect(r.verdict).toBe('CONTINUE_FORWARD');
    expect(r.plan?.stops[0]?.stationId).toBe('1');
    expect(r.plan?.stops.some((s) => s.stationId === '0')).toBe(false);
    expect(r.checks[0]?.stop?.chargeDurationMin).toBeGreaterThan(0);
    expect(r.checks[0]?.stop?.estimatedCostInr).toBeGreaterThan(0);
    expect(r.plan?.route.coordinates[0]).toEqual([75, 20]);
  });

  it('uses the routed return distance and only turns back when that route meets reserve', async () => {
    const r = await replanMissedStop(input, vehicle, routing(100, 9), async () => stations);
    expect(r.verdict).toBe('TURN_BACK');
    expect(r.checks.map((c) => c.status)).toEqual(['BELOW_RESERVE', 'REACHABLE']);
    expect(r.plan?.stops[0]?.stationId).toBe('0');
    expect(r.plan?.stops[0]?.distanceFromOriginKm).toBe(9);
  });

  it('does not suggest a return when the road back is too long or unverified', async () => {
    for (const router of [routing(100, 95), routing(20, 5, true)]) {
      const r = await replanMissedStop(input, vehicle, router, async () => stations);
      expect(r.verdict).toBe('NO_PLAN');
      expect(r.plan).toBeNull();
    }
  });

  it('skips blocked, simulated and broken chargers', async () => {
    const r = await replanMissedStop({ ...input, unavailableStationIds: ['0'] }, vehicle, routing(20, 5),
      async () => [stations[0]!, { ...stations[1]!, isSimulated: true }, { ...stations[1]!, currentStatus: 'FAULTED' }]);
    expect(r.verdict).toBe('NO_PLAN');
    expect(r.checks).toEqual([]);
  });

  it('can continue without charging at high battery', async () => {
    const r = await replanMissedStop({ ...input, currentSocPct: 100 }, vehicle, routing(20, 5), async () => []);
    expect(r.verdict).toBe('DIRECT');
    expect(r.plan?.totalChargingCostInr).toBe(0);
  });
});
