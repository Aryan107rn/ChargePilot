import { describe, expect, it } from 'vitest';
import { rangePredictRequestSchema } from '@chargepilot/shared';
import {
  predictVehicleRange,
  type VehiclePhysicsInput,
} from '../src/modules/range-prediction/calculator.js';

const nexon45UnknownAero: VehiclePhysicsInput = {
  variantId: '11111111-1111-4111-8111-111111111111',
  bodyType: 'COMPACT_SUV',
  grossCapacityKwh: 45,
  usableCapacityKwh: null,
  curbWeightKg: null,
  dragCoefficientCd: null,
  frontalAreaM2: null,
  nominalWhPerKm: null,
  maxDcPowerKw: 60,
  certifiedRangeKm: 489,
  independentRealWorldRangeKm: 350,
};

const fullyKnownEv: VehiclePhysicsInput = {
  variantId: '22222222-2222-4222-8222-222222222222',
  bodyType: 'SUV',
  grossCapacityKwh: 64,
  usableCapacityKwh: 60,
  curbWeightKg: 1720,
  dragCoefficientCd: 0.29,
  frontalAreaM2: 2.55,
  nominalWhPerKm: 155,
  maxDcPowerKw: 80,
  certifiedRangeKm: 521,
  independentRealWorldRangeKm: 410,
};

