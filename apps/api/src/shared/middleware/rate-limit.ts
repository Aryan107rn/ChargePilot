import rateLimit from 'express-rate-limit';
import { getConfig } from '../../config/env.js';

export function createApiRateLimiter() {
  const cfg = getConfig();
  return rateLimit({
    windowMs: cfg.RATE_LIMIT_WINDOW_MS,
    max: cfg.NODE_ENV === 'test' ? 10_000 : cfg.RATE_LIMIT_MAX_REQUESTS,
    standardHeaders: 'draft-7',
    legacyHeaders: false,
    message: {
      code: 'RATE_LIMITED',
      message: 'Too many requests, please try again shortly.',
    },
  });
}

export function createAuthRateLimiter() {
  const cfg = getConfig();
  return rateLimit({
    windowMs: 60_000,
    max: cfg.NODE_ENV === 'test' ? 10_000 : 20,
    standardHeaders: 'draft-7',
    legacyHeaders: false,
    message: {
      code: 'RATE_LIMITED',
      message: 'Too many authentication attempts, please wait a minute.',
    },
  });
}
