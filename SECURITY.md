# Security & Hardening Notes

## Implemented Controls
- **Password hashing:** Per-user random 16-byte salted `scrypt` (`N=16384, r=8, p=1`) with constant-time comparison (`timingSafeEqual`).
- **Auth tokens:** Short-lived HS256 JWT access tokens (`jose`, default 15 min) + opaque SHA-256 hashed refresh tokens in `HttpOnly; SameSite=Lax` cookies with **family-based rotation and reuse detection**.
- **Production guard:** API refuses to boot with the development placeholder `JWT_ACCESS_SECRET` when `NODE_ENV=production`.
- **Input validation:** Strict Zod schemas on every REST endpoint across body and query params.
- **SQL injection defense:** Parameterized Drizzle ORM queries everywhere.
- **HTTP hardening:** Helmet security headers, strict CORS origin allowlist, API + auth rate limiting, request ID correlation, structured Pino log redaction (`authorization`, `cookie`, `password`, `token`).
- **Live journey integrity:** Monotonic `seq_no` + `clientEventId` idempotency prevents duplicate or out-of-order GPS events from corrupting trip state.
- **Secrets management:** All API keys (`OPEN_CHARGE_MAP_API_KEY`, `MAPPLS_API_KEY`, `JWT_ACCESS_SECRET`, `DATABASE_URL`) are strictly environment-driven.

## Pre-Production Checklist
1. Upgrade `drizzle-orm` to `>=0.45.4` (addresses GHSA-gpj5-g38j-94v9) and `vitest` to `5.x` (dev-only advisories) after verifying migration compatibility.
2. Enable `COOKIE_SECURE=true` behind TLS termination.
3. Configure automated daily `pg_dump` backups for PostgreSQL/PostGIS.
4. Set up external error monitoring (e.g., Sentry) and uptime alerts on `/api/v1/health`.
5. Keep OCPI credentials inside a secrets manager once CPO roaming partnerships are onboarded.
