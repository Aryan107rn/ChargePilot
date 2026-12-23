import { Router } from 'express';
import { desc, eq, sql } from 'drizzle-orm';
import {
  adminCreateStationSchema,
  adminCreateVariantSchema,
  adminModerateReportSchema,
  adminVerifyVariantSchema,
  bulkImportStationsSchema,
  uuidSchema,
} from '@chargepilot/shared';
import { checkDbHealth, getDb } from '../../db/client.js';
import {
  auditLogs,
  batterySpecifications,
  chargingConnectors,
  chargingSpecifications,
  chargingStations,
  chargingStationTariffs,
  connectorTypes,
  dataSources,
  rangeSpecifications,
  specificationVerifications,
  stationAmenities,
  stationReliabilitySnapshots,
  stationReports,
  users,
  vehicleConnectors,
  vehicleModelYears,
  vehicleVariants,
} from '../../db/schema.js';
import { Errors } from '../../shared/errors.js';
import { requireAuth, requireRole } from '../../shared/middleware/auth.js';
import { validateBody } from '../../shared/middleware/validate.js';

export function createAdminRouter(): Router {
  const router = Router();
  router.use(requireAuth, requireRole('ADMIN', 'DATA_VERIFIER', 'MODERATOR'));

  router.get('/health', async (_req, res) => {
    const dbHealth = await checkDbHealth();
    res.status(dbHealth.ok ? 200 : 503).json({
      status: dbHealth.ok ? 'ok' : 'degraded',
      database: dbHealth,
      integrations: {
        liveChargingProviders: 'NOT_CONNECTED',
        trafficProvider: 'NOT_CONNECTED',
        weatherProvider: 'DEFERRED_PHASE_4',
        redisBullMq: 'DEFERRED_PHASE_3',
      },
      checkedAt: new Date().toISOString(),
    });
  });

  router.get('/reports', async (req, res, next) => {
    try {
      const db = getDb();
      const statusParam = typeof req.query.status === 'string' ? req.query.status : 'PENDING';
      const rows = await db
        .select({
          id: stationReports.id,
          stationId: stationReports.stationId,
          stationName: chargingStations.name,
          reportType: stationReports.reportType,
          severity: stationReports.severity,
          comment: stationReports.comment,
          moderationStatus: stationReports.moderationStatus,
          createdAt: stationReports.createdAt,
          reporterName: users.fullName,
        })
        .from(stationReports)
        .innerJoin(chargingStations, eq(stationReports.stationId, chargingStations.id))
        .innerJoin(users, eq(stationReports.userId, users.id))
        .where(
          eq(
            stationReports.moderationStatus,
            (statusParam === 'APPROVED' || statusParam === 'REJECTED' ? statusParam : 'PENDING'),
          ),
        )
        .orderBy(desc(stationReports.createdAt))
        .limit(100);
      res.json({ reports: rows });
    } catch (err) {
      next(err);
    }
  });

  router.patch(
    '/reports/:id/moderate',
    validateBody(adminModerateReportSchema),
    async (req, res, next) => {
      try {
        const parsed = uuidSchema.safeParse(req.params.id);
        if (!parsed.success) throw Errors.badRequest('Invalid report UUID');
        const db = getDb();
        const [updated] = await db
          .update(stationReports)
          .set({
            moderationStatus: req.body.moderationStatus,
            moderatedBy: req.user!.sub,
          })
          .where(eq(stationReports.id, parsed.data))
          .returning();
        if (!updated) throw Errors.notFound('Report not found');

        await db.insert(auditLogs).values({
          actorUserId: req.user!.sub,
          action: 'MODERATE_STATION_REPORT',
          entityType: 'STATION_REPORT',
          entityId: parsed.data,
          diffJson: { moderationStatus: req.body.moderationStatus },
        });
        res.json({ report: updated });
      } catch (err) {
        next(err);
      }
    },
  );

  router.patch(
    '/variants/:id/verify',
    requireRole('ADMIN', 'DATA_VERIFIER'),
    validateBody(adminVerifyVariantSchema),
    async (req, res, next) => {
      try {
        const parsed = uuidSchema.safeParse(req.params.id);
        if (!parsed.success) throw Errors.badRequest('Invalid variant UUID');
        const db = getDb();
        const updated = await db.transaction(async (tx) => {
          const [row] = await tx
            .update(vehicleVariants)
            .set({
              verificationStatus: req.body.status,
              verifiedAt: req.body.status === 'VERIFIED' ? new Date() : null,
              updatedAt: new Date(),
            })
            .where(eq(vehicleVariants.id, parsed.data))
            .returning();
          if (!row) return null;

          await tx.insert(specificationVerifications).values({
            entityType: 'VEHICLE_VARIANT',
            entityId: parsed.data,
            status: req.body.status,
            verifiedBy: req.user!.sub,
            verifiedAt: new Date(),
            notes: req.body.notes ?? null,
            confidenceLevel: row.confidenceLevel,
          });
          await tx.insert(auditLogs).values({
            actorUserId: req.user!.sub,
            action: 'VERIFY_VEHICLE_VARIANT',
            entityType: 'VEHICLE_VARIANT',
            entityId: parsed.data,
            diffJson: { status: req.body.status, notes: req.body.notes ?? null },
          });
          return row;
        });
        if (!updated) throw Errors.notFound('Vehicle variant not found');
        res.json({ variant: updated });
      } catch (err) {
        next(err);
      }
    },
  );

  router.post(
    '/variants',
    requireRole('ADMIN', 'DATA_VERIFIER'),
    validateBody(adminCreateVariantSchema),
    async (req, res, next) => {
      try {
        const db = getDb();
        const created = await db.transaction(async (tx) => {
          let [my] = await tx
            .select()
            .from(vehicleModelYears)
            .where(
              sql`${vehicleModelYears.vehicleId} = ${req.body.vehicleId} AND ${vehicleModelYears.modelYear} = ${req.body.modelYear}`,
            );
          if (!my) {
            [my] = await tx
              .insert(vehicleModelYears)
              .values({ vehicleId: req.body.vehicleId, modelYear: req.body.modelYear })
              .returning();
          }
          if (!my) throw Errors.internal('Could not create model year');

          const [variant] = await tx
            .insert(vehicleVariants)
            .values({
              vehicleModelYearId: my.id,
              variantName: req.body.variantName,
              drivetrain: req.body.drivetrain,
              curbWeightKg: req.body.curbWeightKg ?? null,
              dragCoefficientCd: req.body.dragCoefficientCd ?? null,
              frontalAreaM2: req.body.frontalAreaM2 ?? null,
              nominalWhPerKm: req.body.nominalWhPerKm ?? null,
              verificationStatus: 'PENDING',
              confidenceLevel: 'LOW',
              sourceUrl: req.body.sourceUrl,
            })
            .returning();
          if (!variant) throw Errors.internal('Could not create variant');

          await tx.insert(batterySpecifications).values({
            variantId: variant.id,
            chemistry: req.body.battery.chemistry,
            grossCapacityKwh: req.body.battery.grossCapacityKwh ?? null,
            usableCapacityKwh: req.body.battery.usableCapacityKwh ?? null,
            thermalManagement: req.body.battery.thermalManagement,
            confidenceLevel: 'LOW',
          });

          await tx.insert(chargingSpecifications).values({
            variantId: variant.id,
            supportsAc: req.body.charging.supportsAc,
            maxAcPowerKw: req.body.charging.maxAcPowerKw ?? null,
            supportsDc: req.body.charging.supportsDc,
            maxDcPowerKw: req.body.charging.maxDcPowerKw ?? null,
            dc10To80Minutes: req.body.charging.dc10To80Minutes ?? null,
            confidenceLevel: 'LOW',
          });

          for (const r of req.body.ranges) {
            await tx.insert(rangeSpecifications).values({
              variantId: variant.id,
              rangeType: r.rangeType,
              testCycle: r.testCycle,
              rangeKm: r.rangeKm,
              conditionsNote: r.conditionsNote ?? null,
              sourceUrl: r.sourceUrl ?? req.body.sourceUrl,
              confidenceLevel: 'LOW',
            });
          }

          for (const code of req.body.connectorCodes) {
            const [ct] = await tx
              .select({ id: connectorTypes.id })
              .from(connectorTypes)
              .where(eq(connectorTypes.code, code));
            if (ct) {
              await tx.insert(vehicleConnectors).values({
                variantId: variant.id,
                connectorTypeId: ct.id,
                isPrimary: code === 'CCS2',
              });
            }
          }

          return variant;
        });
        res.status(201).json({ variant: created });
      } catch (err) {
        next(err);
      }
    },
  );

  router.post(
    '/stations',
    requireRole('ADMIN', 'DATA_VERIFIER'),
    validateBody(adminCreateStationSchema),
    async (req, res, next) => {
      try {
        const db = getDb();
        const [source] = await db
          .select({ id: dataSources.id })
          .from(dataSources)
          .where(eq(dataSources.sourceType, req.body.isSimulated ? 'SIMULATED' : 'COMMUNITY'))
          .limit(1);
        if (!source) throw Errors.internal('Default data source missing; run seed first.');

        const station = await db.transaction(async (tx) => {
          const [st] = await tx
            .insert(chargingStations)
            .values({
              networkId: req.body.networkId ?? null,
              operatorName: req.body.operatorName,
              sourceId: source.id,
              name: req.body.name,
              lat: req.body.lat,
              lng: req.body.lng,
              location: sql`ST_SetSRID(ST_MakePoint(${req.body.lng}, ${req.body.lat}), 4326)::geography`,
              address: req.body.address,
              city: req.body.city,
              state: req.body.state,
              highwayCode: req.body.highwayCode ?? null,
              carriagewayDirection: req.body.carriagewayDirection,
              isWaysideAmenity: req.body.isWaysideAmenity,
              tollExitRequired: req.body.tollExitRequired,
              accessType: req.body.accessType,
              operatingHoursText: req.body.operatingHoursText ?? null,
              is24x7: req.body.is24x7,
              currentStatus: 'UNKNOWN',
              isSimulated: req.body.isSimulated,
            })
            .returning();
          if (!st) throw Errors.internal('Could not create station');

          for (const c of req.body.connectors) {
            const [ct] = await tx
              .select({ id: connectorTypes.id })
              .from(connectorTypes)
              .where(eq(connectorTypes.code, c.connectorCode));
            if (ct) {
              await tx.insert(chargingConnectors).values({
                stationId: st.id,
                connectorTypeId: ct.id,
                unitMaxPowerKw: c.unitMaxPowerKw ?? null,
                connectorMaxPowerKw: c.connectorMaxPowerKw ?? null,
                connectorCount: c.connectorCount,
                currentStatus: 'UNKNOWN',
              });
            }
          }

          if (req.body.tariff) {
            await tx.insert(chargingStationTariffs).values({
              stationId: st.id,
              currentType: req.body.tariff.currentType,
              pricingModel: req.body.tariff.pricingModel,
              pricePerKwhInr:
                req.body.tariff.pricePerKwhInr != null
                  ? req.body.tariff.pricePerKwhInr.toFixed(2)
                  : null,
              pricePerMinInr:
                req.body.tariff.pricePerMinInr != null
                  ? req.body.tariff.pricePerMinInr.toFixed(2)
                  : null,
              sessionFeeInr: req.body.tariff.sessionFeeInr.toFixed(2),
              gstIncluded: req.body.tariff.gstIncluded,
              sourceId: source.id,
            });
          }

          for (const amenity of req.body.amenities) {
            await tx
              .insert(stationAmenities)
              .values({ stationId: st.id, amenityCode: amenity })
              .onConflictDoNothing();
          }

          await tx.insert(stationReliabilitySnapshots).values({
            stationId: st.id,
            score: null,
            confidenceLevel: 'INSUFFICIENT_DATA',
            observationCount: 0,
            successfulSessionCount: 0,
            outageReportCount: 0,
          });
          return st;
        });

        res.status(201).json({ station });
      } catch (err) {
        next(err);
      }
    },
  );

  // Bulk station importer (CSV/JSON converted client-side or sent as array; supports dryRun!)
  router.post(
    '/stations/import',
    requireRole('ADMIN', 'DATA_VERIFIER'),
    validateBody(bulkImportStationsSchema),
    async (req, res, next) => {
      try {
        const { dryRun, sourceName, sourceType, stations } = req.body;
        if (dryRun) {
          res.json({
            dryRun: true,
            validatedCount: stations.length,
            sourceName,
            sourceType,
            sample: stations.slice(0, 5),
            message: 'Validation passed. Re-submit with dryRun=false to persist into PostGIS.',
          });
          return;
        }

        const db = getDb();
        const [source] = await db
          .insert(dataSources)
          .values({ name: sourceName, sourceType, trustTier: sourceType === 'OCPI' ? 4 : 3 })
          .onConflictDoUpdate({
            target: dataSources.name,
            set: { sourceType },
          })
          .returning({ id: dataSources.id });
        if (!source) throw Errors.internal('Could not resolve data source');

        let importedCount = 0;
        await db.transaction(async (tx) => {
          for (const s of stations) {
            const extId = s.externalId ?? `${sourceType.toLowerCase()}:${s.lat.toFixed(5)}:${s.lng.toFixed(5)}`;
            const [inserted] = await tx
              .insert(chargingStations)
              .values({
                operatorName: s.operatorName,
                externalId: extId,
                sourceId: source.id,
                name: s.name,
                lat: s.lat,
                lng: s.lng,
                location: sql`ST_SetSRID(ST_MakePoint(${s.lng}, ${s.lat}), 4326)::geography`,
                address: s.address,
                city: s.city,
                state: s.state,
                currentStatus: s.currentStatus,
                isSimulated: s.isSimulated,
              })
              .onConflictDoNothing()
              .returning({ id: chargingStations.id });

            if (!inserted) continue;
            const [ct] = await tx
              .select({ id: connectorTypes.id })
              .from(connectorTypes)
              .where(eq(connectorTypes.code, s.connectorCode));
            if (ct) {
              await tx.insert(chargingConnectors).values({
                stationId: inserted.id,
                connectorTypeId: ct.id,
                connectorMaxPowerKw: s.maxPowerKw ?? null,
                unitMaxPowerKw: s.maxPowerKw ?? null,
                connectorCount: s.connectorCount,
                currentStatus: s.currentStatus,
              });
            }
            if (s.pricePerKwhInr != null) {
              await tx.insert(chargingStationTariffs).values({
                stationId: inserted.id,
                currentType: s.connectorCode === 'TYPE2_AC' || s.connectorCode === 'IEC_60309_15A' ? 'AC' : 'DC',
                pricingModel: 'PER_KWH',
                pricePerKwhInr: s.pricePerKwhInr.toFixed(2),
                sessionFeeInr: '0',
                gstIncluded: true,
                sourceId: source.id,
              });
            }
            await tx.insert(stationReliabilitySnapshots).values({
              stationId: inserted.id,
              score: null,
              confidenceLevel: 'INSUFFICIENT_DATA',
              observationCount: 0,
              successfulSessionCount: 0,
              outageReportCount: 0,
            });
            importedCount++;
          }
        });

        res.status(201).json({
          dryRun: false,
          submittedCount: stations.length,
          importedCount,
          skippedDuplicates: stations.length - importedCount,
        });
      } catch (err) {
        next(err);
      }
    },
  );

  return router;
}
