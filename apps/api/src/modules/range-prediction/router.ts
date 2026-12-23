import { Router } from 'express';
import { rangePredictRequestSchema } from '@chargepilot/shared';
import { Errors } from '../../shared/errors.js';
import { validateBody } from '../../shared/middleware/validate.js';
import { getIndia2026VehicleById, getSeedVehicleById } from '../trip-planning/catalog-helper.js';
import { getVariantPhysicsInput } from '../vehicles/repository.js';
import { predictVehicleRange } from './calculator.js';

export function createRangePredictionRouter(): Router {
  const router = Router();

  router.post('/predict', validateBody(rangePredictRequestSchema), async (req, res, next) => {
    try {
      const { variantId } = req.body;
      const physics = variantId.startsWith('india-2026:')
        ? getIndia2026VehicleById(variantId)?.physics
        : variantId.startsWith('seed-')
          ? getSeedVehicleById(variantId)?.physics
          : await getVariantPhysicsInput(variantId);
      if (!physics) {
        throw Errors.notFound('Vehicle variant not found');
      }
      if (physics.usableCapacityKwh === null && physics.grossCapacityKwh === null) {
        throw Errors.badRequest(
          'Battery capacity is unknown for this variant; range cannot be predicted safely.',
          undefined,
          'INSUFFICIENT_VEHICLE_SPECS',
        );
      }
      const prediction = predictVehicleRange(physics, req.body);
      res.json(prediction);
    } catch (err) {
      next(err);
    }
  });

  return router;
}
