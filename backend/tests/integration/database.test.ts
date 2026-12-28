import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import type { Connection, RowDataPacket } from 'mysql2/promise';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createPool } from '../../src/config/database.js';
import { applyFolder } from '../../src/database/migrator.js';
import { withTransaction } from '../../src/utils/transaction.js';
import { emptyTestDatabase, migrationsFolder, openConnection, seedsFolder } from '../helpers/database.js';

let connection: Connection;
let folder: string;
const pool = createPool();

const one = async (sql: string) => (await connection.query<RowDataPacket[]>(sql))[0][0];

beforeAll(async () => {
  connection = await openConnection();
  folder = await mkdtemp(path.join(tmpdir(), 'migrations-'));
  await emptyTestDatabase(connection);
}, 60_000);

afterAll(async () => {
  await rm(folder, { recursive: true });
  await connection.end();
  await pool.end();
});

describe('migrations', () => {
  it('creates the approved tables and the starting data, once', async () => {
    expect(await applyFolder(connection, migrationsFolder, 'migration')).toEqual(['0001_initial_schema.sql', '0002_otp_challenges.sql', '0003_customer_module.sql', '0004_reservation_engine.sql', '0005_payment_module.sql', '0006_rider_module.sql', '0007_admin_module.sql', '0008_live_updates.sql']);
    expect(await applyFolder(connection, seedsFolder, 'seed')).toEqual(['0001_starting_data.sql', '0002_customer_demo.sql', '0003_payment_settings.sql', '0004_admin_settings.sql']);
    expect(await applyFolder(connection, migrationsFolder, 'migration')).toEqual([]);
    expect(await applyFolder(connection, seedsFolder, 'seed')).toEqual([]);

    const tables = await one("SELECT COUNT(*) AS n FROM information_schema.tables WHERE table_schema = DATABASE() AND table_name <> 'schema_history'");
    expect(tables?.n).toBe(52); // the 48 of the design, order_stock_allocations, and app_events, push_devices and announcements
    expect((await one('SELECT COUNT(*) AS n FROM platform_settings'))?.n).toBe(23);
  }, 120_000);

  it('runs once when two servers start together', async () => {
    await writeFile(path.join(folder, '0001_a.sql'), 'CREATE TABLE zz_once (id INT PRIMARY KEY); INSERT INTO zz_once VALUES (1);');
    const second = await openConnection();
    const results = await Promise.all([applyFolder(connection, folder, 'migration'), applyFolder(second, folder, 'migration')]);
    await second.end();
    expect(results.flat()).toEqual(['0001_a.sql']);
  });

  it('refuses a file that was edited after it ran', async () => {
    await writeFile(path.join(folder, '0001_a.sql'), 'SELECT 2;');
    await expect(applyFolder(connection, folder, 'migration')).rejects.toThrow(/edited after it ran/);
    await rm(path.join(folder, '0001_a.sql'));
  });

  it('stops at a file that failed part-way until someone repairs it', async () => {
    await writeFile(path.join(folder, '0002_b.sql'), 'CREATE TABLE zz_half (id INT PRIMARY KEY); SELECT * FROM zz_missing;');
    await expect(applyFolder(connection, folder, 'migration')).rejects.toThrow(/zz_missing/);
    await expect(applyFolder(connection, folder, 'migration')).rejects.toThrow(/stopped part-way/);
  });
});

describe('connection and transactions', () => {
  it('uses UTC and keeps money as text', async () => {
    const [rows] = await pool.query<RowDataPacket[]>("SELECT @@session.time_zone AS zone, CAST('277.50' AS DECIMAL(12,2)) AS amount");
    expect(rows[0]).toEqual({ zone: '+00:00', amount: '277.50' });
  });

  it('saves everything or nothing', async () => {
    await expect(
      withTransaction(pool, async (tx) => {
        await tx.query('INSERT INTO zz_once VALUES (2)');
        throw new Error('stop');
      }),
    ).rejects.toThrow('stop');
    expect((await one('SELECT COUNT(*) AS n FROM zz_once'))?.n).toBe(1);
    await withTransaction(pool, (tx) => tx.query('INSERT INTO zz_once VALUES (2)'));
    expect((await one('SELECT COUNT(*) AS n FROM zz_once'))?.n).toBe(2);
  });

  it('tries again after a deadlock', async () => {
    let runs = 0;
    const move = (first: number, second: number) =>
      withTransaction(pool, async (tx) => {
        runs += 1;
        await tx.query('SELECT id FROM zz_once WHERE id = ? FOR UPDATE', [first]);
        await new Promise((resolve) => setTimeout(resolve, 100));
        await tx.query('SELECT id FROM zz_once WHERE id = ? FOR UPDATE', [second]);
      });
    await Promise.all([move(1, 2), move(2, 1)]);
    expect(runs).toBeGreaterThan(2);
  });
});
