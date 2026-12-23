import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { CatalogModel, CatalogVariant, ConnectorCode, IndiaVehicleCatalog, PlannerVehicle } from '@chargepilot/shared';
import {
  SEED_CORRIDOR_STATIONS,
  SEED_MANUFACTURERS,
  SEED_VEHICLE_VARIANTS,
} from '../../db/seed-data.js';
import type { OptimizerStationCandidate } from '../charging-optimizer/optimizer.js';
import type { VehiclePhysicsInput } from '../range-prediction/calculator.js';

export interface ResolvedVehicleInfo {
  variantId: string;
  label: string;
  manufacturer: string;
  bodyType: string;
  oemRsaPhone: string | null;
  physics: VehiclePhysicsInput;
  connectorCodes: ConnectorCode[];
  grossCapacityKwh: number | null;
  usableCapacityKwh: number | null;
  certifiedRangeKm: number | null;
  certifiedTestCycle: string | null;
  realWorldRangeKm: number | null;
  maxDcPowerKw: number | null;
  maxAcPowerKw: number | null;
}

export function slugifyVariantId(manufacturer: string, model: string, variantName: string): string {
  return `seed-${manufacturer}-${model}-${variantName}`
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/(^-|-$)/g, '');
}

export function listSeedVehiclesForPlanner(): ResolvedVehicleInfo[] {
  return SEED_VEHICLE_VARIANTS.map((v) => {
    const mfg = SEED_MANUFACTURERS.find((m) => m.name === v.manufacturer);
    const cert = v.ranges.find((r) => r.rangeType === 'CERTIFIED');
    const real = v.ranges.find((r) => r.rangeType === 'INDEPENDENT_REAL_WORLD');
    const id = slugifyVariantId(v.manufacturer, v.model, v.variantName);
    return {
      variantId: id,
      label: `${v.manufacturer} ${v.model} — ${v.variantName}`,
      manufacturer: v.manufacturer,
      bodyType: v.bodyType,
      oemRsaPhone: mfg?.rsaPhone ?? null,
      physics: {
        variantId: id,
        bodyType: v.bodyType,
        grossCapacityKwh: v.grossCapacityKwh,
        usableCapacityKwh: v.usableCapacityKwh,
        curbWeightKg: v.curbWeightKg,
        dragCoefficientCd: v.dragCoefficientCd,
        frontalAreaM2: v.frontalAreaM2,
        nominalWhPerKm: v.nominalWhPerKm,
        maxAcPowerKw: v.maxAcPowerKw,
        maxDcPowerKw: v.maxDcPowerKw,
        certifiedRangeKm: cert?.rangeKm ?? null,
        independentRealWorldRangeKm: real?.rangeKm ?? null,
      },
      connectorCodes: v.connectors.map((c) => c.code),
      grossCapacityKwh: v.grossCapacityKwh,
      usableCapacityKwh: v.usableCapacityKwh,
      certifiedRangeKm: cert?.rangeKm ?? null,
      certifiedTestCycle: cert?.testCycle ?? null,
      realWorldRangeKm: real?.rangeKm ?? null,
      maxDcPowerKw: v.maxDcPowerKw,
      maxAcPowerKw: v.maxAcPowerKw,
    };
  });
}

export function getSeedVehicleById(variantId: string): ResolvedVehicleInfo | null {
  const all = listSeedVehiclesForPlanner();
  return all.find((v) => v.variantId === variantId) ?? null;
}

function mapBodyType(body: string): VehiclePhysicsInput['bodyType'] {
  const b = body.toUpperCase();
  if (b.includes('HATCH') || b.includes('MICRO')) return 'HATCHBACK';
  if (b.includes('SEDAN') || b === 'COUPE' || b.includes('ROADSTER') || b.includes('SHOOTING'))
    return 'SEDAN';
  if (b.includes('MPV')) return 'MPV';
  return 'SUV';
}

let cached: { path: string; mtime: number; data: IndiaVehicleCatalog } | undefined;

export function loadIndiaCatalog(): IndiaVehicleCatalog {
  const here = path.dirname(fileURLToPath(import.meta.url));
  const file = [
    path.resolve(here, '../../db/data/india-ev-catalog-2026.json'),
    path.resolve('src/db/data/india-ev-catalog-2026.json'),
    path.resolve('dist/db/data/india-ev-catalog-2026.json'),
    path.resolve('apps/api/src/db/data/india-ev-catalog-2026.json'),
  ].find((p) => fs.existsSync(p));
  if (!file) throw new Error('India EV catalogue is missing');
  const mtime = fs.statSync(file).mtimeMs;
  if (!cached || cached.path !== file || cached.mtime !== mtime) {
    cached = { path: file, mtime, data: JSON.parse(fs.readFileSync(file, 'utf8')) };
  }
  return cached.data;
}

