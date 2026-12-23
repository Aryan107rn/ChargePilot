import { Redis } from 'ioredis';
import { getConfig } from '../config/env.js';

let redisClient: Redis | null = null;
let lastFailureAtMs = 0;
const RETRY_COOLDOWN_MS = 15_000;

export function getRedisClient(): Redis | null {
  const cfg = getConfig();
  if (!cfg.REDIS_ENABLED || !cfg.REDIS_URL) return null;

  if (redisClient) return redisClient;

  // Avoid spamming connection attempts when Redis isn't running locally
  if (Date.now() - lastFailureAtMs < RETRY_COOLDOWN_MS) {
    return null;
  }

  try {
    const client = new Redis(cfg.REDIS_URL, {
      lazyConnect: true,
      maxRetriesPerRequest: 1,
      enableOfflineQueue: false,
      connectTimeout: 2_000,
      retryStrategy: () => null, // manual cooldown above prevents noisy loops
    });

    client.on('error', () => {
      lastFailureAtMs = Date.now();
    });

    client.on('end', () => {
      if (redisClient === client) {
        redisClient = null;
      }
    });

    redisClient = client;
    return redisClient;
  } catch {
    lastFailureAtMs = Date.now();
    return null;
  }
}

export async function checkRedisHealth(): Promise<{ ok: boolean; latencyMs?: number }> {
  const client = getRedisClient();
  if (!client) return { ok: false };

  const start = Date.now();
  try {
    if (client.status === 'wait') {
      await client.connect();
    }
    const pong = await client.ping();
    return {
      ok: pong === 'PONG',
      latencyMs: Date.now() - start,
    };
  } catch {
    lastFailureAtMs = Date.now();
    try {
      client.disconnect();
    } catch {
      // ignore
    }
    redisClient = null;
    return { ok: false };
  }
}

export async function cacheGetJson<T>(key: string): Promise<T | null> {
  const client = getRedisClient();
  if (!client) return null;
  try {
    if (client.status === 'wait') await client.connect();
    const raw = await client.get(key);
    return raw ? (JSON.parse(raw) as T) : null;
  } catch {
    return null;
  }
}

export async function cacheSetJson(key: string, value: unknown, ttlSeconds = 300): Promise<boolean> {
  const client = getRedisClient();
  if (!client) return false;
  try {
    if (client.status === 'wait') await client.connect();
    await client.set(key, JSON.stringify(value), 'EX', Math.max(1, Math.round(ttlSeconds)));
    return true;
  } catch {
    return false;
  }
}

export async function cacheDel(key: string): Promise<void> {
  const client = getRedisClient();
  if (!client) return;
  try {
    if (client.status === 'wait') await client.connect();
    await client.del(key);
  } catch {
    // ignore cache eviction errors
  }
}

export async function closeRedis(): Promise<void> {
  if (!redisClient) return;
  try {
    await redisClient.quit();
  } catch {
    redisClient.disconnect();
  } finally {
    redisClient = null;
  }
}
