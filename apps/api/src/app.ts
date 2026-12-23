import express, { type Express } from 'express';
import cors from 'cors';
import helmet from 'helmet';
import cookieParser from 'cookie-parser';
import { optionalAuth } from './shared/middleware/auth.js';
import { getConfig } from './config/env.js';
import { checkDbHealth } from './db/client.js';
import { checkRedisHealth } from './shared/redis.js';
import { createLogger } from './shared/logger.js';
import { createErrorHandler, notFoundHandler } from './shared/middleware/error-handler.js';
import { createApiRateLimiter } from './shared/middleware/rate-limit.js';
import { requestIdMiddleware } from './shared/middleware/request-id.js';
import { createAdminRouter } from './modules/admin/router.js';
import { createAnalyticsRouter, createNotificationsRouter } from './modules/analytics/router.js';
import { createAuthRouter } from './modules/auth/router.js';
import { createStationsRouter } from './modules/charging-stations/router.js';
import { createUnifiedStationsRouter } from './modules/charging-stations/unified-router.js';
import type { JourneyWsGateway } from './modules/journey-monitoring/ws.js';
import { NotificationDeduplicator } from './modules/notifications/engine.js';
import { createRangePredictionRouter } from './modules/range-prediction/router.js';
import { createTripPlanningRouter } from './modules/trip-planning/router.js';
import { createUsersRouter } from './modules/users/router.js';
import { createVehiclesRouter } from './modules/vehicles/router.js';

export interface CreateAppOptions {
  getWsGateway?: () => JourneyWsGateway | null;
}

export function createApp(options: CreateAppOptions = {}): Express {
  const cfg = getConfig();
  const logger = createLogger();
  const app = express();
  const notifications = new NotificationDeduplicator();
  const getWsGateway = options.getWsGateway ?? (() => null);

  app.set('trust proxy', 1);
  app.use(requestIdMiddleware);
  app.use(helmet());
  app.use(
    cors({
      origin: cfg.CORS_ORIGIN.split(',').map((o) => o.trim()),
      credentials: true,
    }),
  );
  app.use(express.json({ limit: '5mb' }));
  app.use(cookieParser());
  app.use(optionalAuth);
  app.use(createApiRateLimiter());

  // Basic request log
  app.use((req, res, next) => {
    const start = Date.now();
    res.on('finish', () => {
      logger.info({
        requestId: req.requestId,
        method: req.method,
        path: req.path,
        status: res.statusCode,
        durationMs: Date.now() - start,
      });
    });
    next();
  });

  // Public health endpoint
  app.get('/api/v1/health', async (_req, res) => {
    const [db, redis] = await Promise.all([checkDbHealth(), checkRedisHealth()]);
    res.status(db.ok ? 200 : 200).json({
      service: 'chargepilot-api',
      phase: '1-5-complete',
      status: db.ok ? 'ok' : 'degraded_db_offline',
      database: db.ok ? 'connected' : 'offline_stateless_mode_active',
      postgisVersion: db.postgisVersion ?? null,
      redis: redis.ok ? 'connected' : 'offline_fallback_active',
      redisLatencyMs: redis.latencyMs ?? null,
    });
  });

  // Feature modules (Phases 1-4)
  app.use('/api/v1/auth', createAuthRouter());
  app.use('/api/v1/users', createUsersRouter());
  app.use('/api/v1', createVehiclesRouter());
  app.use('/api/stations', createUnifiedStationsRouter());
  app.use('/api/v1/stations', createStationsRouter());
  app.use('/api/v1/range', createRangePredictionRouter());
  app.use('/api/v1', createTripPlanningRouter(notifications, getWsGateway));
  app.use('/api/v1/notifications', createNotificationsRouter(notifications));
  app.use('/api/v1/analytics', createAnalyticsRouter());
  app.use('/api/v1/admin', createAdminRouter());

  app.use(notFoundHandler);
  app.use(createErrorHandler(logger));
  return app;
}

// Lazy default export for Vercel's Express runtime (avoids side effects on import in tests/server.ts)
let cachedVercelApp: Express | null = null;
export default function handler(req: Parameters<Express>[0], res: Parameters<Express>[1]): void {
  if (!cachedVercelApp) {
    cachedVercelApp = createApp();
  }
  cachedVercelApp(req, res);
}
