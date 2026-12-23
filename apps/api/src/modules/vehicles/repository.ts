import { and, desc, eq, ilike, inArray, or, sql } from 'drizzle-orm';
import type {
  ChargingCurvePointDTO,
  ConnectorCode,
  RangeSpecDTO,
  UserVehicleDTO,
  VehicleConnectorDTO,
  VehicleQueryInput,
  VehicleVariantDetailDTO,
  VehicleVariantSummaryDTO,
} from '@chargepilot/shared';
import { getDb } from '../../db/client.js';
import {
  batteryReadings,
  batterySpecifications,
  chargingSpecifications,
  connectorTypes,
  dataSources,
  manufacturers,
  rangeSpecifications,
  userVehicles,
  vehicleChargingCurvePoints,
  vehicleConnectors,
  vehicleModelYears,
  vehicles,
  vehicleVariants,
} from '../../db/schema.js';
import type { VehiclePhysicsInput } from '../range-prediction/calculator.js';

export async function listManufacturers() {
  const db = getDb();
  return db
    .select({
      id: manufacturers.id,
      name: manufacturers.name,
      country: manufacturers.country,
      websiteUrl: manufacturers.websiteUrl,
      rsaPhone: manufacturers.rsaPhone,
    })
    .from(manufacturers)
    .orderBy(manufacturers.name);
}

export async function listVehicleVariants(
  filters: VehicleQueryInput,
): Promise<VehicleVariantSummaryDTO[]> {
  const db = getDb();
  const conditions = [eq(vehicleVariants.isActive, true)];
  if (filters.manufacturerId) {
    conditions.push(eq(vehicles.manufacturerId, filters.manufacturerId));
  }
  if (filters.bodyType) {
    conditions.push(eq(vehicles.bodyType, filters.bodyType));
  }
  if (filters.dcOnly) {
    conditions.push(eq(chargingSpecifications.supportsDc, true));
  }
  if (filters.q) {
    const pattern = `%${filters.q}%`;
    const searchCond = or(
      ilike(manufacturers.name, pattern),
      ilike(vehicles.name, pattern),
      ilike(vehicleVariants.variantName, pattern),
    );
    if (searchCond) conditions.push(searchCond);
  }

  const rows = await db
    .select({
      variantId: vehicleVariants.id,
      vehicleId: vehicles.id,
      manufacturerId: manufacturers.id,
      manufacturerName: manufacturers.name,
      modelName: vehicles.name,
      modelYear: vehicleModelYears.modelYear,
      variantName: vehicleVariants.variantName,
      bodyType: vehicles.bodyType,
      grossCapacityKwh: batterySpecifications.grossCapacityKwh,
      usableCapacityKwh: batterySpecifications.usableCapacityKwh,
      chemistry: batterySpecifications.chemistry,
      supportsDc: chargingSpecifications.supportsDc,
      maxDcPowerKw: chargingSpecifications.maxDcPowerKw,
      maxAcPowerKw: chargingSpecifications.maxAcPowerKw,
      verificationStatus: vehicleVariants.verificationStatus,
      confidenceLevel: vehicleVariants.confidenceLevel,
    })
    .from(vehicleVariants)
    .innerJoin(vehicleModelYears, eq(vehicleVariants.vehicleModelYearId, vehicleModelYears.id))
    .innerJoin(vehicles, eq(vehicleModelYears.vehicleId, vehicles.id))
    .innerJoin(manufacturers, eq(vehicles.manufacturerId, manufacturers.id))
    .leftJoin(batterySpecifications, eq(batterySpecifications.variantId, vehicleVariants.id))
    .leftJoin(chargingSpecifications, eq(chargingSpecifications.variantId, vehicleVariants.id))
    .where(and(...conditions))
    .orderBy(manufacturers.name, vehicles.name, desc(vehicleModelYears.modelYear));

  if (rows.length === 0) return [];
  const variantIds = rows.map((r) => r.variantId);

  const [connRows, rangeRows] = await Promise.all([
    db
      .select({
        variantId: vehicleConnectors.variantId,
        code: connectorTypes.code,
      })
      .from(vehicleConnectors)
      .innerJoin(connectorTypes, eq(vehicleConnectors.connectorTypeId, connectorTypes.id))
      .where(inArray(vehicleConnectors.variantId, variantIds)),
    db
      .select({
        variantId: rangeSpecifications.variantId,
        rangeType: rangeSpecifications.rangeType,
        testCycle: rangeSpecifications.testCycle,
        rangeKm: rangeSpecifications.rangeKm,
      })
      .from(rangeSpecifications)
      .where(inArray(rangeSpecifications.variantId, variantIds)),
  ]);

  const connMap = new Map<string, ConnectorCode[]>();
  for (const c of connRows) {
    const list = connMap.get(c.variantId) ?? [];
    list.push(c.code as ConnectorCode);
    connMap.set(c.variantId, list);
  }

  const certMap = new Map<string, { rangeKm: number; testCycle: (typeof rangeRows)[number]['testCycle'] }>();
  const realMap = new Map<string, number>();
  for (const r of rangeRows) {
    if (r.rangeType === 'CERTIFIED' && !certMap.has(r.variantId)) {
      certMap.set(r.variantId, { rangeKm: r.rangeKm, testCycle: r.testCycle });
    }
    if (r.rangeType === 'INDEPENDENT_REAL_WORLD' && !realMap.has(r.variantId)) {
      realMap.set(r.variantId, r.rangeKm);
    }
  }

  return rows.map((r) => {
    const cert = certMap.get(r.variantId);
    return {
      variantId: r.variantId,
      vehicleId: r.vehicleId,
      manufacturerId: r.manufacturerId,
      manufacturerName: r.manufacturerName,
      modelName: r.modelName,
      modelYear: r.modelYear,
      variantName: r.variantName,
      bodyType: r.bodyType,
      grossCapacityKwh: r.grossCapacityKwh ?? null,
      usableCapacityKwh: r.usableCapacityKwh ?? null,
      chemistry: r.chemistry ?? 'UNKNOWN',
      certifiedRangeKm: cert?.rangeKm ?? null,
      certifiedTestCycle: cert?.testCycle ?? null,
      independentRealWorldRangeKm: realMap.get(r.variantId) ?? null,
      supportsDc: r.supportsDc ?? false,
      maxDcPowerKw: r.maxDcPowerKw ?? null,
      maxAcPowerKw: r.maxAcPowerKw ?? null,
      connectorCodes: connMap.get(r.variantId) ?? [],
      verificationStatus: r.verificationStatus,
      confidenceLevel: r.confidenceLevel,
    };
  });
}

