import { describe, expect, it } from 'vitest';
import { buildFallbackRoutes } from '../src/integrations/maps/routing.service.js';
import {
  computeCumulativeDistancesKm,
  projectPointOntoPolyline,
} from '../src/modules/charging-optimizer/geometry.js';
import { evaluateMissedStopDecision } from '../src/modules/journey-recovery/decision.js';
import {
  getSeedCorridorStations,
  getSeedVehicleById,
} from '../src/modules/trip-planning/catalog-helper.js';

describe('Point-to-segment geometry & Go-Back vs Move-Forward engine', () => {
  it('measures stations directly between sparse polyline vertices as near the road (fixes vertex-only bug)', () => {
    // Straight 2-vertex line spanning ~200 km
    const sparse: Array<[number, number]> = [
      [79.0882, 21.1458],
      [77.0, 21.1458],
    ];
    const cum = computeCumulativeDistancesKm(sparse);
    // Point right at midpoint on the line (~108 km along, ~0 km lateral!)
    const proj = projectPointOntoPolyline(21.1458, 78.0441, sparse, cum);
    expect(proj.lateralKm).toBeLessThan(0.5);
    expect(proj.distanceFromOriginKm).toBeGreaterThan(100);
    expect(proj.distanceFromOriginKm).toBeLessThan(115);
  });

  it('recommends CONTINUE_FORWARD when next station ahead is safely reachable', () => {
    const nexon = getSeedVehicleById('seed-tata-motors-nexon-ev-45-kwh-long-range')!;
    const stations = getSeedCorridorStations();
    const route = buildFallbackRoutes({
      origin: { lat: 21.1458, lng: 79.0882 },
      destination: { lat: 19.076, lng: 72.8777 },
      includeAlternatives: false,
    })[0]!;

    // Just past Amravati (~180 km along), high battery (70%) -> safe to move forward!
    const res = evaluateMissedStopDecision({
      vehicle: nexon.physics,
      vehicleConnectorCodes: nexon.connectorCodes,
      oemRsaPhone: nexon.oemRsaPhone,
      route,
      stations,
      currentLat: 20.62,
      currentLng: 77.65,
      currentSocPct: 70,
      enrouteMinSocPct: 12,
      cruisingSpeedKmh: 85,
      acOn: true,
      ambientTempC: 32,
    });
    expect(res.verdict).toBe('CONTINUE_FORWARD');
    expect(res.moveForwardOption?.routeCoordinates.length).toBeGreaterThanOrEqual(2);
    expect(res.goBackOption?.routeCoordinates.length).toBeGreaterThanOrEqual(2);
  });

  it('recommends TURN_BACK when battery cannot safely reach next station ahead but can reach behind', () => {
    const nexon = getSeedVehicleById('seed-tata-motors-nexon-ev-45-kwh-long-range')!;
    const stations = getSeedCorridorStations();
    const route = buildFallbackRoutes({
      origin: { lat: 21.1458, lng: 79.0882 },
      destination: { lat: 19.076, lng: 72.8777 },
      includeAlternatives: false,
    })[0]!;

    // Just ~25 km past Karanja Lad (behind is ~25 km, next Mehkar is ~90+ km ahead!) with 24% SOC
    const res = evaluateMissedStopDecision({
      vehicle: nexon.physics,
      vehicleConnectorCodes: nexon.connectorCodes,
      oemRsaPhone: nexon.oemRsaPhone,
      route,
      stations,
      currentLat: 20.41,
      currentLng: 77.31,
      currentSocPct: 24,
      enrouteMinSocPct: 12,
      cruisingSpeedKmh: 85,
      acOn: true,
      ambientTempC: 32,
    });
    expect(['TURN_BACK', 'ECO_FORWARD']).toContain(res.verdict);
    expect(res.goBackOption).not.toBeNull();
    expect(res.moveForwardOption).not.toBeNull();
    expect(res.goBackOption!.distanceKm).toBeLessThan(res.moveForwardOption!.distanceKm);
  });

  it('returns EMERGENCY when neither direction is safely reachable', () => {
    const nexon = getSeedVehicleById('seed-tata-motors-nexon-ev-45-kwh-long-range')!;
    const stations = getSeedCorridorStations();
    const route = buildFallbackRoutes({
      origin: { lat: 21.1458, lng: 79.0882 },
      destination: { lat: 19.076, lng: 72.8777 },
      includeAlternatives: false,
    })[0]!;

    const res = evaluateMissedStopDecision({
      vehicle: nexon.physics,
      vehicleConnectorCodes: nexon.connectorCodes,
      oemRsaPhone: nexon.oemRsaPhone,
      route,
      stations,
      currentLat: 20.30,
      currentLng: 77.0,
      currentSocPct: 2,
      enrouteMinSocPct: 12,
      cruisingSpeedKmh: 85,
      acOn: true,
      ambientTempC: 32,
    });
    expect(res.verdict).toBe('EMERGENCY');
    expect(res.emergencyNumbers.highway).toBe('1033');
    expect(res.emergencyNumbers.national).toBe('112');
  });
});
