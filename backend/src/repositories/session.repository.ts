import type { ResultSetHeader, RowDataPacket } from 'mysql2/promise';
import { authPolicy } from '../config/authPolicy.js';
import type { Client } from '../types/auth.js';
import type { Queryable } from '../types/dependencies.js';
import { recordEvent } from './event.repository.js';

export interface StoredSession {
  id: number;
  userId: number;
  sessionId: string;
  isClosed: boolean;
  isReplaced: boolean;
  /** Replaced only a moment ago, which happens when two tabs refresh together or a reply is lost. */
  isWithinGrace: boolean;
}

export async function insertSession(db: Queryable, userId: number, sessionId: string, tokenHash: string, client: Client): Promise<void> {
  await db.execute(
    `INSERT INTO user_sessions (user_id, family_id, refresh_token_hash, user_agent, ip_address, expires_at)
     VALUES (?, ?, ?, ?, ?, NOW(3) + INTERVAL ? DAY)`,
    [userId, sessionId, tokenHash, client.userAgent.slice(0, 300), client.ip, authPolicy.refreshTokenDays],
  );
}

export async function lockSessionByToken(db: Queryable, tokenHash: string): Promise<StoredSession | undefined> {
  const [rows] = await db.execute<RowDataPacket[]>(
    `SELECT id, user_id, family_id, (revoked_at IS NOT NULL OR expires_at <= NOW(3)) AS is_closed, rotated_at IS NOT NULL AS is_replaced,
            COALESCE(rotated_at > NOW(3) - INTERVAL ? SECOND, 0) AS is_within_grace
       FROM user_sessions WHERE refresh_token_hash = ? FOR UPDATE`,
    [authPolicy.refreshReuseGraceSeconds, tokenHash],
  );
  const row = rows[0];
  if (!row) return undefined;
  return {
    id: row.id,
    userId: row.user_id,
    sessionId: row.family_id,
    isClosed: row.is_closed === 1,
    isReplaced: row.is_replaced === 1,
    isWithinGrace: row.is_within_grace === 1,
  };
}

export async function markReplaced(db: Queryable, id: number): Promise<void> {
  await db.execute('UPDATE user_sessions SET rotated_at = NOW(3) WHERE id = ? AND rotated_at IS NULL', [id]);
}

/** Closes one signed-in device: every token that came from the same sign-in. */
export async function closeSession(db: Queryable, userId: number, sessionId: string): Promise<boolean> {
  const [result] = await db.execute<ResultSetHeader>(
    'UPDATE user_sessions SET revoked_at = NOW(3) WHERE user_id = ? AND family_id = ? AND revoked_at IS NULL',
    [userId, sessionId],
  );
  if (result.affectedRows > 0) await recordEvent(db, { type: 'session.closed', userId, sessionId });
  return result.affectedRows > 0;
}

export async function closeAllSessions(db: Queryable, userId: number, exceptSessionId = ''): Promise<void> {
  await db.execute('UPDATE user_sessions SET revoked_at = NOW(3) WHERE user_id = ? AND family_id <> ? AND revoked_at IS NULL', [
    userId,
    exceptSessionId,
  ]);
  await recordEvent(db, { type: 'session.closed', userId, exceptSessionId });
}

export interface Device {
  id: string;
  userAgent: string | null;
  ipAddress: string | null;
  createdAt: Date;
  lastActiveAt: Date;
}

export async function listDevices(db: Queryable, userId: number): Promise<Device[]> {
  const [rows] = await db.execute<RowDataPacket[]>(
    `SELECT family_id AS id, MAX(user_agent) AS userAgent, MAX(ip_address) AS ipAddress,
            MIN(created_at) AS createdAt, MAX(created_at) AS lastActiveAt
       FROM user_sessions WHERE user_id = ? AND revoked_at IS NULL
      GROUP BY family_id HAVING MAX(expires_at) > NOW(3)
      ORDER BY lastActiveAt DESC`,
    [userId],
  );
  return rows as unknown as Device[];
}

/** A replaced token is kept until it would have expired, because using it again is a sign of theft. */
export async function deleteOldSessions(db: Queryable, olderThanDays: number, limit: number): Promise<number> {
  const [result] = await db.query<ResultSetHeader>('DELETE FROM user_sessions WHERE expires_at < NOW(3) - INTERVAL ? DAY LIMIT ?', [olderThanDays, limit]);
  return result.affectedRows;
}
