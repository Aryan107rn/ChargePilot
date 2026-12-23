import 'dotenv/config';
import { readdir, readFile } from 'node:fs/promises';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { closeDb, getPool } from './client.js';

const __dirname = dirname(fileURLToPath(import.meta.url));

async function migrate(): Promise<void> {
  const pool = getPool();
  const dir = resolve(__dirname, 'migrations');
  const files = (await readdir(dir)).filter((f) => f.endsWith('.sql')).sort();
  for (const file of files) {
    console.log(`Running migration ${file} ...`);
    const sql = await readFile(resolve(dir, file), 'utf8');
    await pool.query(sql);
  }
  console.log(`All ${files.length} migrations complete.`);
  await closeDb();
}

migrate().catch((err) => {
  console.error('Migration failed:', err);
  process.exit(1);
});
