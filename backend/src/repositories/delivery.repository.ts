import type { ResultSetHeader, RowDataPacket } from 'mysql2/promise';
import type { Queryable } from '../types/dependencies.js';
import type { Point } from '../utils/geo.js';

// ---------------------------------------------------------------- The visit to the pharmacy

export async function insertVisit(db: Queryable, assignmentId: number, pharmacyId: number): Promise<void> {
  await db.execute('INSERT INTO pharmacy_visits (assignment_id, pharmacy_id) VALUES (?, ?)', [assignmentId, pharmacyId]);
}

/** By a scan, or by an administrator when the camera or the GPS does not work. */
export async function verifyVisit(
  db: Queryable,
  assignmentId: number,
  proof: { qrCodeId: number; distanceMeters: number } | { adminId: number },
): Promise<void> {
  const [qrCodeId, distance, adminId] = 'adminId' in proof ? [null, null, proof.adminId] : [proof.qrCodeId, proof.distanceMeters, null];
  await changeOne(db, 'UPDATE pharmacy_visits SET verified_at = NOW(3), qr_code_id = ?, distance_meters = ?, overridden_by = ? WHERE assignment_id = ? AND verified_at IS NULL', [
    qrCodeId,
    distance,
    adminId,
    assignmentId,
  ]);
}

export const saveHandover = (db: Queryable, assignmentId: number, userId: number) =>
  changeOne(db, 'UPDATE pharmacy_visits SET handed_over_by = ?, handed_over_at = NOW(3) WHERE assignment_id = ? AND verified_at IS NOT NULL AND handed_over_at IS NULL', [
    userId,
    assignmentId,
  ]);

export const saveCollection = (db: Queryable, assignmentId: number) =>
  changeOne(db, 'UPDATE pharmacy_visits SET collected_at = NOW(3) WHERE assignment_id = ? AND handed_over_at IS NOT NULL AND collected_at IS NULL', [assignmentId]);

async function changeOne(db: Queryable, sql: string, values: (string | number | null)[]): Promise<void> {
  const [result] = await db.execute<ResultSetHeader>(sql, values);
  if (result.affectedRows !== 1) throw new Error('This step of the collection was already done, or an earlier one is missing');
}

// ---------------------------------------------------------------- The code that proves the delivery

export interface DeliveryCode {
  codeEncrypted: Buffer;
  attemptsLeft: number;
  expiresAt: Date;
  isExpired: boolean;
  verifiedAt: Date | null;
}

export async function insertCode(db: Queryable, requestId: number, codeEncrypted: Buffer, hours: number): Promise<void> {
  await db.execute('INSERT INTO delivery_verifications (request_id, otp_encrypted, expires_at) VALUES (?, ?, NOW(3) + INTERVAL ? HOUR)', [requestId, codeEncrypted, hours]);
}

/** Locked, so that many guesses at the same moment are counted one by one. */
export async function lockCode(db: Queryable, requestId: number): Promise<DeliveryCode | undefined> {
  const [rows] = await db.execute<RowDataPacket[]>('SELECT *, (expires_at <= NOW(3)) AS is_expired FROM delivery_verifications WHERE request_id = ? FOR UPDATE', [requestId]);
  const row = rows[0];
  if (!row) return undefined;
  return {
    codeEncrypted: row.otp_encrypted,
    attemptsLeft: row.max_attempts - row.attempts,
    expiresAt: row.expires_at,
    isExpired: row.is_expired === 1,
    verifiedAt: row.verified_at,
  };
}

/** A new code after the old one ran out. The wrong tries still count, so waiting does not give a guesser more of them. */
export async function renewCode(db: Queryable, requestId: number, codeEncrypted: Buffer, hours: number): Promise<void> {
  await db.execute('UPDATE delivery_verifications SET otp_encrypted = ?, expires_at = NOW(3) + INTERVAL ? HOUR WHERE request_id = ? AND verified_at IS NULL', [
    codeEncrypted,
    hours,
    requestId,
  ]);
}

export async function countWrongCode(db: Queryable, requestId: number): Promise<void> {
  await db.execute('UPDATE delivery_verifications SET attempts = attempts + 1 WHERE request_id = ?', [requestId]);
}

export async function saveDelivery(
  db: Queryable,
  requestId: number,
  proof: { method: 'otp' | 'admin_override'; userId: number; place: Point | null; proofFileId: number | null },
): Promise<void> {
  await changeOne(
    db,
    `UPDATE delivery_verifications SET verified_at = NOW(3), verified_by = ?, method = ?, latitude = ?, longitude = ?, proof_file_id = ?
      WHERE request_id = ? AND verified_at IS NULL`,
    [proof.userId, proof.method, proof.place?.latitude ?? null, proof.place?.longitude ?? null, proof.proofFileId, requestId],
  );
  await db.execute('UPDATE medicine_requests SET delivered_at = NOW(3) WHERE id = ?', [requestId]);
}

// ---------------------------------------------------------------- The trail of a delivery

export interface TrailPoint extends Point {
  accuracyMeters: number | null;
  at: Date;
}

/** Keeps the point only if the last one of this delivery is old enough. */
export async function insertTrailPoint(db: Queryable, riderId: number, assignmentId: number, point: TrailPoint, everySeconds: number): Promise<void> {
  await db.execute(
    `INSERT INTO rider_locations (rider_id, assignment_id, latitude, longitude, accuracy_meters, recorded_at)
     SELECT ?, ?, ?, ?, ?, ? FROM DUAL WHERE NOT EXISTS (
       SELECT 1 FROM rider_locations l WHERE l.assignment_id = ? AND l.recorded_at > ? - INTERVAL ? SECOND)`,
    [riderId, assignmentId, point.latitude, point.longitude, point.accuracyMeters, point.at, assignmentId, point.at, everySeconds],
  );
}

export async function findLastTrailPoint(db: Queryable, assignmentId: number): Promise<TrailPoint | undefined> {
  const [rows] = await db.execute<RowDataPacket[]>('SELECT * FROM rider_locations WHERE assignment_id = ? ORDER BY recorded_at DESC LIMIT 1', [assignmentId]);
  const row = rows[0];
  return row ? { latitude: Number(row.latitude), longitude: Number(row.longitude), accuracyMeters: row.accuracy_meters, at: row.recorded_at } : undefined;
}

export async function deleteOldTrails(db: Queryable, olderThanDays: number, limit: number): Promise<number> {
  const [result] = await db.query<ResultSetHeader>('DELETE FROM rider_locations WHERE recorded_at < NOW(3) - INTERVAL ? DAY LIMIT ?', [olderThanDays, limit]);
  return result.affectedRows;
}
