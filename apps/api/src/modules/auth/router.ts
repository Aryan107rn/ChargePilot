import { randomUUID } from 'node:crypto';
import { Router, type Response } from 'express';
import { eq } from 'drizzle-orm';
import { loginSchema, registerSchema, type AuthUserDTO } from '@chargepilot/shared';
import { getConfig } from '../../config/env.js';
import { checkDbHealth, getDb } from '../../db/client.js';
import { refreshTokens, userPreferences, users } from '../../db/schema.js';
import {
  generateOpaqueToken,
  hashPassword,
  sha256Hex,
  signAccessToken,
  verifyPassword,
} from '../../shared/crypto.js';
import { AppError, Errors } from '../../shared/errors.js';
import { requireAuth } from '../../shared/middleware/auth.js';
import { createAuthRateLimiter } from '../../shared/middleware/rate-limit.js';
import { validateBody } from '../../shared/middleware/validate.js';
import {
  localCreateUser,
  localFindRefreshToken,
  localFindUserByEmail,
  localFindUserById,
  localInsertRefreshToken,
  localRevokeRefreshByHash,
  localRevokeRefreshFamily,
  localRotateRefreshToken,
  localToAuthUserDto,
  localUpdatePassword,
  localUpdateProfile,
} from './local-auth-store.js';

const REFRESH_COOKIE_NAME = 'cp_refresh';

let lastDbCheckMs = 0;
let lastDbOk = false;

async function usePostgres(): Promise<boolean> {
  if (Date.now() - lastDbCheckMs >= 10_000) {
    const health = await checkDbHealth();
    lastDbOk = health.ok;
    lastDbCheckMs = Date.now();
  }
  if (!lastDbOk && (process.env.VERCEL || getConfig().NODE_ENV === 'production')) {
    throw new AppError(503, 'ACCOUNT_STORAGE_UNAVAILABLE', 'Account storage is temporarily unavailable. Please try again.');
  }
  return lastDbOk;
}

function toAuthUserDto(u: typeof users.$inferSelect): AuthUserDTO {
  return {
    id: u.id,
    email: u.email,
    fullName: u.fullName,
    phone: u.phone ?? null,
    role: u.role,
    createdAt: u.createdAt.toISOString(),
  };
}

function setRefreshCookie(res: Response, rawToken: string, maxAgeDays: number, secure: boolean) {
  res.cookie(REFRESH_COOKIE_NAME, rawToken, {
    httpOnly: true,
    secure: secure || Boolean(process.env.VERCEL),
    sameSite: 'lax',
    path: '/api/v1/auth',
    maxAge: maxAgeDays * 24 * 60 * 60 * 1000,
  });
}

