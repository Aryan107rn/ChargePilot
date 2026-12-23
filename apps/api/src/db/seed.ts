import 'dotenv/config';
import { eq, sql } from 'drizzle-orm';
import { closeDb, getDb } from './client.js';
import {
  batterySpecifications,
  chargingConnectors,
  chargingNetworks,
  chargingSpecifications,
  chargingStations,
  chargingStationTariffs,
  connectorTypes,
  dataSources,
  manufacturers,
  rangeSpecifications,
  stationAmenities,
  stationReliabilitySnapshots,
  vehicleConnectors,
  vehicleModelYears,
  vehicles,
  vehicleVariants,
} from './schema.js';
import {
  SEED_CHARGING_NETWORKS,
  SEED_CONNECTOR_TYPES,
  SEED_CORRIDOR_STATIONS,
  SEED_DATA_SOURCES,
  SEED_MANUFACTURERS,
  SEED_VEHICLE_VARIANTS,
} from './seed-data.js';

async function seed(): Promise<void> {
  const db = getDb();
  console.log('Seeding ChargePilot Phase 1 data...');

  // 1. Data Sources
  const sourceIdByName = new Map<string, string>();
  for (const s of SEED_DATA_SOURCES) {
    const [row] = await db
      .insert(dataSources)
      .values(s)
      .onConflictDoUpdate({
        target: dataSources.name,
        set: { baseUrl: s.baseUrl, licenseNotes: s.licenseNotes, trustTier: s.trustTier },
      })
      .returning({ id: dataSources.id, name: dataSources.name });
    if (row) sourceIdByName.set(row.name, row.id);
  }

  // 2. Connector Types
  const connectorIdByCode = new Map<string, string>();
  for (const c of SEED_CONNECTOR_TYPES) {
    const [row] = await db
      .insert(connectorTypes)
      .values(c)
      .onConflictDoUpdate({
        target: connectorTypes.code,
        set: { displayName: c.displayName, maxStandardKw: c.maxStandardKw },
      })
      .returning({ id: connectorTypes.id, code: connectorTypes.code });
    if (row) connectorIdByCode.set(row.code, row.id);
  }

  // 3. Manufacturers
  const mfgIdByName = new Map<string, string>();
  for (const m of SEED_MANUFACTURERS) {
    const [row] = await db
      .insert(manufacturers)
      .values(m)
      .onConflictDoUpdate({
        target: manufacturers.name,
        set: { websiteUrl: m.websiteUrl, rsaPhone: m.rsaPhone },
      })
      .returning({ id: manufacturers.id, name: manufacturers.name });
    if (row) mfgIdByName.set(row.name, row.id);
  }

  // 4. Vehicle Models, Years, Variants & Normalized Specs
  for (const v of SEED_VEHICLE_VARIANTS) {
    const mfgId = mfgIdByName.get(v.manufacturer);
    const sourceId = sourceIdByName.get(v.sourceName);
    if (!mfgId || !sourceId) continue;

    let [vehicle] = await db
      .select()
      .from(vehicles)
      .where(sql`${vehicles.manufacturerId} = ${mfgId} AND ${vehicles.name} = ${v.model}`);
    if (!vehicle) {
      [vehicle] = await db
        .insert(vehicles)
        .values({ manufacturerId: mfgId, name: v.model, bodyType: v.bodyType })
        .returning();
    }
    if (!vehicle) continue;

    let [my] = await db
      .select()
      .from(vehicleModelYears)
      .where(sql`${vehicleModelYears.vehicleId} = ${vehicle.id} AND ${vehicleModelYears.modelYear} = ${v.modelYear}`);
    if (!my) {
      [my] = await db
        .insert(vehicleModelYears)
        .values({ vehicleId: vehicle.id, modelYear: v.modelYear })
        .returning();
    }
    if (!my) continue;

    let [variant] = await db
      .select()
      .from(vehicleVariants)
      .where(
        sql`${vehicleVariants.vehicleModelYearId} = ${my.id} AND ${vehicleVariants.variantName} = ${v.variantName}`,
      );
    if (!variant) {
      [variant] = await db
        .insert(vehicleVariants)
        .values({
          vehicleModelYearId: my.id,
          variantName: v.variantName,
          drivetrain: v.drivetrain,
          curbWeightKg: v.curbWeightKg,
          dragCoefficientCd: v.dragCoefficientCd,
          frontalAreaM2: v.frontalAreaM2,
          nominalWhPerKm: v.nominalWhPerKm,
          verificationStatus: 'VERIFIED',
          confidenceLevel: v.confidenceLevel,
          sourceId,
          sourceUrl: v.sourceUrl,
          verifiedAt: new Date(),
        })
        .returning();
    }
    if (!variant) continue;

    await db
      .insert(batterySpecifications)
      .values({
        variantId: variant.id,
        chemistry: v.chemistry,
        grossCapacityKwh: v.grossCapacityKwh,
        usableCapacityKwh: v.usableCapacityKwh,
        thermalManagement: v.thermalManagement,
        sourceId,
        confidenceLevel: v.confidenceLevel,
        verifiedAt: new Date(),
      })
      .onConflictDoNothing({ target: batterySpecifications.variantId });

    await db
      .insert(chargingSpecifications)
      .values({
        variantId: variant.id,
        supportsAc: v.supportsAc,
        maxAcPowerKw: v.maxAcPowerKw,
        supportsDc: v.supportsDc,
        maxDcPowerKw: v.maxDcPowerKw,
        onboardChargerKw: v.maxAcPowerKw,
        dc10To80Minutes: v.dc10To80Minutes,
        sourceId,
        confidenceLevel: v.confidenceLevel,
        verifiedAt: new Date(),
      })
      .onConflictDoNothing({ target: chargingSpecifications.variantId });

    const existingRanges = await db
      .select({ id: rangeSpecifications.id })
      .from(rangeSpecifications)
      .where(eq(rangeSpecifications.variantId, variant.id));
    if (existingRanges.length === 0) {
      for (const r of v.ranges) {
        await db.insert(rangeSpecifications).values({
          variantId: variant.id,
          rangeType: r.rangeType,
          testCycle: r.testCycle,
          rangeKm: r.rangeKm,
          conditionsNote: r.conditionsNote,
          sourceId,
          sourceUrl: r.sourceUrl,
          confidenceLevel: r.rangeType === 'CERTIFIED' ? 'HIGH' : 'MEDIUM',
        });
      }
    }

    for (const c of v.connectors) {
      const connectorTypeId = connectorIdByCode.get(c.code);
      if (!connectorTypeId) continue;
      await db
        .insert(vehicleConnectors)
        .values({
          variantId: variant.id,
          connectorTypeId,
          maxPowerKw: c.maxPowerKw,
          isPrimary: c.isPrimary,
        })
        .onConflictDoNothing();
    }
  }

  // 5. Charging Networks
  const networkIdByCode = new Map<string, string>();
  for (const n of SEED_CHARGING_NETWORKS) {
    const [row] = await db
      .insert(chargingNetworks)
      .values(n)
      .onConflictDoUpdate({
        target: chargingNetworks.code,
        set: { name: n.name, ocpiSupported: n.ocpiSupported, websiteUrl: n.websiteUrl },
      })
      .returning({ id: chargingNetworks.id, code: chargingNetworks.code });
    if (row) networkIdByCode.set(row.code, row.id);
  }

  // 6. Simulated Nagpur -> Mumbai Corridor Stations (strictly marked isSimulated=true, status=UNKNOWN)
  const simSourceId = sourceIdByName.get('ChargePilot Simulated Corridor Fixtures');
  if (simSourceId) {
    for (const st of SEED_CORRIDOR_STATIONS) {
      const networkId = networkIdByCode.get(st.networkCode) ?? null;
      const existing = await db
        .select({ id: chargingStations.id })
        .from(chargingStations)
        .where(sql`${chargingStations.sourceId} = ${simSourceId} AND ${chargingStations.externalId} = ${st.externalId}`);

      if (existing.length > 0) continue;

      const [station] = await db
        .insert(chargingStations)
        .values({
          networkId,
          operatorName: st.operatorName,
          externalId: st.externalId,
          sourceId: simSourceId,
          name: st.name,
          lat: st.lat,
          lng: st.lng,
          location: sql`ST_SetSRID(ST_MakePoint(${st.lng}, ${st.lat}), 4326)::geography`,
          address: st.address,
          city: st.city,
          state: st.state,
          highwayCode: st.highwayCode,
          carriagewayDirection: st.carriagewayDirection,
          isWaysideAmenity: st.isWaysideAmenity,
          tollExitRequired: st.tollExitRequired,
          accessType: st.accessType,
          operatingHoursText: st.operatingHoursText,
          is24x7: st.is24x7,
          currentStatus: 'UNKNOWN',
          lastStatusAt: null,
          lastVerifiedAt: null,
          isSimulated: true,
        })
        .returning({ id: chargingStations.id });

      if (!station) continue;

      for (const conn of st.connectors) {
        const connectorTypeId = connectorIdByCode.get(conn.connectorCode);
        if (!connectorTypeId) continue;
        await db.insert(chargingConnectors).values({
          stationId: station.id,
          connectorTypeId,
          unitMaxPowerKw: conn.unitMaxPowerKw,
          connectorMaxPowerKw: conn.connectorMaxPowerKw,
          connectorCount: conn.connectorCount,
          currentStatus: 'UNKNOWN',
        });
      }

      await db.insert(chargingStationTariffs).values({
        stationId: station.id,
        currentType: st.tariff.currentType,
        pricingModel: st.tariff.pricingModel,
        pricePerKwhInr: st.tariff.pricePerKwhInr !== null ? st.tariff.pricePerKwhInr.toFixed(2) : null,
        sessionFeeInr: st.tariff.sessionFeeInr.toFixed(2),
        gstIncluded: st.tariff.gstIncluded,
        sourceId: simSourceId,
      });

      for (const amenity of st.amenities) {
        await db
          .insert(stationAmenities)
          .values({ stationId: station.id, amenityCode: amenity })
          .onConflictDoNothing();
      }

      await db.insert(stationReliabilitySnapshots).values({
        stationId: station.id,
        score: null,
        confidenceLevel: 'INSUFFICIENT_DATA',
        observationCount: 0,
        successfulSessionCount: 0,
        outageReportCount: 0,
      });
    }
  }

  console.log(
    `Seed complete: ${SEED_VEHICLE_VARIANTS.length} EV variants, ${SEED_CORRIDOR_STATIONS.length} simulated corridor stations (status=UNKNOWN).`,
  );
  await closeDb();
}

seed().catch((err) => {
  console.error('Seed failed:', err);
  process.exit(1);
});
