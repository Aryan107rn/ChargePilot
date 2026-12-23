import { randomUUID } from 'node:crypto';
import type { BodyType, UserVehicleDTO, TestCycle } from '@chargepilot/shared';
import { getIndia2026VehicleById, loadIndiaCatalog } from '../trip-planning/catalog-helper.js';
import { Errors } from '../../shared/errors.js';

export function catalogGarageVehicle(variantId: string): UserVehicleDTO {
  const info = getIndia2026VehicleById(variantId);
  const model = loadIndiaCatalog().vehicles.find((m) => m.variants.some((v) => v.variantId === variantId));
  const variant = model?.variants.find((v) => v.variantId === variantId);
  if (!info || !model || !variant) throw Errors.badRequest('Choose a vehicle with a confirmed battery and charging connector.');
  const cycles: Record<string, TestCycle> = { 'MIDC P1 + P2': 'MIDC_FULL', MIDC: 'MIDC_FULL', ARAI: 'ARAI', WLTP: 'WLTP' };
  const cycle = cycles[variant.cycle ?? ''] ?? null;
  return {
    id: randomUUID(), variantId, nickname: null, registrationLast4: null, currentSocPct: null,
    lastSocUpdatedAt: null, batteryHealthSohPct: null, calibratedWhPerKmFactor: 1,
    calibrationSampleCount: 0, isDefault: false,
    variant: {
      variantId, vehicleId: model.id, manufacturerId: model.make, manufacturerName: model.make,
      modelName: model.model, modelYear: 2026, variantName: variant.name, bodyType: info.bodyType as BodyType,
      grossCapacityKwh: variant.batteryKwh, usableCapacityKwh: null, chemistry: 'UNKNOWN',
      certifiedRangeKm: info.certifiedRangeKm, certifiedTestCycle: cycle,
      independentRealWorldRangeKm: variant.testedRangeKm, supportsDc: variant.dcSupported === true,
      maxDcPowerKw: variant.maxDcKw ?? null, maxAcPowerKw: variant.maxAcKw ?? null,
      connectorCodes: variant.connectorCodes, verificationStatus: 'PENDING', confidenceLevel: 'LOW',
    },
  };
}