export function createAuthRouter(): Router {
  const router = Router();
  const limiter = createAuthRateLimiter();

  router.post('/register', limiter, validateBody(registerSchema), async (req, res, next) => {
    try {
      const cfg = getConfig();
      const email = req.body.email.toLowerCase();
      const passwordHash = await hashPassword(req.body.password);
      const rawRefresh = generateOpaqueToken();
      const refreshHash = sha256Hex(rawRefresh);
      const familyId = randomUUID();
      const expiresAt = new Date(Date.now() + cfg.REFRESH_TOKEN_TTL_DAYS * 24 * 60 * 60 * 1000);

      let userDto: AuthUserDTO;
      if (await usePostgres()) {
        const db = getDb();
        const existing = await db.select({ id: users.id }).from(users).where(eq(users.email, email));
        if (existing.length > 0) {
          throw Errors.conflict('An account with this email already exists', 'EMAIL_EXISTS');
        }
        const user = await db.transaction(async (tx) => {
          const [created] = await tx
            .insert(users)
            .values({
              email,
              passwordHash,
              fullName: req.body.fullName,
              phone: req.body.phone ?? null,
              role: 'USER',
            })
            .returning();
          if (!created) throw Errors.internal('Failed to create user');
          await tx.insert(userPreferences).values({ userId: created.id });
          await tx.insert(refreshTokens).values({
            userId: created.id,
            familyId,
            tokenHash: refreshHash,
            expiresAt,
            userAgent: req.header('user-agent') ?? null,
          });
          return created;
        });
        userDto = toAuthUserDto(user);
      } else {
        if (localFindUserByEmail(email)) {
          throw Errors.conflict('An account with this email already exists', 'EMAIL_EXISTS');
        }
        const created = localCreateUser({
          email,
          passwordHash,
          fullName: req.body.fullName,
          phone: req.body.phone ?? null,
        });
        localInsertRefreshToken({
          userId: created.id,
          familyId,
          tokenHash: refreshHash,
          expiresAt: expiresAt.toISOString(),
          userAgent: req.header('user-agent') ?? null,
        });
        userDto = localToAuthUserDto(created);
      }

      const accessToken = await signAccessToken(
        { sub: userDto.id, email: userDto.email, role: userDto.role },
        cfg.JWT_ACCESS_SECRET,
        cfg.JWT_ACCESS_TTL_SECONDS,
      );
      setRefreshCookie(res, rawRefresh, cfg.REFRESH_TOKEN_TTL_DAYS, cfg.COOKIE_SECURE);
      res.status(201).json({ accessToken, expiresIn: cfg.JWT_ACCESS_TTL_SECONDS, user: userDto });
    } catch (err) {
      next(err);
    }
  });

  router.post('/login', limiter, validateBody(loginSchema), async (req, res, next) => {
    try {
      const cfg = getConfig();
      const email = req.body.email.toLowerCase();
      const rawRefresh = generateOpaqueToken();
      const refreshHash = sha256Hex(rawRefresh);
      const familyId = randomUUID();
      const expiresAt = new Date(Date.now() + cfg.REFRESH_TOKEN_TTL_DAYS * 24 * 60 * 60 * 1000);

      let userDto: AuthUserDTO;
      if (await usePostgres()) {
        const db = getDb();
        const [user] = await db.select().from(users).where(eq(users.email, email));
        if (!user || !user.isActive) {
          throw Errors.unauthorized('Invalid email or password', 'INVALID_CREDENTIALS');
        }
        const ok = await verifyPassword(req.body.password, user.passwordHash);
        if (!ok) {
          throw Errors.unauthorized('Invalid email or password', 'INVALID_CREDENTIALS');
        }
        await db.insert(refreshTokens).values({
          userId: user.id,
          familyId,
          tokenHash: refreshHash,
          expiresAt,
          userAgent: req.header('user-agent') ?? null,
        });
        userDto = toAuthUserDto(user);
      } else {
        const user = localFindUserByEmail(email);
        if (!user || !user.isActive) {
          throw Errors.unauthorized('Invalid email or password', 'INVALID_CREDENTIALS');
        }
        const ok = await verifyPassword(req.body.password, user.passwordHash);
        if (!ok) {
          throw Errors.unauthorized('Invalid email or password', 'INVALID_CREDENTIALS');
        }
        localInsertRefreshToken({
          userId: user.id,
          familyId,
          tokenHash: refreshHash,
          expiresAt: expiresAt.toISOString(),
          userAgent: req.header('user-agent') ?? null,
        });
        userDto = localToAuthUserDto(user);
      }

      const accessToken = await signAccessToken(
        { sub: userDto.id, email: userDto.email, role: userDto.role },
        cfg.JWT_ACCESS_SECRET,
        cfg.JWT_ACCESS_TTL_SECONDS,
      );
      setRefreshCookie(res, rawRefresh, cfg.REFRESH_TOKEN_TTL_DAYS, cfg.COOKIE_SECURE);
      res.json({ accessToken, expiresIn: cfg.JWT_ACCESS_TTL_SECONDS, user: userDto });
    } catch (err) {
      next(err);
    }
  });

  router.post('/refresh', limiter, async (req, res, next) => {
    try {
      const cfg = getConfig();
      const rawCookie = req.cookies?.[REFRESH_COOKIE_NAME];
      if (typeof rawCookie !== 'string' || rawCookie.length < 16) {
        throw Errors.unauthorized('Refresh token missing', 'REFRESH_MISSING');
      }
      const tokenHash = sha256Hex(rawCookie);
      const newRawRefresh = generateOpaqueToken();
      const newHash = sha256Hex(newRawRefresh);
      const newExpiresAt = new Date(Date.now() + cfg.REFRESH_TOKEN_TTL_DAYS * 24 * 60 * 60 * 1000);

      let userDto: AuthUserDTO;
      if (await usePostgres()) {
        const db = getDb();
        const [existing] = await db
          .select()
          .from(refreshTokens)
          .where(eq(refreshTokens.tokenHash, tokenHash));
        if (!existing) throw Errors.unauthorized('Invalid refresh token', 'REFRESH_INVALID');
        if (existing.revokedAt !== null) {
          await db
            .update(refreshTokens)
            .set({ revokedAt: new Date() })
            .where(eq(refreshTokens.familyId, existing.familyId));
          res.clearCookie(REFRESH_COOKIE_NAME, { path: '/api/v1/auth' });
          throw Errors.unauthorized('Refresh token reuse detected; please sign in again.', 'REFRESH_REUSED');
        }
        if (existing.expiresAt.getTime() <= Date.now()) {
          throw Errors.unauthorized('Refresh token expired', 'REFRESH_EXPIRED');
        }
        const [user] = await db.select().from(users).where(eq(users.id, existing.userId));
        if (!user || !user.isActive) throw Errors.unauthorized('Account unavailable', 'ACCOUNT_DISABLED');

        await db.transaction(async (tx) => {
          const [inserted] = await tx
            .insert(refreshTokens)
            .values({
              userId: user.id,
              familyId: existing.familyId,
              tokenHash: newHash,
              expiresAt: newExpiresAt,
              userAgent: req.header('user-agent') ?? null,
            })
            .returning({ id: refreshTokens.id });
          await tx
            .update(refreshTokens)
            .set({ revokedAt: new Date(), replacedById: inserted?.id ?? null })
            .where(eq(refreshTokens.id, existing.id));
        });
        userDto = toAuthUserDto(user);
      } else {
        const existing = localFindRefreshToken(tokenHash);
        if (!existing) throw Errors.unauthorized('Invalid refresh token', 'REFRESH_INVALID');
        if (existing.revokedAt !== null) {
          localRevokeRefreshFamily(existing.familyId);
          res.clearCookie(REFRESH_COOKIE_NAME, { path: '/api/v1/auth' });
          throw Errors.unauthorized('Refresh token reuse detected; please sign in again.', 'REFRESH_REUSED');
        }
        if (Date.parse(existing.expiresAt) <= Date.now()) {
          throw Errors.unauthorized('Refresh token expired', 'REFRESH_EXPIRED');
        }
        const user = localFindUserById(existing.userId);
        if (!user || !user.isActive) throw Errors.unauthorized('Account unavailable', 'ACCOUNT_DISABLED');
        localRotateRefreshToken(existing.id, {
          userId: user.id,
          familyId: existing.familyId,
          tokenHash: newHash,
          expiresAt: newExpiresAt.toISOString(),
          userAgent: req.header('user-agent') ?? null,
        });
        userDto = localToAuthUserDto(user);
      }

      const accessToken = await signAccessToken(
        { sub: userDto.id, email: userDto.email, role: userDto.role },
        cfg.JWT_ACCESS_SECRET,
        cfg.JWT_ACCESS_TTL_SECONDS,
      );
      setRefreshCookie(res, newRawRefresh, cfg.REFRESH_TOKEN_TTL_DAYS, cfg.COOKIE_SECURE);
      res.json({ accessToken, expiresIn: cfg.JWT_ACCESS_TTL_SECONDS, user: userDto });
    } catch (err) {
      next(err);
    }
  });

  router.post('/logout', async (req, res, next) => {
    try {
      const rawCookie = req.cookies?.[REFRESH_COOKIE_NAME];
      if (typeof rawCookie === 'string' && rawCookie.length >= 16) {
        const tokenHash = sha256Hex(rawCookie);
        if (await usePostgres()) {
          const db = getDb();
          await db
            .update(refreshTokens)
            .set({ revokedAt: new Date() })
            .where(eq(refreshTokens.tokenHash, tokenHash));
        } else {
          localRevokeRefreshByHash(tokenHash);
        }
      }
      res.clearCookie(REFRESH_COOKIE_NAME, { path: '/api/v1/auth' });
      res.status(204).send();
    } catch (err) {
      next(err);
    }
  });

  router.get('/me', requireAuth, async (req, res, next) => {
    try {
      if (await usePostgres()) {
        const db = getDb();
        const [user] = await db.select().from(users).where(eq(users.id, req.user!.sub));
        if (!user) throw Errors.notFound('User not found');
        res.json({ user: toAuthUserDto(user) });
      } else {
        const user = localFindUserById(req.user!.sub);
        if (!user) throw Errors.notFound('User not found');
        res.json({ user: localToAuthUserDto(user) });
      }
    } catch (err) {
      next(err);
    }
  });

  router.patch('/profile', requireAuth, async (req, res, next) => {
    try {
      const fullName = typeof req.body?.fullName === 'string' ? req.body.fullName.trim() : '';
      const phone = typeof req.body?.phone === 'string' ? req.body.phone.trim() : null;
      if (fullName.length < 2) throw Errors.badRequest('Full name must be at least 2 characters');

      if (await usePostgres()) {
        const db = getDb();
        const [updated] = await db
          .update(users)
          .set({ fullName, phone, updatedAt: new Date() })
          .where(eq(users.id, req.user!.sub))
          .returning();
        if (!updated) throw Errors.notFound('User not found');
        res.json({ user: toAuthUserDto(updated) });
      } else {
        const updated = localUpdateProfile(req.user!.sub, fullName, phone);
        if (!updated) throw Errors.notFound('User not found');
        res.json({ user: localToAuthUserDto(updated) });
      }
    } catch (err) {
      next(err);
    }
  });

  router.post('/change-password', requireAuth, async (req, res, next) => {
    try {
      const currentPassword = String(req.body?.currentPassword ?? '');
      const newPassword = String(req.body?.newPassword ?? '');
      if (newPassword.length < 8) {
        throw Errors.badRequest('New password must be at least 8 characters');
      }

      if (await usePostgres()) {
        const db = getDb();
        const [user] = await db.select().from(users).where(eq(users.id, req.user!.sub));
        if (!user) throw Errors.notFound('User not found');
        const valid = await verifyPassword(currentPassword, user.passwordHash);
        if (!valid) throw Errors.unauthorized('Current password is incorrect', 'INVALID_CREDENTIALS');
        const passwordHash = await hashPassword(newPassword);
        await db.transaction(async (tx) => {
          await tx.update(users).set({ passwordHash, updatedAt: new Date() }).where(eq(users.id, user.id));
          await tx
            .update(refreshTokens)
            .set({ revokedAt: new Date() })
            .where(eq(refreshTokens.userId, user.id));
        });
      } else {
        const user = localFindUserById(req.user!.sub);
        if (!user) throw Errors.notFound('User not found');
        const valid = await verifyPassword(currentPassword, user.passwordHash);
        if (!valid) throw Errors.unauthorized('Current password is incorrect', 'INVALID_CREDENTIALS');
        const passwordHash = await hashPassword(newPassword);
        localUpdatePassword(user.id, passwordHash);
      }

      res.json({ message: 'Password updated. Please sign in again on other devices.' });
    } catch (err) {
      next(err);
    }
  });

  return router;
}
