import { z } from 'zod';

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  API_PORT: z.coerce.number().int().min(1).max(65535).default(4000),
  DATABASE_URL: z
    .string()
    .min(1)
    .default('postgresql://chargepilot:chargepilot@localhost:5432/chargepilot'),
  REDIS_URL: z.string().default('redis://localhost:6379'),
  REDIS_ENABLED: z
    .enum(['true', 'false'])
    .default('true')
    .transform((v) => v === 'true'),
  CORS_ORIGIN: z.string().default('http://localhost:5173'),
  LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent']).default('info'),
  JWT_ACCESS_SECRET: z
    .string()
    .min(16, 'JWT_ACCESS_SECRET must be at least 16 characters')
    .default('dev-only-insecure-secret-change-in-production-32ch'),
  JWT_ACCESS_TTL_SECONDS: z.coerce.number().int().min(60).max(86400).default(900),
  REFRESH_TOKEN_TTL_DAYS: z.coerce.number().int().min(1).max(90).default(30),
  COOKIE_SECURE: z
    .enum(['true', 'false'])
    .default('false')
    .transform((v) => v === 'true'),
  RATE_LIMIT_WINDOW_MS: z.coerce.number().int().min(1000).default(60_000),
  RATE_LIMIT_MAX_REQUESTS: z.coerce.number().int().min(10).default(120),
  OVERPASS_API_URL: z
    .string()
    .url()
    .default('https://overpass-api.de/api/interpreter'),
  OPEN_CHARGE_MAP_API_KEY: z.string().optional().default(''),
  OPEN_CHARGE_MAP_BASE_URL: z
    .string()
    .url()
    .default('https://api.openchargemap.io/v3'),
  EXTERNAL_STATION_CACHE_TTL_MS: z.coerce.number().int().min(10_000).default(600_000),
  OSRM_BASE_URL: z.string().url().default('https://router.project-osrm.org'),
  OPEN_METEO_BASE_URL: z.string().url().default('https://api.open-meteo.com'),
  MAPPLS_API_KEY: z.string().optional().default(''),
});

export type AppConfig = z.infer<typeof envSchema>;

let cachedConfig: AppConfig | null = null;

export function getConfig(overrides?: Partial<Record<keyof AppConfig, string>>): AppConfig {
  if (cachedConfig && !overrides) {
    return cachedConfig;
  }
  const merged = { ...process.env, ...overrides };
  const parsed = envSchema.safeParse(merged);
  if (!parsed.success) {
    const formatted = parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; ');
    throw new Error(`Invalid environment configuration: ${formatted}`);
  }
  if (
    parsed.data.NODE_ENV === 'production' &&
    parsed.data.JWT_ACCESS_SECRET.includes('dev-only-insecure-secret')
  ) {
    throw new Error('Production requires a strong JWT_ACCESS_SECRET environment variable');
  }
  if (!overrides) {
    cachedConfig = parsed.data;
  }
  return parsed.data;
}

export function resetConfigCache(): void {
  cachedConfig = null;
}
