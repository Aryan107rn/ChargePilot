import { describe, expect, it } from 'vitest';
import { buildFallbackRoutes } from '../src/integrations/maps/routing.service.js';
import {
  estimateChargeDurationMin,
  optimizeChargingStops,
} from '../src/modules/charging-optimizer/optimizer.js';
import { runJourneyRecovery } from '../src/modules/journey-recovery/recovery.js';
import {
  getSeedCorridorStations,
  getSeedVehicleById,
} from '../src/modules/trip-planning/catalog-helper.js';

const NAGPUR = { lat: 21.1458, lng: 79.0882, label: 'Nagpur' };
const MUMBAI = { lat: 19.076, lng: 72.8777, label: 'Mumbai' };

describe('Charging Stop Optimizer & Journey Recovery (Nagpur -> Mumbai E2E)', () => {
  const nexon45 = getSeedVehicleById('seed-tata-motors-nexon-ev-45-kwh-long-range')!;
  const comet = getSeedVehicleById('seed-mg-motor-comet-ev-17-3-kwh-standard-ac-only')!;
  const stations = getSeedCorridorStations();
  const route = buildFallbackRoutes({
    origin: NAGPUR,
    destination: MUMBAI,
    includeAlternatives: false,
  })[0]!;

  it('models DC charging taper curve (80-100% slower than 20-40%)', () => {
    const low = estimateChargeDurationMin(45, 20, 40, 60, true);
    const high = estimateChargeDurationMin(45, 80, 100, 60, true);
    expect(high.durationMin).toBeGreaterThan(low.durationMin * 2);
  });

  it('Scenario 1: plans feasible Nagpur -> Mumbai journey across FASTEST, BALANCED, CHEAPEST', () => {
    for (const mode of ['FASTEST', 'BALANCED', 'CHEAPEST'] as const) {
      const plan = optimizeChargingStops({
        vehicle: nexon45.physics,
        vehicleConnectorCodes: nexon45.connectorCodes,
        route,
        stations,
        initialSocPct: 92,
        enrouteMinSocPct: 12,
        destinationMinSocPct: 15,
        mode,
        cruisingSpeedKmh: 85,
        acOn: true,
        ambientTempC: 30,
        trafficFactor: 1.05,
        headwindKmh: 0,
        rainIntensity: 'NONE',
      });
      expect(plan.feasible).toBe(true);
      expect(plan.stops.length).toBeGreaterThanOrEqual(2);
      expect(plan.stops.every((s) => s.conservativeArrivalSocPct >= 12)).toBe(true);
      expect(plan.conservativeArrivalSocPct).toBeGreaterThanOrEqual(15);
      expect(plan.stops[0]!.reasons.length).toBeGreaterThanOrEqual(2);
    }
  });

  it('bills the selected stations at their own rates and sums rounded sessions', () => {
    for (const rate of [null, 0, 18.73]) {
      const plan = optimizeChargingStops({
        vehicle: nexon45.physics,
        vehicleConnectorCodes: nexon45.connectorCodes,
        route,
        stations: stations.map((s, i) => ({
          ...s, pricePerKwhInr: rate === 18.73 ? rate + i : rate, sessionFeeInr: 5.25,
        })),
        initialSocPct: 92, enrouteMinSocPct: 12, destinationMinSocPct: 15,
        mode: 'CHEAPEST', cruisingSpeedKmh: 85, acOn: true,
        ambientTempC: 30, trafficFactor: 1.05, headwindKmh: 0, rainIntensity: 'NONE',
      });
      expect(plan.stops.length).toBeGreaterThanOrEqual(2);
      let totalPaise = 0;
      for (const stop of plan.stops) {
        const index = stations.findIndex((s) => s.id === stop.stationId);
        const applied = rate === 18.73 ? rate + index : rate ?? 20;
        expect(stop.pricing).toEqual({
          rateInrPerKwh: applied, usedFallbackRate: rate === null, sessionFeeInr: 5.25,
        });
        const paise = Math.round(stop.energyToChargeKwh * applied * 100 + 1e-7) + 525;
        expect(stop.estimatedCostInr).toBe(paise / 100);
        totalPaise += paise;
      }
      expect(plan.totalChargingCostInr).toBe(totalPaise / 100);
    }
  });

  it('rejects AC-only EV (MG Comet) from CCS2-only expressway plan safely', () => {
    const plan = optimizeChargingStops({
      vehicle: comet.physics,
      vehicleConnectorCodes: comet.connectorCodes,
      route,
      stations: stations.map((s) => ({ ...s, connectorCodes: ['CCS2'] })),
      initialSocPct: 100,
      enrouteMinSocPct: 12,
      destinationMinSocPct: 15,
      mode: 'FASTEST',
      cruisingSpeedKmh: 75,
      acOn: false,
      ambientTempC: 28,
      trafficFactor: 1.0,
      headwindKmh: 0,
      rainIntensity: 'NONE',
    });
    expect(plan.feasible).toBe(false);
    expect(plan.infeasibilityReason).toBeTruthy();
  });

  it('Scenario 2: higher speed + Vidarbha heat increases predicted energy demand', () => {
    const mild = optimizeChargingStops({
      vehicle: nexon45.physics,
      vehicleConnectorCodes: nexon45.connectorCodes,
      route,
      stations,
      initialSocPct: 95,
      enrouteMinSocPct: 12,
      destinationMinSocPct: 15,
      mode: 'BALANCED',
      cruisingSpeedKmh: 80,
      acOn: false,
      ambientTempC: 26,
      trafficFactor: 1.0,
      headwindKmh: 0,
      rainIntensity: 'NONE',
    });
    const harsh = optimizeChargingStops({
      vehicle: nexon45.physics,
      vehicleConnectorCodes: nexon45.connectorCodes,
      route,
      stations,
      initialSocPct: 95,
      enrouteMinSocPct: 12,
      destinationMinSocPct: 15,
      mode: 'BALANCED',
      cruisingSpeedKmh: 112,
      acOn: true,
      ambientTempC: 42,
      trafficFactor: 1.1,
      headwindKmh: 15,
      rainIntensity: 'NONE',
    });
    expect(harsh.totalEnergyKwh).toBeGreaterThan(mild.totalEnergyKwh * 1.25);
  });

  it('Scenario 3 & 4: recovers cleanly when a mid-corridor station is unavailable or missed', () => {
    const recovery = runJourneyRecovery({
      vehicle: nexon45.physics,
      vehicleConnectorCodes: nexon45.connectorCodes,
      oemRsaPhone: nexon45.oemRsaPhone,
      route,
      stations,
      currentSocPct: 88,
      socLastUpdatedMinutesAgo: 5,
      enrouteMinSocPct: 12,
      destinationMinSocPct: 15,
      cruisingSpeedKmh: 85,
      acOn: true,
      ambientTempC: 32,
      reason: 'STATION_UNAVAILABLE',
      unavailableStationIds: ['SIM-NM-007'], // Block Chh. Sambhajinagar hub
    });
    expect(recovery.status).toBe('RECOVERY_AVAILABLE');
    expect(recovery.options.length).toBeGreaterThanOrEqual(1);
    expect(
      recovery.options[0]!.plan.stops.some((s) => s.stationId === 'SIM-NM-007'),
    ).toBe(false);
  });

  it('Scenario 7: triggers EMERGENCY_NO_STATION with 112/1033/OEM RSA when stranded', () => {
    const emergency = runJourneyRecovery({
      vehicle: nexon45.physics,
      vehicleConnectorCodes: nexon45.connectorCodes,
      oemRsaPhone: nexon45.oemRsaPhone,
      route,
      stations,
      currentSocPct: 2, // stranded critically low
      socLastUpdatedMinutesAgo: 90,
      enrouteMinSocPct: 12,
      destinationMinSocPct: 15,
      cruisingSpeedKmh: 90,
      acOn: true,
      ambientTempC: 36,
      reason: 'HIGH_CONSUMPTION',
      unavailableStationIds: [],
    });
    expect(emergency.status).toBe('EMERGENCY_NO_STATION');
    expect(emergency.staleSocWarning).toBe(true);
    expect(emergency.emergencyInfo.nationalEmergency).toBe('112');
    expect(emergency.emergencyInfo.highwayHelpline).toBe('1033');
    expect(emergency.emergencyInfo.oemRsaPhone).toBeTruthy();
  });
});
