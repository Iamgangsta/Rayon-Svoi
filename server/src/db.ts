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
  let lockAcquired = false;
  let released = false;
  let failure: unknown;

  try {
    // Session-level lock serializes migrations across server instances.
    await c.query('SELECT pg_advisory_lock(727001)');
    lockAcquired = true;
    await c.query(SCHEMA_SQL);
  } catch (error) {
    failure = error;
    throw error;
  } finally {
    if (lockAcquired) {
      try {
        await c.query('SELECT pg_advisory_unlock(727001)');
      } catch (unlockError) {
        // If the session cannot release its lock, discard the connection.
        // PostgreSQL releases session locks when that connection closes.
        c.release(unlockError instanceof Error ? unlockError : new Error(String(unlockError)));
        released = true;
        if (failure === undefined) throw unlockError;
      }
    }

    if (!released) {
      // A failed lock acquisition may leave the connection in an unknown state.
      c.release(failure instanceof Error ? failure : undefined);
    }
  }
}
