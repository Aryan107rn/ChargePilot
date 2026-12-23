import { Router } from 'express';
import { and, eq, sql } from 'drizzle-orm';
import {
  createEmergencyContactSchema,
  createSavedLocationSchema,
  updatePreferencesSchema,
  uuidSchema,
} from '@chargepilot/shared';
import { getDb } from '../../db/client.js';
import { emergencyContacts, userPreferences, userSavedLocations } from '../../db/schema.js';
import { Errors } from '../../shared/errors.js';
import { requireAuth } from '../../shared/middleware/auth.js';
import { validateBody } from '../../shared/middleware/validate.js';

export function createUsersRouter(): Router {
  const router = Router();
  router.use(requireAuth);

  router.get('/me/preferences', async (req, res, next) => {
    try {
      const db = getDb();
      let [prefs] = await db
        .select()
        .from(userPreferences)
        .where(eq(userPreferences.userId, req.user!.sub));
      if (!prefs) {
        [prefs] = await db
          .insert(userPreferences)
          .values({ userId: req.user!.sub })
          .returning();
      }
      res.json({ preferences: prefs });
    } catch (err) {
      next(err);
    }
  });

  router.patch('/me/preferences', validateBody(updatePreferencesSchema), async (req, res, next) => {
    try {
      const db = getDb();
      const [updated] = await db
        .insert(userPreferences)
        .values({ userId: req.user!.sub, ...req.body, updatedAt: new Date() })
        .onConflictDoUpdate({
          target: userPreferences.userId,
          set: { ...req.body, updatedAt: new Date() },
        })
        .returning();
      res.json({ preferences: updated });
    } catch (err) {
      next(err);
    }
  });

  router.get('/me/locations', async (req, res, next) => {
    try {
      const db = getDb();
      const rows = await db
        .select({
          id: userSavedLocations.id,
          label: userSavedLocations.label,
          address: userSavedLocations.address,
          lat: userSavedLocations.lat,
          lng: userSavedLocations.lng,
          kind: userSavedLocations.kind,
        })
        .from(userSavedLocations)
        .where(eq(userSavedLocations.userId, req.user!.sub));
      res.json({ locations: rows });
    } catch (err) {
      next(err);
    }
  });

  router.post('/me/locations', validateBody(createSavedLocationSchema), async (req, res, next) => {
    try {
      const db = getDb();
      const [created] = await db
        .insert(userSavedLocations)
        .values({
          userId: req.user!.sub,
          label: req.body.label,
          address: req.body.address,
          lat: req.body.lat,
          lng: req.body.lng,
          location: sql`ST_SetSRID(ST_MakePoint(${req.body.lng}, ${req.body.lat}), 4326)::geography`,
          kind: req.body.kind,
        })
        .returning({
          id: userSavedLocations.id,
          label: userSavedLocations.label,
          address: userSavedLocations.address,
          lat: userSavedLocations.lat,
          lng: userSavedLocations.lng,
          kind: userSavedLocations.kind,
        });
      res.status(201).json({ location: created });
    } catch (err) {
      next(err);
    }
  });

  router.delete('/me/locations/:id', async (req, res, next) => {
    try {
      const parsed = uuidSchema.safeParse(req.params.id);
      if (!parsed.success) throw Errors.badRequest('Invalid location UUID');
      const db = getDb();
      const [deleted] = await db
        .delete(userSavedLocations)
        .where(and(eq(userSavedLocations.id, parsed.data), eq(userSavedLocations.userId, req.user!.sub)))
        .returning({ id: userSavedLocations.id });
      if (!deleted) throw Errors.notFound('Saved location not found');
      res.status(204).send();
    } catch (err) {
      next(err);
    }
  });

  router.get('/me/emergency-contacts', async (req, res, next) => {
    try {
      const db = getDb();
      const rows = await db
        .select({
          id: emergencyContacts.id,
          name: emergencyContacts.name,
          phone: emergencyContacts.phone,
          relationship: emergencyContacts.relationship,
          notifyOnEmergency: emergencyContacts.notifyOnEmergency,
        })
        .from(emergencyContacts)
        .where(eq(emergencyContacts.userId, req.user!.sub));
      res.json({ contacts: rows });
    } catch (err) {
      next(err);
    }
  });

  router.post(
    '/me/emergency-contacts',
    validateBody(createEmergencyContactSchema),
    async (req, res, next) => {
      try {
        const db = getDb();
        const [created] = await db
          .insert(emergencyContacts)
          .values({
            userId: req.user!.sub,
            ...req.body,
          })
          .returning();
        res.status(201).json({ contact: created });
      } catch (err) {
        next(err);
      }
    },
  );

  router.delete('/me/emergency-contacts/:id', async (req, res, next) => {
    try {
      const parsed = uuidSchema.safeParse(req.params.id);
      if (!parsed.success) throw Errors.badRequest('Invalid contact UUID');
      const db = getDb();
      const [deleted] = await db
        .delete(emergencyContacts)
        .where(and(eq(emergencyContacts.id, parsed.data), eq(emergencyContacts.userId, req.user!.sub)))
        .returning({ id: emergencyContacts.id });
      if (!deleted) throw Errors.notFound('Emergency contact not found');
      res.status(204).send();
    } catch (err) {
      next(err);
    }
  });

  return router;
}