export async function getVehicleVariantDetail(
  variantId: string,
): Promise<VehicleVariantDetailDTO | null> {
  const db = getDb();
  const [row] = await db
    .select({
      variantId: vehicleVariants.id,
      vehicleId: vehicles.id,
      manufacturerId: manufacturers.id,
      manufacturerName: manufacturers.name,
      modelName: vehicles.name,
      modelYear: vehicleModelYears.modelYear,
      variantName: vehicleVariants.variantName,
      bodyType: vehicles.bodyType,
      drivetrain: vehicleVariants.drivetrain,
      curbWeightKg: vehicleVariants.curbWeightKg,
      dragCoefficientCd: vehicleVariants.dragCoefficientCd,
      frontalAreaM2: vehicleVariants.frontalAreaM2,
      nominalWhPerKm: vehicleVariants.nominalWhPerKm,
      verificationStatus: vehicleVariants.verificationStatus,
      confidenceLevel: vehicleVariants.confidenceLevel,
      sourceUrl: vehicleVariants.sourceUrl,
      verifiedAt: vehicleVariants.verifiedAt,
      sourceName: dataSources.name,
      sourceType: dataSources.sourceType,
      grossCapacityKwh: batterySpecifications.grossCapacityKwh,
      usableCapacityKwh: batterySpecifications.usableCapacityKwh,
      chemistry: batterySpecifications.chemistry,
      thermalManagement: batterySpecifications.thermalManagement,
      supportsAc: chargingSpecifications.supportsAc,
      maxAcPowerKw: chargingSpecifications.maxAcPowerKw,
      supportsDc: chargingSpecifications.supportsDc,
      maxDcPowerKw: chargingSpecifications.maxDcPowerKw,
      onboardChargerKw: chargingSpecifications.onboardChargerKw,
      dc10To80Minutes: chargingSpecifications.dc10To80Minutes,
    })
    .from(vehicleVariants)
    .innerJoin(vehicleModelYears, eq(vehicleVariants.vehicleModelYearId, vehicleModelYears.id))
    .innerJoin(vehicles, eq(vehicleModelYears.vehicleId, vehicles.id))
    .innerJoin(manufacturers, eq(vehicles.manufacturerId, manufacturers.id))
    .leftJoin(dataSources, eq(vehicleVariants.sourceId, dataSources.id))
    .leftJoin(batterySpecifications, eq(batterySpecifications.variantId, vehicleVariants.id))
    .leftJoin(chargingSpecifications, eq(chargingSpecifications.variantId, vehicleVariants.id))
    .where(eq(vehicleVariants.id, variantId));

  if (!row) return null;

  const [rangeRows, connRows, curveRows] = await Promise.all([
    db
      .select({
        id: rangeSpecifications.id,
        rangeType: rangeSpecifications.rangeType,
        testCycle: rangeSpecifications.testCycle,
        rangeKm: rangeSpecifications.rangeKm,
        conditionsNote: rangeSpecifications.conditionsNote,
        sourceUrl: rangeSpecifications.sourceUrl,
        sourceName: dataSources.name,
        confidenceLevel: rangeSpecifications.confidenceLevel,
        testedAt: rangeSpecifications.testedAt,
      })
      .from(rangeSpecifications)
      .leftJoin(dataSources, eq(rangeSpecifications.sourceId, dataSources.id))
      .where(eq(rangeSpecifications.variantId, variantId)),
    db
      .select({
        connectorCode: connectorTypes.code,
        displayName: connectorTypes.displayName,
        currentType: connectorTypes.currentType,
        maxPowerKw: vehicleConnectors.maxPowerKw,
        isPrimary: vehicleConnectors.isPrimary,
      })
      .from(vehicleConnectors)
      .innerJoin(connectorTypes, eq(vehicleConnectors.connectorTypeId, connectorTypes.id))
      .where(eq(vehicleConnectors.variantId, variantId)),
    db
      .select({
        chargeType: vehicleChargingCurvePoints.chargeType,
        socPct: vehicleChargingCurvePoints.socPct,
        maxPowerKw: vehicleChargingCurvePoints.maxPowerKw,
        isMeasured: vehicleChargingCurvePoints.isMeasured,
      })
      .from(vehicleChargingCurvePoints)
      .where(eq(vehicleChargingCurvePoints.variantId, variantId))
      .orderBy(vehicleChargingCurvePoints.chargeType, vehicleChargingCurvePoints.socPct),
  ]);

  const cert = rangeRows.find((r) => r.rangeType === 'CERTIFIED');
  const real = rangeRows.find((r) => r.rangeType === 'INDEPENDENT_REAL_WORLD');

  return {
    variantId: row.variantId,
    vehicleId: row.vehicleId,
    manufacturerId: row.manufacturerId,
    manufacturerName: row.manufacturerName,
    modelName: row.modelName,
    modelYear: row.modelYear,
    variantName: row.variantName,
    bodyType: row.bodyType,
    drivetrain: row.drivetrain,
    curbWeightKg: row.curbWeightKg ?? null,
    dragCoefficientCd: row.dragCoefficientCd ?? null,
    frontalAreaM2: row.frontalAreaM2 ?? null,
    nominalWhPerKm: row.nominalWhPerKm ?? null,
    grossCapacityKwh: row.grossCapacityKwh ?? null,
    usableCapacityKwh: row.usableCapacityKwh ?? null,
    chemistry: row.chemistry ?? 'UNKNOWN',
    thermalManagement: row.thermalManagement ?? 'UNKNOWN',
    certifiedRangeKm: cert?.rangeKm ?? null,
    certifiedTestCycle: cert?.testCycle ?? null,
    independentRealWorldRangeKm: real?.rangeKm ?? null,
    supportsAc: row.supportsAc ?? true,
    maxAcPowerKw: row.maxAcPowerKw ?? null,
    supportsDc: row.supportsDc ?? false,
    maxDcPowerKw: row.maxDcPowerKw ?? null,
    onboardChargerKw: row.onboardChargerKw ?? null,
    dc10To80Minutes: row.dc10To80Minutes ?? null,
    connectorCodes: connRows.map((c) => c.connectorCode as ConnectorCode),
    verificationStatus: row.verificationStatus,
    confidenceLevel: row.confidenceLevel,
    sourceName: row.sourceName ?? null,
    sourceType: row.sourceType ?? null,
    sourceUrl: row.sourceUrl ?? null,
    verifiedAt: row.verifiedAt ? row.verifiedAt.toISOString() : null,
    ranges: rangeRows.map(
      (r): RangeSpecDTO => ({
        id: r.id,
        rangeType: r.rangeType,
        testCycle: r.testCycle,
        rangeKm: r.rangeKm,
        conditionsNote: r.conditionsNote ?? null,
        sourceName: r.sourceName ?? null,
        sourceUrl: r.sourceUrl ?? null,
        confidenceLevel: r.confidenceLevel,
        testedAt: r.testedAt ?? null,
      }),
    ),
    connectors: connRows.map(
      (c): VehicleConnectorDTO => ({
        connectorCode: c.connectorCode as ConnectorCode,
        displayName: c.displayName,
        currentType: c.currentType,
        maxPowerKw: c.maxPowerKw ?? null,
        isPrimary: c.isPrimary,
      }),
    ),
    chargingCurve: curveRows as ChargingCurvePointDTO[],
  };
}

