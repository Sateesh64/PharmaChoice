import { createHash } from 'node:crypto';
import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import type { Connection, RowDataPacket } from 'mysql2/promise';

export type RunKind = 'migration' | 'seed';

/**
 * Applies the .sql files in a folder that have not run yet, in name order, and remembers each one.
 * A file that already ran must not be edited: add a new file instead. The checksum catches a changed one.
 * The connection must allow several statements in one query.
 */
export async function applyFolder(connection: Connection, folder: string, kind: RunKind): Promise<string[]> {
  await connection.query(`
    CREATE TABLE IF NOT EXISTS schema_history (
      kind       ENUM('migration','seed') NOT NULL,
      name       VARCHAR(190) NOT NULL,
      checksum   CHAR(64) NOT NULL,
      status     ENUM('started','done') NOT NULL,
      applied_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
      PRIMARY KEY (kind, name)
    ) ENGINE=InnoDB`);

  // Two servers starting together must not run the same file.
  const [locks] = await connection.query<RowDataPacket[]>("SELECT GET_LOCK(CONCAT(DATABASE(), '.migrate'), 30) AS locked");
  if (locks[0]?.locked !== 1) throw new Error('Another migration is still running');

  try {
    const [rows] = await connection.query<RowDataPacket[]>('SELECT name, checksum, status FROM schema_history WHERE kind = ?', [kind]);
    const history = new Map(rows.map((row) => [row.name as string, row]));
    const files = (await readdir(folder)).filter((name) => name.endsWith('.sql')).sort();
    const applied: string[] = [];

    for (const name of files) {
      const sql = await readFile(path.join(folder, name), 'utf8');
      const checksum = createHash('sha256').update(sql.replaceAll('\r\n', '\n')).digest('hex');
      const earlier = history.get(name);
      if (earlier?.status === 'started') {
        // MySQL cannot undo CREATE TABLE, so a half-finished file needs a person to look at it.
        throw new Error(`${name} stopped part-way last time. Repair or recreate the database, then remove its row from schema_history`);
      }
      if (earlier) {
        if (earlier.checksum !== checksum) throw new Error(`${name} was edited after it ran. Restore it and add a new file`);
        continue;
      }
      await connection.query("INSERT INTO schema_history (kind, name, checksum, status) VALUES (?, ?, ?, 'started')", [kind, name, checksum]);
      await connection.query(sql);
      await connection.query("UPDATE schema_history SET status = 'done' WHERE kind = ? AND name = ?", [kind, name]);
      applied.push(name);
    }
    return applied;
  } finally {
    await connection.query("SELECT RELEASE_LOCK(CONCAT(DATABASE(), '.migrate'))");
  }
}
