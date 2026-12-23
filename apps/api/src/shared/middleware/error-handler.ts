import type { NextFunction, Request, Response } from 'express';
import type { ApiErrorBody } from '@chargepilot/shared';
import { AppError } from '../errors.js';
import type { Logger } from '../logger.js';

export function notFoundHandler(req: Request, _res: Response, next: NextFunction): void {
  next(new AppError(404, 'ROUTE_NOT_FOUND', `Route ${req.method} ${req.path} not found`));
}

export function createErrorHandler(logger: Logger) {
  return (err: unknown, req: Request, res: Response, _next: NextFunction): void => {
    if (err instanceof AppError) {
      const body: ApiErrorBody = {
        code: err.code,
        message: err.message,
        requestId: req.requestId,
        ...(err.details !== undefined ? { details: err.details } : {}),
      };
      res.status(err.statusCode).json(body);
      return;
    }

    // Handle PostgreSQL unique/foreign-key errors cleanly if surfaced
    const pgErr = err as { code?: string; detail?: string };
    if (pgErr?.code === '23505') {
      res.status(409).json({
        code: 'UNIQUE_VIOLATION',
        message: 'A record with the same unique identifier already exists',
        requestId: req.requestId,
      } satisfies ApiErrorBody);
      return;
    }
    if (pgErr?.code === '22P02') {
      res.status(400).json({
        code: 'INVALID_IDENTIFIER',
        message: 'One or more identifiers are invalid',
        requestId: req.requestId,
      } satisfies ApiErrorBody);
      return;
    }

    logger.error({ err, requestId: req.requestId, method: req.method, path: req.path }, 'Unhandled error');
    res.status(500).json({
      code: 'INTERNAL_ERROR',
      message: 'An unexpected error occurred',
      requestId: req.requestId,
    } satisfies ApiErrorBody);
  };
}