export async function getVariantPhysicsInput(
  variantId: string,
): Promise<VehiclePhysicsInput | null> {
  const detail = await getVehicleVariantDetail(variantId);
  if (!detail) return null;
  return {
    variantId: detail.variantId,
    bodyType: detail.bodyType,
    grossCapacityKwh: detail.grossCapacityKwh,
    usableCapacityKwh: detail.usableCapacityKwh,
    curbWeightKg: detail.curbWeightKg,
    dragCoefficientCd: detail.dragCoefficientCd,
    frontalAreaM2: detail.frontalAreaM2,
    nominalWhPerKm: detail.nominalWhPerKm,
    maxDcPowerKw: detail.maxDcPowerKw,
    certifiedRangeKm: detail.certifiedRangeKm,
    independentRealWorldRangeKm: detail.independentRealWorldRangeKm,
  };
}

export async function listUserVehicles(userId: string): Promise<UserVehicleDTO[]> {
  const db = getDb();
  const rows = await db
    .select()
    .from(userVehicles)
    .where(eq(userVehicles.userId, userId))
    .orderBy(desc(userVehicles.isDefault), desc(userVehicles.createdAt));

  if (rows.length === 0) return [];
  const allVariants = await listVehicleVariants({});
  const variantMap = new Map(allVariants.map((v) => [v.variantId, v]));

  const results: UserVehicleDTO[] = [];
  for (const r of rows) {
    const variant = variantMap.get(r.variantId);
    if (!variant) continue;
    results.push({
      id: r.id,
      variantId: r.variantId,
      nickname: r.nickname ?? null,
      registrationLast4: r.registrationLast4 ?? null,
      currentSocPct: r.currentSocPct ?? null,
      lastSocUpdatedAt: r.lastSocUpdatedAt ? r.lastSocUpdatedAt.toISOString() : null,
      batteryHealthSohPct: r.batteryHealthSohPct ?? null,
      calibratedWhPerKmFactor: r.calibratedWhPerKmFactor,
      calibrationSampleCount: r.calibrationSampleCount,
      isDefault: r.isDefault,
      variant,
    });
  }
  return results;
}

