import { describe, expect, it } from 'vitest';
import {
  generateOpaqueToken,
  hashPassword,
  sha256Hex,
  signAccessToken,
  verifyAccessToken,
  verifyPassword,
} from '../src/shared/crypto.js';

describe('auth crypto utilities', () => {
  it('hashes and verifies passwords with per-user salted scrypt', async () => {
    const h1 = await hashPassword('StrongPass!2026');
    const h2 = await hashPassword('StrongPass!2026');
    expect(h1).not.toBe(h2);
    expect(h1.startsWith('scrypt$')).toBe(true);
    expect(await verifyPassword('StrongPass!2026', h1)).toBe(true);
    expect(await verifyPassword('WrongPass!2026', h1)).toBe(false);
    expect(await verifyPassword('StrongPass!2026', 'malformed-hash')).toBe(false);
  });

  it('signs and verifies JWT access tokens with expected claims', async () => {
    const secret = 'unit-test-secret-key-at-least-32-chars!!';
    const token = await signAccessToken(
      { sub: 'user-123', email: 'driver@chargepilot.in', role: 'USER' },
      secret,
      300,
    );
    const decoded = await verifyAccessToken(token, secret);
    expect(decoded.sub).toBe('user-123');
    expect(decoded.email).toBe('driver@chargepilot.in');
    expect(decoded.role).toBe('USER');
    await expect(verifyAccessToken(token, 'different-wrong-secret-key-32-chars!!')).rejects.toThrow();
  });

  it('produces unique high-entropy opaque refresh tokens and deterministic SHA-256 digests', () => {
    const t1 = generateOpaqueToken();
    const t2 = generateOpaqueToken();
    expect(t1).not.toBe(t2);
    expect(t1.length).toBeGreaterThanOrEqual(48);
    expect(sha256Hex(t1)).toBe(sha256Hex(t1));
    expect(sha256Hex(t1)).not.toBe(sha256Hex(t2));
  });
});
