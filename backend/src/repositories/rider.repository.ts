import type { ResultSetHeader, RowDataPacket } from 'mysql2/promise';
import type { DocumentStatus, VerificationStatus } from '../config/pharmacyPolicy.js';
import type { RiderDocumentType, VehicleType } from '../config/riderPolicy.js';
import type { Queryable } from '../types/dependencies.js';
import type { Candidate } from '../utils/riderScore.js';
import { recordEvent } from './event.repository.js';

/** What the rider fills in. Name, mobile number and email come from the account. */
export interface RiderDetails {
  address: string;
  vehicleType: VehicleType;
  vehicleNumber: string | null;
  licenceLast4: string | null;
  licenceExpiresOn: string | null;
}

export interface Rider extends RiderDetails {
  id: number;
  publicId: string;
  userId: number;
  fullName: string;
  phone: string | null;
  email: string | null;
  serviceAreaId: number;
  areaName: string;
  maxActiveDeliveries: number;
  verificationStatus: VerificationStatus;
  statusReason: string | null;
  isLicenceCurrent: boolean;
  isOnline: boolean;
  offersReceived: number;
  offersAccepted: number;
}

const LICENCE_CURRENT = '(d.licence_expires_on IS NULL OR d.licence_expires_on >= DATE(NOW() + INTERVAL 330 MINUTE))';
const SELECT = `SELECT d.*, DATE_FORMAT(d.licence_expires_on, '%Y-%m-%d') AS licence_date, ${LICENCE_CURRENT} AS is_licence_current,
  u.full_name, u.phone, u.email, a.name AS area_name
  FROM riders d JOIN users u ON u.id = d.user_id JOIN service_areas a ON a.id = d.service_area_id`;

const toRider = (row: RowDataPacket): Rider => ({
  id: row.id,
  publicId: row.public_id,
  userId: row.user_id,
  fullName: row.full_name,
  phone: row.phone,
  email: row.email,
  serviceAreaId: row.service_area_id,
  areaName: row.area_name,
  address: row.address,
  vehicleType: row.vehicle_type,
  vehicleNumber: row.vehicle_number,
  licenceLast4: row.licence_last4,
  licenceExpiresOn: row.licence_date,
  maxActiveDeliveries: row.max_active_deliveries,
  verificationStatus: row.verification_status,
  statusReason: row.status_reason,
  isLicenceCurrent: row.is_licence_current === 1,
  isOnline: row.is_online === 1,
  offersReceived: row.offers_received,
  offersAccepted: row.offers_accepted,
});

async function findOne(db: Queryable, condition: string, value: string | number, lock: boolean): Promise<Rider | undefined> {
  const [rows] = await db.execute<RowDataPacket[]>(`${SELECT} WHERE ${condition}${lock ? ' FOR UPDATE OF d' : ''}`, [value]);
  return rows[0] ? toRider(rows[0]) : undefined;
}
export const findRiderOf = (db: Queryable, userId: number, options = { lock: false }) => findOne(db, 'd.user_id = ?', userId, options.lock);
export const findRider = (db: Queryable, publicId: string, options = { lock: false }) => findOne(db, 'd.public_id = ?', publicId, options.lock);
export const findRiderById = async (db: Queryable, id: number, options = { lock: false }) => (await findOne(db, 'd.id = ?', id, options.lock))!;