describe('predictVehicleRange (Stage 1 physics model)', () => {
  it('enforces min <= mid <= max range ordering and returns honest disclaimer', () => {
    const req = rangePredictRequestSchema.parse({
      variantId: nexon45UnknownAero.variantId,
      socPct: 80,
      avgSpeedKmh: 90,
      acOn: true,
      ambientTempC: 35,
    });
    const res = predictVehicleRange(nexon45UnknownAero, req);

    expect(res.estimatedRangeMinKm).toBeLessThan(res.estimatedRangeMidKm);
    expect(res.estimatedRangeMidKm).toBeLessThan(res.estimatedRangeMaxKm);
    expect(res.capacityBasis).toBe('GROSS_DERATED_ESTIMATE');
    expect(res.usableCapacityKwh).toBeCloseTo(42.75, 2);
    expect(res.confidenceLevel).toBe('LOW'); // Missing usable, curb weight, Cd/A
    expect(res.assumptions.length).toBeGreaterThanOrEqual(3);
    expect(res.disclaimer.toLowerCase()).toContain('not guaranteed');
  });

  it('gives higher confidence when OEM specs are verified and SOH is provided', () => {
    const req = rangePredictRequestSchema.parse({
      variantId: fullyKnownEv.variantId,
      socPct: 90,
      avgSpeedKmh: 85,
      acOn: true,
      ambientTempC: 30,
      sohPct: 97,
    });
    const res = predictVehicleRange(fullyKnownEv, req);
    expect(res.capacityBasis).toBe('USABLE_VERIFIED');
    expect(res.confidenceLevel).toBe('HIGH');
  });

  it('predicts substantially lower range at expressway speed (120 km/h) vs 70 km/h', () => {
    const slow = predictVehicleRange(
      fullyKnownEv,
      rangePredictRequestSchema.parse({
        variantId: fullyKnownEv.variantId,
        socPct: 80,
        avgSpeedKmh: 70,
        acOn: false,
        ambientTempC: 28,
      }),
    );
    const fast = predictVehicleRange(
      fullyKnownEv,
      rangePredictRequestSchema.parse({
        variantId: fullyKnownEv.variantId,
        socPct: 80,
        avgSpeedKmh: 120,
        acOn: false,
        ambientTempC: 28,
      }),
    );
    expect(fast.predictedWhPerKm).toBeGreaterThan(slow.predictedWhPerKm * 1.3);
    expect(fast.estimatedRangeMidKm).toBeLessThan(slow.estimatedRangeMidKm * 0.78);
  });

  it('models uphill climb penalty and capped downhill regen asymmetrically (Kasara Ghat)', () => {
    const flat = predictVehicleRange(
      fullyKnownEv,
      rangePredictRequestSchema.parse({
        variantId: fullyKnownEv.variantId,
        socPct: 80,
        distanceKm: 40,
        avgSpeedKmh: 65,
        acOn: true,
        ambientTempC: 28,
      }),
    );
    const uphill = predictVehicleRange(
      fullyKnownEv,
      rangePredictRequestSchema.parse({
        variantId: fullyKnownEv.variantId,
        socPct: 80,
        distanceKm: 40,
        avgSpeedKmh: 65,
        acOn: true,
        ambientTempC: 28,
        elevationGainM: 600,
      }),
    );
    const downhill = predictVehicleRange(
      fullyKnownEv,
      rangePredictRequestSchema.parse({
        variantId: fullyKnownEv.variantId,
        socPct: 80,
        distanceKm: 40,
        avgSpeedKmh: 65,
        acOn: true,
        ambientTempC: 28,
        elevationLossM: 600,
      }),
    );

    expect(uphill.predictedWhPerKm).toBeGreaterThan(flat.predictedWhPerKm);
    expect(downhill.predictedWhPerKm).toBeLessThan(flat.predictedWhPerKm);
    // Climb cost must always exceed regen recovery due to drivetrain/regen efficiency losses
    const climbDelta = uphill.predictedWhPerKm - flat.predictedWhPerKm;
    const regenDelta = flat.predictedWhPerKm - downhill.predictedWhPerKm;
    expect(climbDelta).toBeGreaterThan(regenDelta);
    expect(uphill.predictedArrivalSocMinPct).not.toBeNull();
    expect(uphill.predictedArrivalSocMinPct!).toBeLessThanOrEqual(uphill.predictedArrivalSocMidPct!);
  });

  it('reflects Nagpur summer AC cooling penalty (42°C AC on vs off)', () => {
    const acOff = predictVehicleRange(
      fullyKnownEv,
      rangePredictRequestSchema.parse({
        variantId: fullyKnownEv.variantId,
        socPct: 100,
        avgSpeedKmh: 75,
        acOn: false,
        ambientTempC: 42,
      }),
    );
    const acOn = predictVehicleRange(
      fullyKnownEv,
      rangePredictRequestSchema.parse({
        variantId: fullyKnownEv.variantId,
        socPct: 100,
        avgSpeedKmh: 75,
        acOn: true,
        ambientTempC: 42,
      }),
    );
    expect(acOn.predictedWhPerKm).toBeGreaterThan(acOff.predictedWhPerKm + 25);
    expect(acOn.factors.some((f) => f.code === 'HVAC')).toBe(true);
  });

  it('applies personalized calibration factor and marks calibrationApplied', () => {
    const base = predictVehicleRange(
      fullyKnownEv,
      rangePredictRequestSchema.parse({
        variantId: fullyKnownEv.variantId,
        socPct: 80,
        avgSpeedKmh: 85,
      }),
    );
    const calib = predictVehicleRange(
      fullyKnownEv,
      rangePredictRequestSchema.parse({
        variantId: fullyKnownEv.variantId,
        socPct: 80,
        avgSpeedKmh: 85,
        calibrationFactor: 1.15,
      }),
    );
    expect(calib.calibrationApplied).toBe(true);
    expect(calib.predictedWhPerKm).toBeCloseTo(base.predictedWhPerKm * 1.15, 0);
  });

  it('widens uncertainty / adds assumption when manual SOC reading is stale', () => {
    const fresh = predictVehicleRange(
      fullyKnownEv,
      rangePredictRequestSchema.parse({
        variantId: fullyKnownEv.variantId,
        socPct: 60,
        avgSpeedKmh: 85,
        sohPct: 98,
        socLastUpdatedMinutesAgo: 5,
      }),
    );
    const stale = predictVehicleRange(
      fullyKnownEv,
      rangePredictRequestSchema.parse({
        variantId: fullyKnownEv.variantId,
        socPct: 60,
        avgSpeedKmh: 85,
        sohPct: 98,
        socLastUpdatedMinutesAgo: 240,
      }),
    );
    expect(stale.estimatedRangeMinKm).toBeLessThan(fresh.estimatedRangeMinKm);
    expect(stale.assumptions.some((a) => a.includes('240 min old'))).toBe(true);
  });

  it('throws if neither usable nor gross capacity is known', () => {
    expect(() =>
      predictVehicleRange(
        { ...fullyKnownEv, grossCapacityKwh: null, usableCapacityKwh: null },
        rangePredictRequestSchema.parse({ variantId: fullyKnownEv.variantId, socPct: 50 }),
      ),
    ).toThrow(/battery capacity/i);
  });
});