function resolveCatalogVariant(model: CatalogModel, v: CatalogVariant): ResolvedVehicleInfo | null {
  if (!v.batteryKwh || !v.connectorCodes.length) return null;
  const bodyType = mapBodyType(model.body_type);
  const manufacturer = SEED_MANUFACTURERS.find((m) =>
    m.name.toLowerCase().startsWith(model.make.toLowerCase().replace('ë', 'e')));
  // A test station may deliver much more than a car can accept. These limits
  // are planning assumptions, kept separate from published charger ratings.
  const dc = v.connectorCodes.includes('CCS2')
    ? v.maxDcKw ?? Math.min(v.dcKw ?? 50, 2 * v.batteryKwh)
    : null;
  const ac = v.connectorCodes.includes('TYPE2_AC') ? v.acKw ?? 3.3 : null;
  const mass = Number.parseFloat(v.specs['Kerb weight'] ?? '');
  const observed = v.testedRangeKm;
  const nominalWhPerKm = Math.round(v.batteryKwh * 950 / (observed ?? v.rangeKm * 0.78));
  return {
    variantId: v.variantId,
    label: model.model + ' · ' + v.name,
    manufacturer: model.make, bodyType,
    oemRsaPhone: manufacturer?.rsaPhone ?? null,
    physics: {
      variantId: v.variantId, bodyType, grossCapacityKwh: v.batteryKwh,
      usableCapacityKwh: null, curbWeightKg: Number.isFinite(mass) ? mass : null,
      dragCoefficientCd: null, frontalAreaM2: null, nominalWhPerKm,
      maxAcPowerKw: ac, maxDcPowerKw: dc,
      certifiedRangeKm: v.cycle ? v.rangeKm : null,
      independentRealWorldRangeKm: observed,
    },
    connectorCodes: v.connectorCodes, grossCapacityKwh: v.batteryKwh,
    usableCapacityKwh: null, certifiedRangeKm: v.cycle ? v.rangeKm : null,
    certifiedTestCycle: v.cycle, realWorldRangeKm: observed,
    maxDcPowerKw: v.maxDcKw ?? null, maxAcPowerKw: v.maxAcKw ?? null,
  };
}

export function getIndia2026VehicleById(variantId: string): ResolvedVehicleInfo | null {
  const id = variantId.startsWith('india-2026:') ? variantId : 'india-2026:' + variantId;
  for (const model of loadIndiaCatalog().vehicles) {
    const variant = model.variants.find((v) => v.variantId === id);
    if (variant) return resolveCatalogVariant(model, variant);
  }
  return null;
}

export function listPlannerVehicles(): PlannerVehicle[] {
  const models = loadIndiaCatalog().vehicles;
  function summary(vehicle: ResolvedVehicleInfo, model?: CatalogModel): PlannerVehicle {
    const { physics, oemRsaPhone: _phone, ...info } = vehicle;
    return { ...info, modelId: model?.id, imageUrl: model?.image_url,
      planningAcKw: physics.maxAcPowerKw, planningDcKw: physics.maxDcPowerKw };
  }
  const seed = listSeedVehiclesForPlanner().map((v) =>
    summary(v, models.find((m) => m.legacyVariantIds?.includes(v.variantId))));
  const options = models.flatMap((model) => model.variants.flatMap((variant) => {
    const vehicle = resolveCatalogVariant(model, variant);
    return vehicle ? [summary(vehicle, model)] : [];
  }));
  return [...seed, ...options];
}

export function getSeedCorridorStations(): OptimizerStationCandidate[] {
  return SEED_CORRIDOR_STATIONS.map((s) => ({
    id: s.externalId,
    name: s.name,
    operatorName: s.operatorName,
    city: s.city,
    lat: s.lat,
    lng: s.lng,
    connectorCodes: Array.from(new Set(s.connectors.map((c) => c.connectorCode))),
    maxPowerKw: Math.max(...s.connectors.map((c) => c.connectorMaxPowerKw)),
    pricePerKwhInr: s.tariff.pricePerKwhInr,
    sessionFeeInr: s.tariff.sessionFeeInr,
    currentStatus: 'UNKNOWN',
    reliabilityScore: null,
    isSimulated: true,
    tollExitRequired: s.tollExitRequired,
  }));
}
