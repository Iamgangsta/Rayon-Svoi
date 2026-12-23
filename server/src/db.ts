import pg from 'pg';
import { env } from './env';
import { SCHEMA_SQL } from './schema';

export const pool = new pg.Pool({ connectionString: env.DATABASE_URL, max: 10 });
export type Db = pg.PoolClient;

export async function tx<T>(fn: (c: Db) => Promise<T>): Promise<T> {
  const c = await pool.connect();
  try {
    await c.query('BEGIN');
    const res = await fn(c);
    await c.query('COMMIT');
    return res;
  } catch (e) {
    await c.query('ROLLBACK').catch(() => {});
    throw e;
  } finally {
    c.release();
  }
}

export async function migrate() {
  const c = await pool.connect();
  try {
    // advisory lock — чтобы два инстанса не мигрировали одновременно
    await c.query('SELECT pg_advisory_lock(727001)');
    await c.query(SCHEMA_SQL);
    await c.query('SELECT pg_advisory_unlock(727001)');
  } finally {
    c.release();
  }
}
