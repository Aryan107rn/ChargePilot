import { z } from 'zod';
import type { UserVehicleDTO } from '@chargepilot/shared';
import { listDocuments, putDocument, deleteDocument } from '../../shared/documents.js';
import { catalogGarageVehicle } from './catalog-garage.js';
import { Router } from 'express';
import { and, eq } from 'drizzle-orm';
import {
  addUserVehicleSchema,
  createBatteryReadingSchema,
  updateUserVehicleSchema,
  uuidSchema,
  vehicleQuerySchema,
} from '@chargepilot/shared';
import { getDb } from '../../db/client.js';
import { userVehicles } from '../../db/schema.js';
import { Errors } from '../../shared/errors.js';
import { requireAuth } from '../../shared/middleware/auth.js';
import { validateBody, validateQuery } from '../../shared/middleware/validate.js';
import {
  addUserVehicle,
  getVehicleVariantDetail,
  listManufacturers,
  listUserVehicles,
  listVehicleVariants,
  recordBatteryReading,
} from './repository.js';

export function createVehiclesRouter(): Router {
  const router = Router();

  router.get('/manufacturers', async (_req, res, next) => {
    try {
      res.json({ manufacturers: await listManufacturers() });
    } catch (err) {
      next(err);
    }
  });

  router.get('/vehicles', validateQuery(vehicleQuerySchema), async (_req, res, next) => {
    try {
      const variants = await listVehicleVariants(res.locals.validatedQuery);
      res.json({ variants, total: variants.length });
    } catch {
      // Gracefully fall back when PostgreSQL is offline (frontend reads /catalog/vehicles + /catalog/india-2026)
      res.json({ variants: [], total: 0, source: 'OFFLINE_FALLBACK' });
    }
  });

  router.get('/vehicles/variants/:variantId', async (req, res, next) => {
    try {
      const parsed = uuidSchema.safeParse(req.params.variantId);
      if (!parsed.success) throw Errors.badRequest('Invalid variantId UUID');
      const detail = await getVehicleVariantDetail(parsed.data);
      if (!detail) throw Errors.notFound('Vehicle variant not found');
      res.json(detail);
    } catch (err) {
      next(err);
    }
  });

  // User Garage (authenticated)
  router.get('/garage', requireAuth, async (req, res, next) => {
    try {
      const [database, catalog] = await Promise.all([listUserVehicles(req.user!.sub), listDocuments<UserVehicleDTO>('user:' + req.user!.sub, 'garage')]);
      res.json({ vehicles: [...catalog, ...database] });
    } catch (err) {
      next(err);
    }
  });

  router.post('/garage/catalog', requireAuth, validateBody(z.object({ variantId: z.string().min(1).max(160) })), async (req, res) => {
    const owner = 'user:' + req.user!.sub;
    const existing = (await listDocuments<UserVehicleDTO>(owner, 'garage')).find((v) => v.variantId === req.body.variantId);
    if (existing) { res.json({ vehicle: existing }); return; }
    const vehicle = catalogGarageVehicle(req.body.variantId);
    await putDocument(owner, 'garage', vehicle.id, vehicle);
    res.status(201).json({ vehicle });
  });

  router.post('/garage', requireAuth, validateBody(addUserVehicleSchema), async (req, res, next) => {
    try {
      const detail = await getVehicleVariantDetail(req.body.variantId);
      if (!detail) throw Errors.notFound('Selected vehicle variant not found');
      const created = await addUserVehicle(req.user!.sub, req.body);
      res.status(201).json({ vehicle: created });
    } catch (err) {
      next(err);
    }
  });

  router.patch(
    '/garage/:userVehicleId',
    requireAuth,
    validateBody(updateUserVehicleSchema),
    async (req, res, next) => {
      try {
        const parsed = uuidSchema.safeParse(req.params.userVehicleId);
        if (!parsed.success) throw Errors.badRequest('Invalid userVehicleId UUID');
        const owner = 'user:' + req.user!.sub;
        const documents = await listDocuments<UserVehicleDTO>(owner, 'garage');
        const catalog = documents.find((v) => v.id === parsed.data);
        if (catalog) {
          if (req.body.isDefault) {
            for (const v of documents.filter((v) => v.isDefault && v.id !== catalog.id)) {
              await putDocument(owner, 'garage', v.id, { ...v, isDefault: false });
            }
          }
          const updated = { ...catalog, ...req.body,
            lastSocUpdatedAt: req.body.currentSocPct !== undefined ? new Date().toISOString() : catalog.lastSocUpdatedAt };
          await putDocument(owner, 'garage', catalog.id, updated);
          res.json({ vehicle: updated }); return;
        }
        const db = getDb();
        const updated = await db.transaction(async (tx) => {
          if (req.body.isDefault) {
            await tx
              .update(userVehicles)
              .set({ isDefault: false })
              .where(eq(userVehicles.userId, req.user!.sub));
          }
          const [row] = await tx
            .update(userVehicles)
            .set({
              ...(req.body.nickname !== undefined ? { nickname: req.body.nickname } : {}),
              ...(req.body.currentSocPct !== undefined
                ? { currentSocPct: req.body.currentSocPct, lastSocUpdatedAt: new Date() }
                : {}),
              ...(req.body.batteryHealthSohPct !== undefined
                ? { batteryHealthSohPct: req.body.batteryHealthSohPct }
                : {}),
              ...(req.body.isDefault !== undefined ? { isDefault: req.body.isDefault } : {}),
            })
            .where(and(eq(userVehicles.id, parsed.data), eq(userVehicles.userId, req.user!.sub)))
            .returning();
          return row;
        });
        if (!updated) throw Errors.notFound('Saved vehicle not found');
        res.json({ vehicle: updated });
      } catch (err) {
        next(err);
      }
    },
  );

  router.delete('/garage/:userVehicleId', requireAuth, async (req, res, next) => {
    try {
      const parsed = uuidSchema.safeParse(req.params.userVehicleId);
      if (!parsed.success) throw Errors.badRequest('Invalid userVehicleId UUID');
      if (await deleteDocument('user:' + req.user!.sub, 'garage', parsed.data)) {
        res.status(204).send(); return;
      }
      const db = getDb();
      const [deleted] = await db
        .delete(userVehicles)
        .where(and(eq(userVehicles.id, parsed.data), eq(userVehicles.userId, req.user!.sub)))
        .returning({ id: userVehicles.id });
      if (!deleted) throw Errors.notFound('Saved vehicle not found');
      res.status(204).send();
    } catch (err) {
      next(err);
    }
  });

  router.post(
    '/garage/:userVehicleId/battery-readings',
    requireAuth,
    validateBody(createBatteryReadingSchema),
    async (req, res, next) => {
      try {
        const parsed = uuidSchema.safeParse(req.params.userVehicleId);
        if (!parsed.success) throw Errors.badRequest('Invalid userVehicleId UUID');
        const owner = 'user:' + req.user!.sub;
        const catalog = (await listDocuments<UserVehicleDTO>(owner, 'garage')).find((v) => v.id === parsed.data);
        if (catalog) {
          const recordedAt = req.body.recordedAt ?? new Date().toISOString();
          await putDocument(owner, 'garage', catalog.id, { ...catalog, currentSocPct: req.body.socPct, lastSocUpdatedAt: recordedAt });
          res.status(201).json({ reading: { userVehicleId: catalog.id, socPct: req.body.socPct, recordedAt } }); return;
        }
        const reading = await recordBatteryReading(req.user!.sub, parsed.data, req.body);
        if (!reading) throw Errors.notFound('Saved vehicle not found');
        res.status(201).json({ reading });
      } catch (err) {
        next(err);
      }
    },
  );

  return router;
}
