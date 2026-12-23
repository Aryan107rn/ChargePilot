import { randomUUID } from 'node:crypto';
import type { Request, Response } from 'express';
import { getPool } from '../db/client.js';
import { Errors } from './errors.js';
import { getConfig } from '../config/env.js';

const developmentDocuments = new Map<string, unknown>();
let schemaReady: Promise<void> | undefined;

async function ready() {
  if (!schemaReady) {
    schemaReady = (async () => {
      const client = await getPool().connect();
      try {
        await client.query('BEGIN');
        await client.query('SELECT pg_advisory_xact_lock(742905183)');
        await client.query(`CREATE TABLE IF NOT EXISTS chargepilot_documents (
          owner_key TEXT NOT NULL, collection TEXT NOT NULL, document_id TEXT NOT NULL,
          document JSONB NOT NULL, updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
          PRIMARY KEY (owner_key, collection, document_id)
        ); ALTER TABLE chargepilot_documents ENABLE ROW LEVEL SECURITY;`);
        await client.query('COMMIT');
      } catch (error) {
        await client.query('ROLLBACK');
        throw error;
      } finally { client.release(); }
    })().catch((error) => { schemaReady = undefined; throw error; });
  }
  await schemaReady;
}

function useMemory() { return getConfig().NODE_ENV === 'test' || (!process.env.VERCEL && getConfig().DATABASE_URL.includes('localhost')); }
const prefix = (owner: string, collection: string) => owner + '/' + collection + '/';

export function historyOwner(req: Request, res: Response): string {
  if (req.user) return 'user:' + req.user.sub;
  if (req.header('authorization')) throw Errors.unauthorized('Your session expired. Please sign in again.', 'TOKEN_INVALID');
  let id = req.cookies?.cp_guest;
  if (typeof id !== 'string' || !/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(id)) {
    id = randomUUID();
    req.cookies = { ...req.cookies, cp_guest: id };
    res.cookie('cp_guest', id, { httpOnly: true, sameSite: 'lax', secure: Boolean(process.env.VERCEL) || getConfig().COOKIE_SECURE,
      path: '/', maxAge: 365 * 24 * 60 * 60 * 1000 });
  }
  return 'guest:' + id;
}

export async function listDocuments<T>(owner: string, collection: string): Promise<T[]> {
  if (useMemory()) return [...developmentDocuments].filter(([key]) => key.startsWith(prefix(owner, collection))).map(([, value]) => structuredClone(value) as T);
  await ready();
  const result = await getPool().query('SELECT document FROM chargepilot_documents WHERE owner_key=$1 AND collection=$2 ORDER BY updated_at DESC LIMIT 500', [owner, collection]);
  return result.rows.map((row) => row.document as T);
}

export async function putDocument<T>(owner: string, collection: string, id: string, value: T): Promise<void> {
  if (useMemory()) { developmentDocuments.set(prefix(owner, collection) + id, structuredClone(value)); return; }
  await ready();
  await getPool().query(`INSERT INTO chargepilot_documents (owner_key,collection,document_id,document)
    VALUES ($1,$2,$3,$4::jsonb) ON CONFLICT (owner_key,collection,document_id)
    DO UPDATE SET document=EXCLUDED.document,updated_at=NOW()`, [owner, collection, id, JSON.stringify(value)]);
}

export async function deleteDocument(owner: string, collection: string, id: string): Promise<boolean> {
  if (useMemory()) return developmentDocuments.delete(prefix(owner, collection) + id);
  await ready();
  const result = await getPool().query('DELETE FROM chargepilot_documents WHERE owner_key=$1 AND collection=$2 AND document_id=$3', [owner, collection, id]);
  return (result.rowCount ?? 0) > 0;
}
