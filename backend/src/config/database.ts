import mysql, { type Pool, type PoolOptions } from 'mysql2/promise';
import { env } from './env.js';

/** Shared by the API pool and the migration tool, so both read and write values the same way. */
export const connectionOptions = {
  host: env.DB_HOST,
  port: env.DB_PORT,
  user: env.DB_USER,
  password: env.DB_PASSWORD,
  database: env.DB_NAME,
  charset: 'utf8mb4',
  timezone: 'Z', // times are stored in UTC
  decimalNumbers: false, // money stays as text such as "277.50", so no rounding happens
  supportBigNumbers: true,
  ...(env.DB_SSL ? { ssl: { rejectUnauthorized: true } } : {}),
} satisfies PoolOptions;

export function createPool(): Pool {
  const pool = mysql.createPool({
    ...connectionOptions,
    connectionLimit: env.DB_POOL_SIZE,
    connectTimeout: 5_000,
    enableKeepAlive: true,
  });
  // The connection option above only tells the driver how to read times. This makes NOW() answer in UTC too.
  pool.pool.on('connection', (connection) => {
    connection.query("SET time_zone = '+00:00'");
  });
  return pool;
}
