import { desc, eq, inArray, sql } from 'drizzle-orm';
import type {
  AmenityCode,
  ChargingStationDetailDTO,
  ChargingStationSummaryDTO,
  ConnectorCode,
  CurrentType,
  NearbyStationsQuery,
  StationConnectorDTO,
  StationReportDTO,
  StationTariffDTO,
} from '@chargepilot/shared';
import { getDb } from '../../db/client.js';
import {
  chargingConnectors,
  chargingNetworks,
  chargingStations,
  chargingStationTariffs,
  connectorTypes,
  dataSources,
  stationAmenities,
  stationReliabilitySnapshots,
  stationReports,
  users,
  vehicleConnectors,
} from '../../db/schema.js';
import { evaluateConnectorCompatibility } from './compatibility.js';

export async function listChargingNetworks() {
  const db = getDb();
  return db
    .select({
      id: chargingNetworks.id,
      name: chargingNetworks.name,
      code: chargingNetworks.code,
      ocpiSupported: chargingNetworks.ocpiSupported,
      websiteUrl: chargingNetworks.websiteUrl,
      supportPhone: chargingNetworks.supportPhone,
    })
    .from(chargingNetworks)
    .orderBy(chargingNetworks.name);
}

export async function findNearbyStations(
  query: NearbyStationsQuery,
): Promise<ChargingStationSummaryDTO[]> {
  const db = getDb();
  const radiusMeters = query.radiusKm * 1000;

  let vehicleAllowedConnectors: ConnectorCode[] | null = null;
  if (query.variantId) {
    const vcRows = await db
      .select({ code: connectorTypes.code })
      .from(vehicleConnectors)
      .innerJoin(connectorTypes, eq(vehicleConnectors.connectorTypeId, connectorTypes.id))
      .where(eq(vehicleConnectors.variantId, query.variantId));
    vehicleAllowedConnectors = vcRows.map((r) => r.code as ConnectorCode);
  }

  const distExpr = sql<number>`ST_Distance(${chargingStations.location}, ST_SetSRID(ST_MakePoint(${query.lng}, ${query.lat}), 4326)::geography) / 1000.0`;

  const stationRows = await db
    .select({
      id: chargingStations.id,
      name: chargingStations.name,
      operatorName: chargingStations.operatorName,
      networkId: chargingStations.networkId,
      networkName: chargingNetworks.name,
      networkCode: chargingNetworks.code,
      lat: chargingStations.lat,
      lng: chargingStations.lng,
      address: chargingStations.address,
      city: chargingStations.city,
      state: chargingStations.state,
      highwayCode: chargingStations.highwayCode,
      carriagewayDirection: chargingStations.carriagewayDirection,
      isWaysideAmenity: chargingStations.isWaysideAmenity,
      tollExitRequired: chargingStations.tollExitRequired,
      accessType: chargingStations.accessType,
      is24x7: chargingStations.is24x7,
      operatingHoursText: chargingStations.operatingHoursText,
      currentStatus: chargingStations.currentStatus,
      lastStatusAt: chargingStations.lastStatusAt,
      lastVerifiedAt: chargingStations.lastVerifiedAt,
      isSimulated: chargingStations.isSimulated,
      distanceKm: distExpr,
      sourceName: dataSources.name,
      sourceType: dataSources.sourceType,
      relScore: stationReliabilitySnapshots.score,
      relConfidence: stationReliabilitySnapshots.confidenceLevel,
      relObsCount: stationReliabilitySnapshots.observationCount,
      relOutageCount: stationReliabilitySnapshots.outageReportCount,
      relUptime: stationReliabilitySnapshots.avgUptime30dPct,
      relFreshness: stationReliabilitySnapshots.dataFreshnessHours,
      relComputedAt: stationReliabilitySnapshots.computedAt,
    })
    .from(chargingStations)
    .leftJoin(chargingNetworks, eq(chargingStations.networkId, chargingNetworks.id))
    .leftJoin(dataSources, eq(chargingStations.sourceId, dataSources.id))
    .leftJoin(
      stationReliabilitySnapshots,
      eq(stationReliabilitySnapshots.stationId, chargingStations.id),
    )
    .where(
      sql`ST_DWithin(${chargingStations.location}, ST_SetSRID(ST_MakePoint(${query.lng}, ${query.lat}), 4326)::geography, ${radiusMeters})`,
    )
    .orderBy(distExpr)
    .limit(query.limit);

  if (stationRows.length === 0) return [];
  const stationIds = stationRows.map((s) => s.id);

  const [connRows, tariffRows, amenityRows] = await Promise.all([
    db
      .select({
        stationId: chargingConnectors.stationId,
        connectorCode: connectorTypes.code,
        currentType: connectorTypes.currentType,
        connectorMaxPowerKw: chargingConnectors.connectorMaxPowerKw,
        unitMaxPowerKw: chargingConnectors.unitMaxPowerKw,
      })
      .from(chargingConnectors)
      .innerJoin(connectorTypes, eq(chargingConnectors.connectorTypeId, connectorTypes.id))
      .where(inArray(chargingConnectors.stationId, stationIds)),
    db
      .select({
        stationId: chargingStationTariffs.stationId,
        pricePerKwhInr: chargingStationTariffs.pricePerKwhInr,
      })
      .from(chargingStationTariffs)
      .where(inArray(chargingStationTariffs.stationId, stationIds)),
    db
      .select({
        stationId: stationAmenities.stationId,
        amenityCode: stationAmenities.amenityCode,
      })
      .from(stationAmenities)
      .where(inArray(stationAmenities.stationId, stationIds)),
  ]);

  const connMap = new Map<string, typeof connRows>();
  for (const c of connRows) {
    const arr = connMap.get(c.stationId) ?? [];
    arr.push(c);
    connMap.set(c.stationId, arr);
  }

  const priceMap = new Map<string, number>();
  for (const t of tariffRows) {
    if (t.pricePerKwhInr === null) continue;
    const p = Number(t.pricePerKwhInr);
    const prev = priceMap.get(t.stationId);
    if (prev === undefined || p < prev) priceMap.set(t.stationId, p);
  }

  const amenityMap = new Map<string, AmenityCode[]>();
  for (const a of amenityRows) {
    const arr = amenityMap.get(a.stationId) ?? [];
    arr.push(a.amenityCode as AmenityCode);
    amenityMap.set(a.stationId, arr);
  }

  const results: ChargingStationSummaryDTO[] = [];
  for (const s of stationRows) {
    if (!query.includeSimulated && s.isSimulated) continue;
    if (!query.includeUnknown && s.currentStatus === 'UNKNOWN') continue;
    if (query.status && s.currentStatus !== query.status) continue;
    if (query.networkId && s.networkId !== query.networkId) continue;

    const conns = connMap.get(s.id) ?? [];
    const connectorCodes = Array.from(new Set(conns.map((c) => c.connectorCode as ConnectorCode)));
    const primaryCurrentTypes = Array.from(new Set(conns.map((c) => c.currentType as CurrentType)));
    const maxPowerKw = conns.reduce<number | null>((acc, c) => {
      const p = c.connectorMaxPowerKw ?? c.unitMaxPowerKw;
      if (p === null) return acc;
      return acc === null ? p : Math.max(acc, p);
    }, null);

    if (query.connector && !connectorCodes.includes(query.connector)) continue;
    if (query.currentType && !primaryCurrentTypes.includes(query.currentType)) continue;
    if (query.minKw !== undefined && (maxPowerKw === null || maxPowerKw < query.minKw)) continue;

    const lowestPricePerKwhInr = priceMap.get(s.id) ?? null;
    if (
      query.maxPriceInr !== undefined &&
      (lowestPricePerKwhInr === null || lowestPricePerKwhInr > query.maxPriceInr)
    ) {
      continue;
    }

    if (vehicleAllowedConnectors) {
      const compat = evaluateConnectorCompatibility(
        vehicleAllowedConnectors,
        conns.map((c) => ({
          connectorCode: c.connectorCode as ConnectorCode,
          connectorMaxPowerKw: c.connectorMaxPowerKw ?? c.unitMaxPowerKw,
        })),
      );
      if (!compat.compatible) continue;
    }

    results.push({
      id: s.id,
      name: s.name,
      operatorName: s.operatorName,
      networkId: s.networkId ?? null,
      networkName: s.networkName ?? null,
      networkCode: s.networkCode ?? null,
      lat: s.lat,
      lng: s.lng,
      address: s.address,
      city: s.city,
      state: s.state,
      highwayCode: s.highwayCode ?? null,
      carriagewayDirection: s.carriagewayDirection,
      isWaysideAmenity: s.isWaysideAmenity,
      tollExitRequired: s.tollExitRequired,
      accessType: s.accessType,
      is24x7: s.is24x7,
      operatingHoursText: s.operatingHoursText ?? null,
      currentStatus: s.currentStatus,
      lastStatusAt: s.lastStatusAt ? s.lastStatusAt.toISOString() : null,
      lastVerifiedAt: s.lastVerifiedAt ? s.lastVerifiedAt.toISOString() : null,
      isSimulated: s.isSimulated,
      distanceKm: Math.round(Number(s.distanceKm) * 10) / 10,
      maxPowerKw,
      primaryCurrentTypes,
      connectorCodes,
      lowestPricePerKwhInr,
      reliability: {
        score: s.relScore ?? null,
        confidenceLevel: s.relConfidence ?? 'INSUFFICIENT_DATA',
        observationCount: s.relObsCount ?? 0,
        outageReportCount: s.relOutageCount ?? 0,
        avgUptime30dPct: s.relUptime ?? null,
        dataFreshnessHours: s.relFreshness ?? null,
        computedAt: s.relComputedAt ? s.relComputedAt.toISOString() : null,
      },
      amenities: amenityMap.get(s.id) ?? [],
      sourceName: s.sourceName ?? null,
      sourceType: s.sourceType ?? null,
    });
  }

  return results;
}

