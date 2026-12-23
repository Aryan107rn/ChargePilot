import { drizzle } from 'drizzle-orm/node-postgres';
import pg from 'pg';
import { getConfig } from '../config/env.js';
import * as schema from './schema.js';

const { Pool } = pg;

export type Database = ReturnType<typeof drizzle<typeof schema>>;

let poolInstance: pg.Pool | null = null;
let dbInstance: Database | null = null;

export function getPool(): pg.Pool {
  if (!poolInstance) {
    const cfg = getConfig();
    const isRemoteSsl =
      cfg.DATABASE_URL.includes('supabase.co') ||
      cfg.DATABASE_URL.includes('supabase.com') ||
      cfg.DATABASE_URL.includes('sslmode=require');
    const isServerless = Boolean(process.env.VERCEL);
    poolInstance = new Pool({
      connectionString: cfg.DATABASE_URL,
      max: isServerless ? 5 : 15,
      idleTimeoutMillis: 30_000,
      connectionTimeoutMillis: 8_000,
      ssl: isRemoteSsl ? { rejectUnauthorized: false } : undefined,
    });
  }
  return poolInstance;
}

export function getDb(): Database {
  if (!dbInstance) {
    dbInstance = drizzle(getPool(), { schema });
  }
  return dbInstance;
}

export async function closeDb(): Promise<void> {
  if (poolInstance) {
    await poolInstance.end();
    poolInstance = null;
    dbInstance = null;
  }
}

export async function checkDbHealth(): Promise<{ ok: boolean; postgisVersion?: string; error?: string }> {
  try {
    const pool = getPool();
    const result = await pool.query<{ version: string }>('SELECT PostGIS_Version() AS version');
    return { ok: true, postgisVersion: result.rows[0]?.version };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : 'Database unreachable' };
  }
}
