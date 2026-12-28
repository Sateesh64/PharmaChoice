import type { ResultSetHeader, RowDataPacket } from 'mysql2/promise';
import type { DocumentStatus, DocumentType, VerificationStatus } from '../config/pharmacyPolicy.js';
import type { Queryable } from '../types/dependencies.js';
import type { OpeningHours } from '../utils/openingHours.js';
import { recordEvent } from './event.repository.js';

/** What the owner fills in. */
export interface BusinessDetails {
  name: string;
  ownerName: string;
  contactPhone: string;
  contactEmail: string;
  gstin: string | null;
  licenceNumber20: string | null;
  licenceNumber21: string | null;
  licenceExpiresOn: string;
  pharmacistName: string;
  pharmacistRegistration: string;
  line1: string;
  line2: string | null;
  city: string;
  district: string;
  state: string;
  pincode: string;
  latitude: number;
  longitude: number;
  openingHours: OpeningHours;
}

export interface Business extends BusinessDetails {
  id: number;
  publicId: string;
  ownerUserId: number;
  serviceAreaId: number;
  isAcceptingRequests: boolean;
  verificationStatus: VerificationStatus;
  statusReason: string | null;
  isLicenceCurrent: boolean;
  ratingAverage: number;
  ratingCount: number;
}

const columns: Record<keyof BusinessDetails, string> = {
  name: 'name',
  ownerName: 'owner_name',
  contactPhone: 'contact_phone',
  contactEmail: 'contact_email',
  gstin: 'gstin',
  licenceNumber20: 'licence_number_20',
  licenceNumber21: 'licence_number_21',
  licenceExpiresOn: 'licence_expires_on',
  pharmacistName: 'pharmacist_name',
  pharmacistRegistration: 'pharmacist_registration',
  line1: 'line1',
  line2: 'line2',
  city: 'city',
  district: 'district',
  state: 'state',
  pincode: 'pincode',
  latitude: 'latitude',
  longitude: 'longitude',
  openingHours: 'opening_hours',
};
const fields = Object.keys(columns) as (keyof BusinessDetails)[];
const valueOf = (details: BusinessDetails, field: keyof BusinessDetails) =>
  field === 'openingHours' ? JSON.stringify(details.openingHours) : details[field];

const SELECT = `SELECT p.*, DATE_FORMAT(p.licence_expires_on, '%Y-%m-%d') AS licence_date,
  COALESCE(p.licence_expires_on >= DATE(NOW() + INTERVAL 330 MINUTE), 0) AS is_licence_current FROM pharmacies p`;

const toBusiness = (row: RowDataPacket): Business => ({
  ...(Object.fromEntries(fields.map((field) => [field, row[columns[field]]])) as BusinessDetails),
  licenceExpiresOn: row.licence_date,
  latitude: Number(row.latitude),
  longitude: Number(row.longitude),
  id: row.id,
  publicId: row.public_id,
  ownerUserId: row.owner_user_id,
  serviceAreaId: row.service_area_id,
  isAcceptingRequests: row.is_accepting_requests === 1,
  verificationStatus: row.verification_status,
  statusReason: row.status_reason,
  isLicenceCurrent: row.is_licence_current === 1,
  ratingAverage: Number(row.rating_average),
  ratingCount: row.rating_count,
});

export async function findBusinessOf(db: Queryable, ownerUserId: number, options = { lock: false }): Promise<Business | undefined> {
  const [rows] = await db.execute<RowDataPacket[]>(`${SELECT} WHERE p.owner_user_id = ?${options.lock ? ' FOR UPDATE' : ''}`, [ownerUserId]);
  return rows[0] ? toBusiness(rows[0]) : undefined;
}

export async function findBusiness(db: Queryable, publicId: string, options = { lock: false }): Promise<Business | undefined> {
  const [rows] = await db.execute<RowDataPacket[]>(`${SELECT} WHERE p.public_id = ?${options.lock ? ' FOR UPDATE' : ''}`, [publicId]);
  return rows[0] ? toBusiness(rows[0]) : undefined;
}

export async function insertBusiness(
  db: Queryable,
  owner: { publicId: string; ownerUserId: number; serviceAreaId: number },
  details: BusinessDetails,
): Promise<void> {
  await db.query(`INSERT INTO pharmacies (public_id, owner_user_id, service_area_id, ${fields.map((field) => columns[field]).join(', ')}) VALUES (?)`, [
    [owner.publicId, owner.ownerUserId, owner.serviceAreaId, ...fields.map((field) => valueOf(details, field))],
  ]);
}

export async function updateBusiness(db: Queryable, id: number, serviceAreaId: number, details: BusinessDetails): Promise<void> {
  await db.query(`UPDATE pharmacies SET service_area_id = ?, ${fields.map((field) => `${columns[field]} = ?`).join(', ')} WHERE id = ?`, [
    serviceAreaId,
    ...fields.map((field) => valueOf(details, field)),
    id,
  ]);
}

/** Every change of status also stops new requests. The owner switches them on again after an approval. */
export async function setVerification(
  db: Queryable,
  id: number,
  change: { status: VerificationStatus; reason?: string | null; adminId?: number },
): Promise<void> {
  await db.execute(
    `UPDATE pharmacies SET verification_status = ?, status_reason = ?, is_accepting_requests = 0,
       verified_by = COALESCE(?, verified_by), verified_at = IF(? = 'approved', NOW(3), verified_at) WHERE id = ?`,
    [change.status, change.reason ?? null, change.adminId ?? null, change.status, id],
  );
  await recordEvent(db, { type: 'pharmacy.status', pharmacyId: id, status: change.status });
}

