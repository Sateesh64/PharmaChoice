import type { ResultSetHeader, RowDataPacket } from 'mysql2/promise';
import { authPolicy } from '../config/authPolicy.js';
import type { CodePurpose } from '../types/auth.js';
import type { Queryable } from '../types/dependencies.js';
import type { Contact } from '../utils/contact.js';

export interface Challenge {
  id: number;
  userId: number | null;
  contact: Contact;
  purpose: CodePurpose;
  codeHash: string;
  attemptsLeft: number;
  isUsed: boolean;
  isExpired: boolean;
}

export interface NewChallenge {
  publicId: string;
  userId: number | null;
  contact: Contact;
  purpose: CodePurpose;
  codeHash: string;
  ip: string;
}

/** Only the newest code works, so earlier ones for the same contact and purpose are closed first. */
export async function insertChallenge(db: Queryable, challenge: NewChallenge): Promise<void> {
  const { contact, purpose } = challenge;
  await db.execute('UPDATE otp_requests SET consumed_at = NOW(3) WHERE destination = ? AND purpose = ? AND consumed_at IS NULL', [
    contact.value,
    purpose,
  ]);
  await db.execute(
    `INSERT INTO otp_requests (public_id, user_id, destination, channel, purpose, code_hash, max_attempts, expires_at, request_ip)
     VALUES (?, ?, ?, ?, ?, ?, ?, NOW(3) + INTERVAL ? MINUTE, ?)`,
    [
      challenge.publicId,
      challenge.userId,
      contact.value,
      contact.channel,
      purpose,
      challenge.codeHash,
      authPolicy.code.maxAttempts,
      authPolicy.code.lifeMinutes,
      challenge.ip,
    ],
  );
}

export async function lockChallenge(db: Queryable, publicId: string): Promise<Challenge | undefined> {
  const [rows] = await db.execute<RowDataPacket[]>(
    `SELECT id, user_id, channel, destination, purpose, code_hash, max_attempts - attempts AS attempts_left,
            consumed_at IS NOT NULL AS is_used, expires_at <= NOW(3) AS is_expired
       FROM otp_requests WHERE public_id = ? FOR UPDATE`,
    [publicId],
  );
  const row = rows[0];
  if (!row) return undefined;
  return {
    id: row.id,
    userId: row.user_id,
    contact: { channel: row.channel, value: row.destination },
    purpose: row.purpose,
    codeHash: row.code_hash,
    attemptsLeft: Number(row.attempts_left),
    isUsed: row.is_used === 1,
    isExpired: row.is_expired === 1,
  };
}

export async function countWrongCode(db: Queryable, id: number): Promise<void> {
  await db.execute('UPDATE otp_requests SET attempts = attempts + 1 WHERE id = ?', [id]);
}

export async function useChallenge(db: Queryable, id: number): Promise<void> {
  await db.execute('UPDATE otp_requests SET consumed_at = NOW(3) WHERE id = ?', [id]);
}

export async function deleteOldChallenges(db: Queryable, olderThanHours: number, limit: number): Promise<number> {
  const [result] = await db.query<ResultSetHeader>('DELETE FROM otp_requests WHERE expires_at < NOW(3) - INTERVAL ? HOUR LIMIT ?', [olderThanHours, limit]);
  return result.affectedRows;
}
