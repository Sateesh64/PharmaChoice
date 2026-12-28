import type { Pool, PoolConnection } from 'mysql2/promise';
import { transactionEnded } from './afterCommit.js';

const DEADLOCK = 'ER_LOCK_DEADLOCK';

/**
 * Runs work inside one transaction: all of it is saved, or none of it.
 * MySQL can cancel a transaction to resolve a deadlock. That is safe to repeat, so it is tried up to three times.
 * The work must therefore change only the database. Save an event (event.repository) to
 * tell people about it, or send messages after this returns.
 */
export async function withTransaction<T>(pool: Pool, work: (connection: PoolConnection) => Promise<T>): Promise<T> {
  for (let attempt = 1; ; attempt += 1) {
    const connection = await pool.getConnection();
    let reusable = true;
    try {
      await connection.beginTransaction();
      const result = await work(connection);
      await connection.commit();
      transactionEnded(connection, 'committed');
      return result;
    } catch (error) {
      transactionEnded(connection, 'rolled back');
      // If the rollback fails too, the connection is in an unknown state and must not go back to the pool.
      await connection.rollback().catch(() => {
        reusable = false;
      });
      if ((error as { code?: string }).code !== DEADLOCK || attempt === 3) throw error;
    } finally {
      if (reusable) connection.release();
      else connection.destroy();
    }
  }
}
