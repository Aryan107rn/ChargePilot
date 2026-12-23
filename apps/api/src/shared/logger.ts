import pino from 'pino';
import { getConfig } from '../config/env.js';

export function createLogger() {
  const cfg = getConfig();
  return pino({
    level: cfg.NODE_ENV === 'test' ? 'silent' : cfg.LOG_LEVEL,
    redact: {
      paths: ['req.headers.authorization', 'req.headers.cookie', 'password', 'passwordHash', 'token'],
      censor: '[REDACTED]',
    },
    base: { service: 'chargepilot-api' },
    timestamp: pino.stdTimeFunctions.isoTime,
  });
}

export type Logger = ReturnType<typeof createLogger>;
