import type { NextFunction, Request, Response } from 'express';
import type { UserRole } from '@chargepilot/shared';
import { getConfig } from '../../config/env.js';
import { verifyAccessToken, type AccessTokenPayload } from '../crypto.js';
import { Errors } from '../errors.js';

declare global {
  namespace Express {
    interface Request {
      user?: AccessTokenPayload;
    }
  }
}

function extractBearerToken(req: Request): string | null {
  const header = req.header('authorization');
  if (!header) return null;
  const [scheme, token] = header.split(' ');
  if (scheme?.toLowerCase() !== 'bearer' || !token) return null;
  return token;
}

export async function optionalAuth(req: Request, _res: Response, next: NextFunction): Promise<void> {
  const token = extractBearerToken(req);
  if (!token) {
    next();
    return;
  }
  try {
    const cfg = getConfig();
    req.user = await verifyAccessToken(token, cfg.JWT_ACCESS_SECRET);
  } catch {
    // Ignore invalid optional token so guest routes continue working
  }
  next();
}

export async function requireAuth(req: Request, _res: Response, next: NextFunction): Promise<void> {
  const token = extractBearerToken(req);
  if (!token) {
    next(Errors.unauthorized());
    return;
  }
  try {
    const cfg = getConfig();
    req.user = await verifyAccessToken(token, cfg.JWT_ACCESS_SECRET);
    next();
  } catch {
    next(Errors.unauthorized('Invalid or expired access token', 'TOKEN_INVALID'));
  }
}

export function requireRole(...allowedRoles: UserRole[]) {
  return (req: Request, _res: Response, next: NextFunction): void => {
    if (!req.user) {
      next(Errors.unauthorized());
      return;
    }
    if (!allowedRoles.includes(req.user.role)) {
      next(Errors.forbidden());
      return;
    }
    next();
  };
}