export async function addUserVehicle(
  userId: string,
  input: {
    variantId: string;
    nickname?: string;
    registrationLast4?: string;
    currentSocPct?: number;
    batteryHealthSohPct?: number;
    isDefault?: boolean;
  },
) {
  const db = getDb();
  return db.transaction(async (tx) => {
    if (input.isDefault) {
      await tx
        .update(userVehicles)
        .set({ isDefault: false })
        .where(eq(userVehicles.userId, userId));
    }
    const [created] = await tx
      .insert(userVehicles)
      .values({
        userId,
        variantId: input.variantId,
        nickname: input.nickname ?? null,
        registrationLast4: input.registrationLast4 ?? null,
        currentSocPct: input.currentSocPct ?? null,
        lastSocUpdatedAt: input.currentSocPct !== undefined ? new Date() : null,
        batteryHealthSohPct: input.batteryHealthSohPct ?? null,
        isDefault: input.isDefault ?? false,
      })
      .returning();
    return created;
  });
}

export async function recordBatteryReading(
  userId: string,
  userVehicleId: string,
  input: { socPct: number; odometerKm?: number; lat?: number; lng?: number; recordedAt?: string },
) {
  const db = getDb();
  return db.transaction(async (tx) => {
    const [uv] = await tx
      .select({ id: userVehicles.id })
      .from(userVehicles)
      .where(and(eq(userVehicles.id, userVehicleId), eq(userVehicles.userId, userId)));
    if (!uv) return null;

    const recordedAt = input.recordedAt ? new Date(input.recordedAt) : new Date();
    const locationExpr =
      input.lat !== undefined && input.lng !== undefined
        ? sql`ST_SetSRID(ST_MakePoint(${input.lng}, ${input.lat}), 4326)::geography`
        : null;

    const [reading] = await tx
      .insert(batteryReadings)
      .values({
        userVehicleId,
        socPct: input.socPct,
        source: 'MANUAL',
        odometerKm: input.odometerKm ?? null,
        location: locationExpr,
        confidenceLevel: 'MEDIUM',
        recordedAt,
      })
      .returning();

    await tx
      .update(userVehicles)
      .set({ currentSocPct: input.socPct, lastSocUpdatedAt: recordedAt })
      .where(eq(userVehicles.id, userVehicleId));

    return reading;
  });
}