export async function getStationDetail(stationId: string): Promise<ChargingStationDetailDTO | null> {
  const db = getDb();
  const [s] = await db
    .select({
      id: chargingStations.id,
      name: chargingStations.name,
      operatorName: chargingStations.operatorName,
      networkId: chargingStations.networkId,
      networkName: chargingNetworks.name,
      networkCode: chargingNetworks.code,
      lat: chargingStations.lat,
      lng: chargingStations.lng,
      address: chargingStations.address,
      city: chargingStations.city,
      state: chargingStations.state,
      highwayCode: chargingStations.highwayCode,
      carriagewayDirection: chargingStations.carriagewayDirection,
      isWaysideAmenity: chargingStations.isWaysideAmenity,
      tollExitRequired: chargingStations.tollExitRequired,
      accessType: chargingStations.accessType,
      is24x7: chargingStations.is24x7,
      operatingHoursText: chargingStations.operatingHoursText,
      currentStatus: chargingStations.currentStatus,
      lastStatusAt: chargingStations.lastStatusAt,
      lastVerifiedAt: chargingStations.lastVerifiedAt,
      isSimulated: chargingStations.isSimulated,
      sourceName: dataSources.name,
      sourceType: dataSources.sourceType,
      relScore: stationReliabilitySnapshots.score,
      relConfidence: stationReliabilitySnapshots.confidenceLevel,
      relObsCount: stationReliabilitySnapshots.observationCount,
      relOutageCount: stationReliabilitySnapshots.outageReportCount,
      relUptime: stationReliabilitySnapshots.avgUptime30dPct,
      relFreshness: stationReliabilitySnapshots.dataFreshnessHours,
      relComputedAt: stationReliabilitySnapshots.computedAt,
    })
    .from(chargingStations)
    .leftJoin(chargingNetworks, eq(chargingStations.networkId, chargingNetworks.id))
    .leftJoin(dataSources, eq(chargingStations.sourceId, dataSources.id))
    .leftJoin(
      stationReliabilitySnapshots,
      eq(stationReliabilitySnapshots.stationId, chargingStations.id),
    )
    .where(eq(chargingStations.id, stationId));

  if (!s) return null;

  const [connRows, tariffRows, amenityRows, reportRows] = await Promise.all([
    db
      .select({
        id: chargingConnectors.id,
        connectorCode: connectorTypes.code,
        displayName: connectorTypes.displayName,
        currentType: connectorTypes.currentType,
        unitCode: chargingConnectors.unitCode,
        unitMaxPowerKw: chargingConnectors.unitMaxPowerKw,
        connectorMaxPowerKw: chargingConnectors.connectorMaxPowerKw,
        connectorCount: chargingConnectors.connectorCount,
        currentStatus: chargingConnectors.currentStatus,
        lastStatusAt: chargingConnectors.lastStatusAt,
      })
      .from(chargingConnectors)
      .innerJoin(connectorTypes, eq(chargingConnectors.connectorTypeId, connectorTypes.id))
      .where(eq(chargingConnectors.stationId, stationId)),
    db
      .select()
      .from(chargingStationTariffs)
      .where(eq(chargingStationTariffs.stationId, stationId)),
    db
      .select({ amenityCode: stationAmenities.amenityCode })
      .from(stationAmenities)
      .where(eq(stationAmenities.stationId, stationId)),
    db
      .select({
        id: stationReports.id,
        stationId: stationReports.stationId,
        reportType: stationReports.reportType,
        severity: stationReports.severity,
        comment: stationReports.comment,
        moderationStatus: stationReports.moderationStatus,
        createdAt: stationReports.createdAt,
        reporterName: users.fullName,
      })
      .from(stationReports)
      .innerJoin(users, eq(stationReports.userId, users.id))
      .where(eq(stationReports.stationId, stationId))
      .orderBy(desc(stationReports.createdAt))
      .limit(20),
  ]);

  const connectorCodes = Array.from(new Set(connRows.map((c) => c.connectorCode as ConnectorCode)));
  const primaryCurrentTypes = Array.from(new Set(connRows.map((c) => c.currentType as CurrentType)));
  const maxPowerKw = connRows.reduce<number | null>((acc, c) => {
    const p = c.connectorMaxPowerKw ?? c.unitMaxPowerKw;
    if (p === null) return acc;
    return acc === null ? p : Math.max(acc, p);
  }, null);
  const lowestPricePerKwhInr = tariffRows.reduce<number | null>((acc, t) => {
    if (t.pricePerKwhInr === null) return acc;
    const p = Number(t.pricePerKwhInr);
    return acc === null ? p : Math.min(acc, p);
  }, null);

  return {
    id: s.id,
    name: s.name,
    operatorName: s.operatorName,
    networkId: s.networkId ?? null,
    networkName: s.networkName ?? null,
    networkCode: s.networkCode ?? null,
    lat: s.lat,
    lng: s.lng,
    address: s.address,
    city: s.city,
    state: s.state,
    highwayCode: s.highwayCode ?? null,
    carriagewayDirection: s.carriagewayDirection,
    isWaysideAmenity: s.isWaysideAmenity,
    tollExitRequired: s.tollExitRequired,
    accessType: s.accessType,
    is24x7: s.is24x7,
    operatingHoursText: s.operatingHoursText ?? null,
    currentStatus: s.currentStatus,
    lastStatusAt: s.lastStatusAt ? s.lastStatusAt.toISOString() : null,
    lastVerifiedAt: s.lastVerifiedAt ? s.lastVerifiedAt.toISOString() : null,
    isSimulated: s.isSimulated,
    distanceKm: null,
    maxPowerKw,
    primaryCurrentTypes,
    connectorCodes,
    lowestPricePerKwhInr,
    reliability: {
      score: s.relScore ?? null,
      confidenceLevel: s.relConfidence ?? 'INSUFFICIENT_DATA',
      observationCount: s.relObsCount ?? 0,
      outageReportCount: s.relOutageCount ?? 0,
      avgUptime30dPct: s.relUptime ?? null,
      dataFreshnessHours: s.relFreshness ?? null,
      computedAt: s.relComputedAt ? s.relComputedAt.toISOString() : null,
    },
    amenities: amenityRows.map((a) => a.amenityCode as AmenityCode),
    sourceName: s.sourceName ?? null,
    sourceType: s.sourceType ?? null,
    connectors: connRows.map(
      (c): StationConnectorDTO => ({
        id: c.id,
        connectorCode: c.connectorCode as ConnectorCode,
        displayName: c.displayName,
        currentType: c.currentType,
        unitCode: c.unitCode ?? null,
        unitMaxPowerKw: c.unitMaxPowerKw ?? null,
        connectorMaxPowerKw: c.connectorMaxPowerKw ?? null,
        connectorCount: c.connectorCount,
        currentStatus: c.currentStatus,
        lastStatusAt: c.lastStatusAt ? c.lastStatusAt.toISOString() : null,
      }),
    ),
    tariffs: tariffRows.map(
      (t): StationTariffDTO => ({
        id: t.id,
        currentType: t.currentType,
        pricingModel: t.pricingModel,
        pricePerKwhInr: t.pricePerKwhInr !== null ? Number(t.pricePerKwhInr) : null,
        pricePerMinInr: t.pricePerMinInr !== null ? Number(t.pricePerMinInr) : null,
        sessionFeeInr: Number(t.sessionFeeInr),
        gstIncluded: t.gstIncluded,
      }),
    ),
    recentReports: reportRows.map(
      (r): StationReportDTO => ({
        id: r.id,
        stationId: r.stationId,
        reportType: r.reportType,
        severity: r.severity,
        comment: r.comment ?? null,
        moderationStatus: r.moderationStatus,
        createdAt: r.createdAt.toISOString(),
        reporterName: r.reporterName,
      }),
    ),
  };
}