export async function insertRider(db: Queryable, rider: { publicId: string; userId: number; serviceAreaId: number }, details: RiderDetails): Promise<void> {
  await db.execute(
    `INSERT INTO riders (public_id, user_id, service_area_id, address, vehicle_type, vehicle_number, licence_last4, licence_expires_on)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      rider.publicId,
      rider.userId,
      rider.serviceAreaId,
      details.address,
      details.vehicleType,
      details.vehicleNumber,
      details.licenceLast4,
      details.licenceExpiresOn,
    ],
  );
}

export async function updateRider(db: Queryable, id: number, serviceAreaId: number, details: RiderDetails): Promise<void> {
  await db.execute(
    'UPDATE riders SET service_area_id = ?, address = ?, vehicle_type = ?, vehicle_number = ?, licence_last4 = ?, licence_expires_on = ? WHERE id = ?',
    [serviceAreaId, details.address, details.vehicleType, details.vehicleNumber, details.licenceLast4, details.licenceExpiresOn, id],
  );
}

/** Every change of status also switches the rider offline. */
export async function setVerification(
  db: Queryable,
  id: number,
  change: { status: VerificationStatus; reason?: string | null; adminId?: number },
): Promise<void> {
  await db.execute(
    `UPDATE riders SET is_online = 0, online_since = NULL, verification_status = ?, status_reason = ?,
       verified_by = COALESCE(?, verified_by), verified_at = IF(? = 'approved', NOW(3), verified_at) WHERE id = ?`,
    [change.status, change.reason ?? null, change.adminId ?? null, change.status, id],
  );
  await recordEvent(db, { type: 'rider.status', riderId: id, status: change.status });
}

export async function setOnline(db: Queryable, id: number, online: boolean): Promise<void> {
  await db.execute('UPDATE riders SET online_since = IF(?, COALESCE(online_since, NOW(3)), NULL), is_online = ? WHERE id = ?', [online ? 1 : 0, online ? 1 : 0, id]);
}

export async function setCapacity(db: Queryable, id: number, maxActiveDeliveries: number): Promise<void> {
  await db.execute('UPDATE riders SET max_active_deliveries = ? WHERE id = ?', [maxActiveDeliveries, id]);
}

export async function searchRiders(
  db: Queryable,
  search: { q?: string | undefined; status?: VerificationStatus | undefined; offset: number; limit: number },
): Promise<Rider[]> {
  const where: string[] = [];
  const values: (string | number)[] = [];
  if (search.status) {
    where.push('d.verification_status = ?');
    values.push(search.status);
  }
  if (search.q) {
    where.push('(LOCATE(?, u.full_name) > 0 OR LOCATE(?, d.vehicle_number) > 0 OR LOCATE(?, u.phone) > 0)');
    values.push(search.q, search.q.replace(/\s/g, ''), search.q.replace(/\s/g, ''));
  }
  const [rows] = await db.query<RowDataPacket[]>(
    `${SELECT} ${where.length ? `WHERE ${where.join(' AND ')}` : ''} ORDER BY d.verification_status = 'submitted' DESC, d.updated_at DESC, d.id LIMIT ? OFFSET ?`,
    [...values, search.limit, search.offset],
  );
  return rows.map(toRider);
}

// ---------------------------------------------------------------- Finding riders for an order

/** What decides if a rider may take one more delivery, apart from the distance and the number of deliveries. */
const READY = `d.verification_status = 'approved' AND d.is_online = 1 AND ${LICENCE_CURRENT}`;

export interface FreeRider extends Omit<Candidate, 'distanceMeters'> {
  id: number;
  /** This order was offered to them before, and the time ran out. */
  wasAsked: boolean;
}

/** Riders among the given ones who may take this order. Whoever refused it or gave it up is left out. */
export async function findFreeRiders(db: Queryable, riderIds: number[], order: { requestId: number; serviceAreaId: number }): Promise<FreeRider[]> {
  if (!riderIds.length) return [];
  const [rows] = await db.query<RowDataPacket[]>(
    `SELECT d.id, d.rating_average, d.rating_count, d.offers_received, d.offers_accepted,
            TIMESTAMPDIFF(MINUTE, d.last_delivery_ended_at, NOW(3)) AS idle_minutes,
            EXISTS (SELECT 1 FROM rider_assignments x WHERE x.request_id = ? AND x.rider_id = d.id) AS was_asked
       FROM riders d JOIN users u ON u.id = d.user_id AND u.status = 'active'
      WHERE d.id IN (?) AND d.service_area_id = ? AND ${READY}
        AND (SELECT COUNT(*) FROM rider_assignments n WHERE n.rider_id = d.id AND n.status = 'accepted') < d.max_active_deliveries
        AND NOT EXISTS (SELECT 1 FROM rider_assignments r WHERE r.request_id = ? AND r.rider_id = d.id AND r.status IN ('rejected', 'released'))`,
    [order.requestId, riderIds, order.serviceAreaId, order.requestId],
  );
  return rows.map((row) => ({
    id: row.id,
    ratingAverage: Number(row.rating_average),
    ratingCount: row.rating_count,
    offersReceived: row.offers_received,
    offersAccepted: row.offers_accepted,
    minutesSinceDelivery: row.idle_minutes,
    wasAsked: row.was_asked === 1,
  }));
}

/**
 * Locks the rider and checks the same rule once more. Both reads lock, so they see what another transaction has just
 * saved, and a rider who accepts two orders at the same moment never gets more than they may carry.
 */
export async function lockFreeRider(db: Queryable, riderId: number): Promise<'free' | 'full' | 'not_ready'> {
  const [riders] = await db.execute<RowDataPacket[]>(`SELECT d.max_active_deliveries, ${READY} AS is_ready FROM riders d WHERE d.id = ? FOR UPDATE`, [riderId]);
  const [active] = await db.execute<RowDataPacket[]>("SELECT id FROM rider_assignments WHERE rider_id = ? AND status = 'accepted' FOR UPDATE", [riderId]);
  if (riders[0]?.is_ready !== 1) return 'not_ready';
  return active.length < riders[0].max_active_deliveries ? 'free' : 'full';
}

export async function countOffers(db: Queryable, riderIds: number[], result: 'received' | 'accepted'): Promise<void> {
  if (riderIds.length) await db.query(`UPDATE riders SET offers_${result} = offers_${result} + 1 WHERE id IN (?)`, [riderIds]);
}

/** Riders who are online without a delivery, and came online long enough ago to have sent a position. */
export async function findIdleRiders(db: Queryable, onlineForSeconds: number): Promise<number[]> {
  const [rows] = await db.execute<RowDataPacket[]>(
    `SELECT d.id FROM riders d WHERE d.is_online = 1 AND d.online_since < NOW(3) - INTERVAL ? SECOND
        AND NOT EXISTS (SELECT 1 FROM rider_assignments a WHERE a.rider_id = d.id AND a.status = 'accepted') LIMIT 1000`,
    [onlineForSeconds],
  );
  return rows.map((row) => row.id as number);
}

// ---------------------------------------------------------------- Documents

export interface RiderDocument {
  id: number;
  riderId: number;
  /** The file's public ID also names the document, because each file is one document. */
  fileId: string;
  storageKey: string;
  mimeType: string;
  documentType: RiderDocumentType;
  numberLast4: string | null;
  expiresOn: string | null;
  status: DocumentStatus;
  rejectionReason: string | null;
  isExpired: boolean;
}

const SELECT_DOCUMENT = `SELECT d.*, f.public_id AS file_public_id, f.storage_key, f.mime_type, DATE_FORMAT(d.expires_on, '%Y-%m-%d') AS expiry_date,
  COALESCE(d.expires_on < DATE(NOW() + INTERVAL 330 MINUTE), 0) AS is_expired FROM rider_documents d JOIN files f ON f.id = d.file_id`;

const toDocument = (row: RowDataPacket): RiderDocument => ({
  id: row.id,
  riderId: row.rider_id,
  fileId: row.file_public_id,
  storageKey: row.storage_key,
  mimeType: row.mime_type,
  documentType: row.document_type,
  numberLast4: row.number_last4,
  expiresOn: row.expiry_date,
  status: row.status,
  rejectionReason: row.rejection_reason,
  isExpired: row.is_expired === 1,
});

/** The newest document of each type. Replaced ones stay in the table as history. */
export async function listDocuments(db: Queryable, riderId: number): Promise<RiderDocument[]> {
  const [rows] = await db.execute<RowDataPacket[]>(`${SELECT_DOCUMENT} WHERE d.rider_id = ? AND d.status <> 'superseded' ORDER BY d.document_type`, [riderId]);
  return rows.map(toDocument);
}

export async function findDocument(db: Queryable, fileId: string): Promise<RiderDocument | undefined> {
  const [rows] = await db.execute<RowDataPacket[]>(`${SELECT_DOCUMENT} WHERE f.public_id = ?`, [fileId]);
  return rows[0] ? toDocument(rows[0]) : undefined;
}

export async function insertDocument(
  db: Queryable,
  document: { riderId: number; documentType: RiderDocumentType; fileId: number; numberLast4: string | null; expiresOn: string | null },
): Promise<void> {
  await db.execute("UPDATE rider_documents SET status = 'superseded' WHERE rider_id = ? AND document_type = ? AND status <> 'superseded'", [
    document.riderId,
    document.documentType,
  ]);
  await db.execute('INSERT INTO rider_documents (rider_id, document_type, file_id, number_last4, expires_on) VALUES (?, ?, ?, ?, ?)', [
    document.riderId,
    document.documentType,
    document.fileId,
    document.numberLast4,
    document.expiresOn,
  ]);
}

/** Returns false if the document was replaced in the meantime. */
export async function reviewDocument(
  db: Queryable,
  id: number,
  review: { status: 'approved' | 'rejected'; reason: string | null; adminId: number },
): Promise<boolean> {
  const [result] = await db.execute<ResultSetHeader>(
    `UPDATE rider_documents SET status = ?, rejection_reason = ?, reviewed_by = ?, reviewed_at = NOW(3) WHERE id = ? AND status <> 'superseded'`,
    [review.status, review.reason, review.adminId, id],
  );
  return result.affectedRows === 1;
}