export async function setAccepting(db: Queryable, id: number, accepting: boolean): Promise<void> {
  await db.execute('UPDATE pharmacies SET is_accepting_requests = ? WHERE id = ?', [accepting ? 1 : 0, id]);
}

export async function searchBusinesses(
  db: Queryable,
  search: { q?: string | undefined; status?: VerificationStatus | undefined; offset: number; limit: number },
): Promise<Business[]> {
  const where: string[] = [];
  const values: (string | number)[] = [];
  if (search.status) {
    where.push('p.verification_status = ?');
    values.push(search.status);
  }
  if (search.q) {
    where.push('(LOCATE(?, p.name) > 0 OR LOCATE(?, p.owner_name) > 0 OR p.licence_number_20 = ? OR p.licence_number_21 = ?)');
    values.push(search.q, search.q, search.q, search.q);
  }
  const [rows] = await db.query<RowDataPacket[]>(
    `${SELECT} ${where.length ? `WHERE ${where.join(' AND ')}` : ''} ORDER BY p.verification_status = 'submitted' DESC, p.updated_at, p.id LIMIT ? OFFSET ?`,
    [...values, search.limit, search.offset],
  );
  return rows.map(toBusiness);
}

// ---------------------------------------------------------------- Documents

export interface BusinessDocument {
  id: number;
  pharmacyId: number;
  /** The file's public ID also names the document, because each file is one document. */
  fileId: string;
  documentType: DocumentType;
  documentNumber: string | null;
  expiresOn: string | null;
  status: DocumentStatus;
  rejectionReason: string | null;
  isExpired: boolean;
}

const SELECT_DOCUMENT = `SELECT d.*, f.public_id AS file_public_id, DATE_FORMAT(d.expires_on, '%Y-%m-%d') AS expiry_date,
  COALESCE(d.expires_on < DATE(NOW() + INTERVAL 330 MINUTE), 0) AS is_expired
  FROM pharmacy_documents d JOIN files f ON f.id = d.file_id`;

const toDocument = (row: RowDataPacket): BusinessDocument => ({
  id: row.id,
  pharmacyId: row.pharmacy_id,
  fileId: row.file_public_id,
  documentType: row.document_type,
  documentNumber: row.document_number,
  expiresOn: row.expiry_date,
  status: row.status,
  rejectionReason: row.rejection_reason,
  isExpired: row.is_expired === 1,
});

/** The newest document of each type. Replaced ones stay in the table as history. */
export async function listDocuments(db: Queryable, pharmacyId: number): Promise<BusinessDocument[]> {
  const [rows] = await db.execute<RowDataPacket[]>(`${SELECT_DOCUMENT} WHERE d.pharmacy_id = ? AND d.status <> 'superseded' ORDER BY d.document_type`, [
    pharmacyId,
  ]);
  return rows.map(toDocument);
}

export async function findDocument(db: Queryable, fileId: string): Promise<BusinessDocument | undefined> {
  const [rows] = await db.execute<RowDataPacket[]>(`${SELECT_DOCUMENT} WHERE f.public_id = ?`, [fileId]);
  return rows[0] ? toDocument(rows[0]) : undefined;
}

export async function insertDocument(
  db: Queryable,
  document: { pharmacyId: number; documentType: DocumentType; fileId: number; documentNumber: string | null; expiresOn: string | null },
): Promise<void> {
  await db.execute("UPDATE pharmacy_documents SET status = 'superseded' WHERE pharmacy_id = ? AND document_type = ? AND status <> 'superseded'", [
    document.pharmacyId,
    document.documentType,
  ]);
  await db.execute('INSERT INTO pharmacy_documents (pharmacy_id, document_type, file_id, document_number, expires_on) VALUES (?, ?, ?, ?, ?)', [
    document.pharmacyId,
    document.documentType,
    document.fileId,
    document.documentNumber,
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
    `UPDATE pharmacy_documents SET status = ?, rejection_reason = ?, reviewed_by = ?, reviewed_at = NOW(3) WHERE id = ? AND status <> 'superseded'`,
    [review.status, review.reason, review.adminId, id],
  );
  return result.affectedRows === 1;
}

export async function countPerformance(
  db: Queryable,
  pharmacyId: number,
): Promise<{ completedOrders: number; answeredQuotations: number; acceptedQuotations: number; expiredReservations: number }> {
  const [rows] = await db.execute<RowDataPacket[]>(
    `SELECT (SELECT COUNT(*) FROM pharmacy_request_reservations v JOIN medicine_requests r ON r.id = v.request_id
              WHERE v.pharmacy_id = p.id AND v.status = 'converted' AND r.status = 'delivered') AS completed,
            (SELECT COUNT(*) FROM pharmacy_quotations q WHERE q.pharmacy_id = p.id AND q.decided_at IS NOT NULL) AS answered,
            (SELECT COUNT(*) FROM pharmacy_quotations q WHERE q.pharmacy_id = p.id AND q.decided_at IS NOT NULL AND q.rejection_reason IS NULL) AS accepted,
            (SELECT COUNT(*) FROM pharmacy_request_reservations v WHERE v.pharmacy_id = p.id AND v.status = 'expired') AS expired
       FROM pharmacies p WHERE p.id = ?`,
    [pharmacyId],
  );
  const row = rows[0]!;
  return { completedOrders: row.completed, answeredQuotations: row.answered, acceptedQuotations: row.accepted, expiredReservations: row.expired };
}
