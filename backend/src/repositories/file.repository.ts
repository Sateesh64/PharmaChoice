import type { ResultSetHeader, RowDataPacket } from 'mysql2/promise';
import { filePolicy, type FilePurpose } from '../config/filePolicy.js';
import type { Queryable } from '../types/dependencies.js';

export interface StoredFile {
  id: number;
  publicId: string;
  uploadedBy: number;
  purpose: string;
  storageKey: string;
  mimeType: string;
  sizeBytes: number;
  status: 'pending' | 'ready' | 'rejected';
}

const toFile = (row: RowDataPacket): StoredFile => ({
  id: row.id,
  publicId: row.public_id,
  uploadedBy: row.uploaded_by,
  purpose: row.purpose,
  storageKey: row.storage_key,
  mimeType: row.mime_type,
  sizeBytes: row.size_bytes,
  status: row.status,
});

export async function insertFile(
  db: Queryable,
  file: { publicId: string; uploadedBy: number; purpose: FilePurpose; storageKey: string; mimeType: string; sizeBytes: number },
): Promise<void> {
  await db.execute('INSERT INTO files (public_id, uploaded_by, purpose, storage_key, mime_type, size_bytes) VALUES (?, ?, ?, ?, ?, ?)', [
    file.publicId,
    file.uploadedBy,
    file.purpose,
    file.storageKey,
    file.mimeType,
    file.sizeBytes,
  ]);
}

/** A file that this server made itself, so there is nothing to check. */
export async function insertBillFile(db: Queryable, file: { publicId: string; uploadedBy: number; storageKey: string; sizeBytes: number }): Promise<number> {
  const [result] = await db.execute<ResultSetHeader>(
    "INSERT INTO files (public_id, uploaded_by, purpose, storage_key, mime_type, size_bytes, status) VALUES (?, ?, 'bill', ?, 'application/pdf', ?, 'ready')",
    [file.publicId, file.uploadedBy, file.storageKey, file.sizeBytes],
  );
  return result.insertId;
}

export async function isBillOfCustomer(db: Queryable, fileId: number, customerId: number): Promise<boolean> {
  const [rows] = await db.execute<RowDataPacket[]>(
    'SELECT 1 FROM purchase_bills b JOIN medicine_requests r ON r.id = b.request_id WHERE b.file_id = ? AND r.customer_id = ?',
    [fileId, customerId],
  );
  return rows.length > 0;
}

/** A file that an administrator sent to the person who complained. */
export async function isFileForComplainer(db: Queryable, fileId: number, userId: number): Promise<boolean> {
  const [rows] = await db.execute<RowDataPacket[]>(
    'SELECT 1 FROM complaint_messages m JOIN complaints c ON c.id = m.complaint_id WHERE m.file_id = ? AND m.is_internal = 0 AND c.raised_by = ?',
    [fileId, userId],
  );
  return rows.length > 0;
}

export async function findFile(db: Queryable, publicId: string): Promise<StoredFile | undefined> {
  const [rows] = await db.execute<RowDataPacket[]>('SELECT * FROM files WHERE public_id = ?', [publicId]);
  return rows[0] ? toFile(rows[0]) : undefined;
}

/** True while the pharmacy of this person holds the order that the file belongs to. */
export async function isFileOfHeldRequest(db: Queryable, fileId: number, ownerUserId: number): Promise<boolean> {
  const [rows] = await db.execute<RowDataPacket[]>(
    `SELECT 1 FROM pharmacy_request_reservations v JOIN pharmacies p ON p.id = v.pharmacy_id
      WHERE p.owner_user_id = ? AND p.verification_status = 'approved'
        AND ((v.status = 'converted' AND v.closed_at IS NULL) OR (v.status = 'active' AND v.expires_at > NOW(3)))
        AND (EXISTS (SELECT 1 FROM medicine_prescriptions m WHERE m.request_id = v.request_id AND m.file_id = ?)
          OR EXISTS (SELECT 1 FROM medicine_request_items i WHERE i.request_id = v.request_id AND i.reference_file_id = ?)) LIMIT 1`,
    [ownerUserId, fileId, fileId],
  );
  return rows.length > 0;
}

/** Records the result of the check, once. Returns false if another request was faster. */
export async function finishFile(db: Queryable, id: number, status: 'ready' | 'rejected', storageKey: string): Promise<boolean> {
  const [result] = await db.execute<ResultSetHeader>("UPDATE files SET status = ?, storage_key = ? WHERE id = ? AND status = 'pending'", [
    status,
    storageKey,
    id,
  ]);
  return result.affectedRows === 1;
}

const UNUSED = `NOT EXISTS (SELECT 1 FROM medicine_prescriptions p WHERE p.file_id = f.id)
  AND NOT EXISTS (SELECT 1 FROM medicine_request_items i WHERE i.reference_file_id = f.id)
  AND NOT EXISTS (SELECT 1 FROM pharmacy_documents d WHERE d.file_id = f.id)
  AND NOT EXISTS (SELECT 1 FROM rider_documents r WHERE r.file_id = f.id)
  AND NOT EXISTS (SELECT 1 FROM delivery_verifications v WHERE v.proof_file_id = f.id)
  AND NOT EXISTS (SELECT 1 FROM complaint_messages c WHERE c.file_id = f.id)
  AND NOT EXISTS (SELECT 1 FROM chat_messages h WHERE h.file_id = f.id)
  AND NOT EXISTS (SELECT 1 FROM medicines d WHERE d.image_file_id = f.id)
  AND NOT EXISTS (SELECT 1 FROM purchase_bills b WHERE b.file_id = f.id)`;

/** Checked files of this person that no request has used yet. Locked, so two requests cannot take the same file. */
export async function lockUnusedFiles(db: Queryable, userId: number, purpose: FilePurpose, publicIds: string[]): Promise<Map<string, number>> {
  if (!publicIds.length) return new Map();
  const [rows] = await db.query<RowDataPacket[]>(
    `SELECT f.id, f.public_id FROM files f
      WHERE f.uploaded_by = ? AND f.purpose = ? AND f.status = 'ready' AND f.public_id IN (?) AND ${UNUSED} FOR UPDATE OF f`,
    [userId, purpose, publicIds],
  );
  return new Map(rows.map((row) => [row.public_id as string, row.id as number]));
}

/** Removes the records of files that were uploaded and never sent, and returns where they are stored. */
export async function deleteUnusedFiles(db: Queryable, userId: number): Promise<string[]> {
  const [rows] = await db.query<RowDataPacket[]>(`SELECT f.id, f.storage_key FROM files f WHERE f.uploaded_by = ? AND ${UNUSED} FOR UPDATE OF f`, [
    userId,
  ]);
  if (rows.length) await db.query('DELETE FROM files WHERE id IN (?)', [rows.map((row) => row.id)]);
  return rows.map((row) => row.storage_key as string);
}

/** The same for everyone, but only uploads that have been waiting for a long time. */
export async function deleteAbandonedFiles(db: Queryable, olderThanHours: number, limit: number): Promise<string[]> {
  const [rows] = await db.query<RowDataPacket[]>(
    `SELECT f.id, f.storage_key FROM files f
      WHERE f.created_at < NOW(3) - INTERVAL ? HOUR AND f.purpose IN (?) AND ${UNUSED} ORDER BY f.id LIMIT ? FOR UPDATE OF f SKIP LOCKED`,
    [olderThanHours, filePolicy.purposes, limit],
  );
  if (rows.length) await db.query('DELETE FROM files WHERE id IN (?)', [rows.map((row) => row.id)]);
  return rows.map((row) => row.storage_key as string);
}
