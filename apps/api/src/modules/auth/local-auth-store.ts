import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { AuthUserDTO, UserRole } from '@chargepilot/shared';

const __dirname = dirname(fileURLToPath(import.meta.url));
const AUTH_STORE_PATH = resolve(__dirname, '../../../data/local-auth.json');

export interface LocalUserRecord {
  id: string;
  email: string;
  passwordHash: string;
  fullName: string;
  phone: string | null;
  role: UserRole;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface LocalRefreshRecord {
  id: string;
  userId: string;
  familyId: string;
  tokenHash: string;
  expiresAt: string;
  revokedAt: string | null;
  replacedById: string | null;
  userAgent: string | null;
}

interface StoreShape {
  users: LocalUserRecord[];
  refreshTokens: LocalRefreshRecord[];
}

function loadStore(): StoreShape {
  if (!existsSync(AUTH_STORE_PATH)) return { users: [], refreshTokens: [] };
  try {
    const parsed = JSON.parse(readFileSync(AUTH_STORE_PATH, 'utf8')) as Partial<StoreShape>;
    return {
      users: Array.isArray(parsed.users) ? parsed.users : [],
      refreshTokens: Array.isArray(parsed.refreshTokens) ? parsed.refreshTokens : [],
    };
  } catch {
    return { users: [], refreshTokens: [] };
  }
}

function saveStore(store: StoreShape): void {
  mkdirSync(dirname(AUTH_STORE_PATH), { recursive: true });
  writeFileSync(AUTH_STORE_PATH, JSON.stringify(store, null, 2), 'utf8');
}

export function localToAuthUserDto(u: LocalUserRecord): AuthUserDTO {
  return {
    id: u.id,
    email: u.email,
    fullName: u.fullName,
    phone: u.phone,
    role: u.role,
    createdAt: u.createdAt,
  };
}

export function localFindUserByEmail(email: string): LocalUserRecord | null {
  const store = loadStore();
  return store.users.find((u) => u.email === email.toLowerCase()) ?? null;
}

export function localFindUserById(id: string): LocalUserRecord | null {
  const store = loadStore();
  return store.users.find((u) => u.id === id) ?? null;
}

export function localCreateUser(input: {
  email: string;
  passwordHash: string;
  fullName: string;
  phone: string | null;
}): LocalUserRecord {
  const store = loadStore();
  const now = new Date().toISOString();
  const user: LocalUserRecord = {
    id: randomUUID(),
    email: input.email.toLowerCase(),
    passwordHash: input.passwordHash,
    fullName: input.fullName,
    phone: input.phone,
    role: 'USER',
    isActive: true,
    createdAt: now,
    updatedAt: now,
  };
  store.users.push(user);
  saveStore(store);
  return user;
}

export function localUpdateProfile(
  userId: string,
  fullName: string,
  phone: string | null,
): LocalUserRecord | null {
  const store = loadStore();
  const user = store.users.find((u) => u.id === userId);
  if (!user) return null;
  user.fullName = fullName;
  user.phone = phone;
  user.updatedAt = new Date().toISOString();
  saveStore(store);
  return user;
}

export function localUpdatePassword(userId: string, passwordHash: string): void {
  const store = loadStore();
  const user = store.users.find((u) => u.id === userId);
  if (!user) return;
  user.passwordHash = passwordHash;
  user.updatedAt = new Date().toISOString();
  const now = new Date().toISOString();
  for (const rt of store.refreshTokens) {
    if (rt.userId === userId && rt.revokedAt === null) {
      rt.revokedAt = now;
    }
  }
  saveStore(store);
}

export function localInsertRefreshToken(input: Omit<LocalRefreshRecord, 'id' | 'revokedAt' | 'replacedById'>): LocalRefreshRecord {
  const store = loadStore();
  const rec: LocalRefreshRecord = {
    ...input,
    id: randomUUID(),
    revokedAt: null,
    replacedById: null,
  };
  store.refreshTokens.push(rec);
  saveStore(store);
  return rec;
}

export function localFindRefreshToken(tokenHash: string): LocalRefreshRecord | null {
  const store = loadStore();
  return store.refreshTokens.find((rt) => rt.tokenHash === tokenHash) ?? null;
}

export function localRevokeRefreshFamily(familyId: string): void {
  const store = loadStore();
  const now = new Date().toISOString();
  for (const rt of store.refreshTokens) {
    if (rt.familyId === familyId && rt.revokedAt === null) rt.revokedAt = now;
  }
  saveStore(store);
}

export function localRevokeRefreshByHash(tokenHash: string): void {
  const store = loadStore();
  const rt = store.refreshTokens.find((r) => r.tokenHash === tokenHash);
  if (rt && rt.revokedAt === null) {
    rt.revokedAt = new Date().toISOString();
    saveStore(store);
  }
}

export function localRotateRefreshToken(
  oldId: string,
  nextInput: Omit<LocalRefreshRecord, 'id' | 'revokedAt' | 'replacedById'>,
): void {
  const store = loadStore();
  const nextRec: LocalRefreshRecord = {
    ...nextInput,
    id: randomUUID(),
    revokedAt: null,
    replacedById: null,
  };
  store.refreshTokens.push(nextRec);
  const old = store.refreshTokens.find((r) => r.id === oldId);
  if (old) {
    old.revokedAt = new Date().toISOString();
    old.replacedById = nextRec.id;
  }
  saveStore(store);
}
