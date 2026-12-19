import { Pool } from 'pg';

/**
 * Ensures docker-compose / CI can apply every migration in order.
 * Run: DATABASE_URL=... npx ts-node apps/api/db/migrate.ts
 */
import { readdirSync, readFileSync } from 'fs';
import { join } from 'path';

async function main() {
  const pool = new Pool({ connectionString: process.env.DATABASE_URL });
  await pool.query(`CREATE TABLE IF NOT EXISTS schema_migrations (name TEXT PRIMARY KEY, applied_at TIMESTAMPTZ NOT NULL DEFAULT now())`);
  const files = readdirSync(__dirname).filter((f) => /^\d+_.*\.sql$/.test(f)).sort();
  for (const f of files) {
    const done = await pool.query(`SELECT 1 FROM schema_migrations WHERE name=$1`, [f]);
    if (done.rowCount) continue;
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      await client.query(readFileSync(join(__dirname, f), 'utf8'));
      await client.query(`INSERT INTO schema_migrations (name) VALUES ($1)`, [f]);
      await client.query('COMMIT');
      console.log('applied', f);
    } catch (e) { await client.query('ROLLBACK'); throw e; } finally { client.release(); }
  }
  await pool.end();
}
main().catch((e) => { console.error(e); process.exit(1); });
