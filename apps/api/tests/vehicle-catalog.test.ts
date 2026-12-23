import { describe, expect, it } from 'vitest';
import request from 'supertest';
import { createApp } from '../src/app.js';
import { buildFallbackRoutes } from '../src/integrations/maps/routing.service.js';
import { optimizeChargingStops } from '../src/modules/charging-optimizer/optimizer.js';
import {
  getIndia2026VehicleById, getSeedVehicleById, listPlannerVehicles, loadIndiaCatalog,
} from '../src/modules/trip-planning/catalog-helper.js';
import { rangePredictRequestSchema } from '@chargepilot/shared';

describe('India vehicle catalog', () => {
  const catalog = loadIndiaCatalog();
  const profiles = listPlannerVehicles();

  it('has a distinct model image, source and stable ID for each entry', () => {
    const { vehicles } = catalog;
    expect(vehicles.length).toBe(catalog.vehicle_count);
    expect(new Set(vehicles.map((v) => v.image_url)).size).toBe(vehicles.length);
    expect(new Set(profiles.map((v) => v.variantId)).size).toBe(profiles.length);
    for (const model of vehicles) {
      expect(new URL(model.image_url).protocol).toBe('https:');
      expect(new URL(model.image_source).protocol).toBe('https:');
      expect(model.variants.some((v) => v.variantId === 'india-2026:' + model.id)).toBe(true);
      for (const v of model.variants) {
        expect(v.rangeKm).toBeGreaterThan(0);
        expect(new URL(v.sourceUrl).protocol).toBe('https:');
        const result = getIndia2026VehicleById(v.variantId);
        const profile = profiles.find((p) => p.variantId === v.variantId);
        if (!v.batteryKwh || !v.connectorCodes.length) {
          expect(result).toBeNull();
          expect(profile).toBeUndefined();
          continue;
        }
        expect(profile?.imageUrl).toBe(model.image_url);
        expect(result?.physics.grossCapacityKwh).toBe(v.batteryKwh);
        expect(result?.connectorCodes).toEqual(v.connectorCodes);
        expect(rangePredictRequestSchema.safeParse({ variantId: v.variantId, socPct: 85 }).success).toBe(true);
      }
    }
  });

  it('uses the exact pack and refuses unknown profiles instead of silently substituting a car', async () => {
    const nexon = catalog.vehicles.find((m) => m.model === 'Tata Nexon EV')!;
    expect(nexon.variants.map((v) => getIndia2026VehicleById(v.variantId)?.grossCapacityKwh)).toEqual([30, 40.5, 45]);
    expect(getSeedVehicleById('seed-unknown')).toBeNull();
    expect(getIndia2026VehicleById('india-2026:ev-in-009:unknown')).toBeNull();
    const app = createApp();
    for (const v of nexon.variants) {
      const res = await request(app).post('/api/v1/range/predict').send({ variantId: v.variantId, socPct: 80 });
      expect(res.status).toBe(200);
      expect(res.body.usableCapacityKwh).toBeCloseTo(v.batteryKwh! * 0.95);
    }
  });

  it('restricts the standard Comet to Type 2 AC and its own power limit', () => {
    const car = getIndia2026VehicleById('india-2026:ev-in-005')!;
    expect(car.connectorCodes).toEqual(['TYPE2_AC']);
    expect(car.physics.maxDcPowerKw).toBeNull();
    const route = buildFallbackRoutes({ origin: { lat: 20, lng: 78 }, destination: { lat: 20, lng: 78.8 } })[0]!;
    const plan = optimizeChargingStops({
      vehicle: car.physics, vehicleConnectorCodes: car.connectorCodes, route, mode: 'FASTEST',
      stations: [{ id: 'mixed', name: 'Mixed', city: 'Test', operatorName: 'Test', lat: 20, lng: 78.24,
        connectorCodes: ['CCS2', 'TYPE2_AC'], maxPowerKw: 120, pricePerKwhInr: 15, sessionFeeInr: 0,
        currentStatus: 'AVAILABLE', reliabilityScore: null, isSimulated: false }],
      initialSocPct: 55, enrouteMinSocPct: 8, destinationMinSocPct: 12, cruisingSpeedKmh: 70,
      acOn: true, ambientTempC: 26, trafficFactor: 1, headwindKmh: 0, rainIntensity: 'NONE',
    });
    expect(plan.stops[0]).toMatchObject({ connectorCode: 'TYPE2_AC', effectivePowerKw: 3.3 });
  });
});
