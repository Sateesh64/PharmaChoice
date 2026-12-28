import path from 'node:path';
import { fileURLToPath } from 'node:url';
import mysql, { type Connection, type RowDataPacket } from 'mysql2/promise';
import { connectionOptions } from '../../src/config/database.js';

const backendFolder = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
export const migrationsFolder = path.join(backendFolder, 'migrations');
export const seedsFolder = path.join(backendFolder, 'seeds');

export const openConnection = (): Promise<Connection> => mysql.createConnection({ ...connectionOptions, multipleStatements: true });

/** Removes every table, but only from a database whose name ends in _test. */
export async function emptyTestDatabase(connection: Connection): Promise<void> {
  const [current] = await connection.query<RowDataPacket[]>('SELECT DATABASE() AS name');
  if (!String(current[0]?.name).endsWith('_test')) throw new Error('Refusing to empty a database that is not for tests');
  const [tables] = await connection.query<RowDataPacket[]>(
    "SELECT table_name AS name FROM information_schema.tables WHERE table_schema = DATABASE() AND table_type = 'BASE TABLE'",
  );
  if (!tables.length) return;
  await connection.query('SET FOREIGN_KEY_CHECKS = 0');
  await connection.query(`DROP TABLE ${tables.map((table) => mysql.escapeId(table.name)).join(', ')}`);
  await connection.query('SET FOREIGN_KEY_CHECKS = 1');
}
