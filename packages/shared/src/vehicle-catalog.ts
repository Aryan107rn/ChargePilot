import type { ConnectorCode } from './enums.js';

export interface CatalogVariant {
  variantId: string;
  name: string;
  batteryKwh: number | null;
  rangeKm: number;
  rangeHighKm: number | null;
  cycle: string | null;
  everydayRange?: string;
  testedRangeKm: number | null;
  connectorCodes: ConnectorCode[];
  maxAcKw?: number;
  maxDcKw?: number;
  acKw: number | null;
  dcKw: number | null;
  dcSupported: boolean | null;
  acTime: string | null;
  dcTime: string | null;
  drive: string | null;
  specs: Record<string, string>;
  sourceUrl: string;
}

export interface CatalogModel {
  id: string;
  make: string;
  model: string;
  body_type: string;
  powertrain: string;
  battery_capacity_kwh: string | null;
  claimed_range_km: string;
  image_url: string;
  image_source: string;
  manufacturer_url: string | null;
  additional_source?: string;
  connector_reference: string | null;
  variants: CatalogVariant[];
  legacyVariantIds?: string[];
}

export interface IndiaVehicleCatalog {
  dataset_version: string;
  vehicle_count: number;
  vehicles: CatalogModel[];
}

export interface PlannerVehicle {
  variantId: string;
  label: string;
  manufacturer: string;
  bodyType: string;
  grossCapacityKwh: number | null;
  usableCapacityKwh: number | null;
  certifiedRangeKm: number | null;
  certifiedTestCycle: string | null;
  realWorldRangeKm: number | null;
  maxDcPowerKw: number | null;
  maxAcPowerKw: number | null;
  connectorCodes: ConnectorCode[];
  imageUrl?: string;
  planningAcKw?: number | null;
  planningDcKw?: number | null;
  modelId?: string;
}
