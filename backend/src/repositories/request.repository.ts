import type { ResultSetHeader, RowDataPacket } from 'mysql2/promise';
import type { Role } from '../types/auth.js';
import type { Queryable } from '../types/dependencies.js';
import { canChangeTo, type RequestStatus } from '../types/request.js';
import { recordEvent } from './event.repository.js';

export interface NewRequest {
  publicId: string;
  requestNumber: string;
  idempotencyKey: string;
  customerId: number;
  serviceAreaId: number;
  selectionMode: 'selected' | 'nearby';
  selectedPharmacyId: number | null;
  instructions: string | null;
  addressId: number;
  deliveryAddress: string;
  deliveryDistrict: string;
  latitude: number;
  longitude: number;
  contactName: string;
  contactPhone: string;
}

export async function insertRequest(db: Queryable, request: NewRequest): Promise<number> {
  const [result] = await db.execute<ResultSetHeader>(
    `INSERT INTO medicine_requests (public_id, request_number, idempotency_key, customer_id, service_area_id, selection_mode,
       selected_pharmacy_id, instructions, address_id, delivery_address, delivery_district, delivery_latitude, delivery_longitude,
       contact_name, contact_phone) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      request.publicId,
      request.requestNumber,
      request.idempotencyKey,
      request.customerId,
      request.serviceAreaId,
      request.selectionMode,
      request.selectedPharmacyId,
      request.instructions,
      request.addressId,
      request.deliveryAddress,
      request.deliveryDistrict,
      request.latitude,
      request.longitude,
      request.contactName,
      request.contactPhone,
    ],
  );
  return result.insertId;
}

export interface NewItem {
  medicineId: number | null;
  medicineName: string;
  strength: string | null;
  dosageForm: string | null;
  quantity: number;
  unit: string;
  notes: string | null;
  allowSubstitute: boolean;
  referenceFileId: number | null;
}

export async function insertItems(db: Queryable, requestId: number, items: NewItem[]): Promise<void> {
  await db.query(
    `INSERT INTO medicine_request_items (request_id, medicine_id, medicine_name, strength, dosage_form, quantity, unit, notes,
       allow_substitute, reference_file_id) VALUES ?`,
    [
      items.map((item) => [
        requestId,
        item.medicineId,
        item.medicineName,
        item.strength,
        item.dosageForm,
        item.quantity,
        item.unit,
        item.notes,
        item.allowSubstitute,
        item.referenceFileId,
      ]),
    ],
  );
}

export interface NewPrescription {
  fileId: number;
  patientName: string;
  prescriberName: string | null;
  issuedOn: string | null;
}

export async function insertPrescriptions(db: Queryable, requestId: number, prescriptions: NewPrescription[]): Promise<void> {
  if (!prescriptions.length) return;
  await db.query('INSERT INTO medicine_prescriptions (request_id, file_id, patient_name, prescriber_name, issued_on) VALUES ?', [
    prescriptions.map((item) => [requestId, item.fileId, item.patientName, item.prescriberName, item.issuedOn]),
  ]);
}

export interface StoredRequest {
  id: number;
  customerId: number;
  serviceAreaId: number;
  publicId: string;
  requestNumber: string;
  selectionMode: 'selected' | 'nearby';
  selectedPharmacyId: number | null;
  /** How far the nearby search has reached. */
  searchRadiusKm: number | null;
  status: RequestStatus;
  preparationStatus: string;
  instructions: string | null;
  deliveryAddress: string;
  deliveryDistrict: string;
  latitude: number;
  longitude: number;
  contactName: string;
  contactPhone: string;
  cancellationReason: string | null;
  createdAt: Date;
}

const toRequest = (row: RowDataPacket): StoredRequest => ({
  id: row.id,
  customerId: row.customer_id,
  serviceAreaId: row.service_area_id,
  publicId: row.public_id,
  requestNumber: row.request_number,
  selectionMode: row.selection_mode,
  selectedPharmacyId: row.selected_pharmacy_id,
  searchRadiusKm: row.search_radius_km === null ? null : Number(row.search_radius_km),
  status: row.status,
  preparationStatus: row.preparation_status,
  instructions: row.instructions,
  deliveryAddress: row.delivery_address,
  deliveryDistrict: row.delivery_district,
  latitude: Number(row.delivery_latitude),
  longitude: Number(row.delivery_longitude),
  contactName: row.contact_name,
  contactPhone: row.contact_phone,
  cancellationReason: row.cancellation_reason,
  createdAt: row.created_at,
});

/** Always asks for the customer too, so nobody can open another person's order by its ID. */
export async function findCustomerRequest(
  db: Queryable,
  customerId: number,
  publicId: string,
  options = { lock: false },
): Promise<StoredRequest | undefined> {
  const [rows] = await db.execute<RowDataPacket[]>(
    `SELECT * FROM medicine_requests WHERE public_id = ? AND customer_id = ?${options.lock ? ' FOR UPDATE' : ''}`,
    [publicId, customerId],
  );
  return rows[0] ? toRequest(rows[0]) : undefined;
}

/** Without a check of who asks. Only for administrators. */
export async function findRequest(db: Queryable, id: number): Promise<StoredRequest | undefined> {
  const [rows] = await db.execute<RowDataPacket[]>('SELECT * FROM medicine_requests WHERE id = ?', [id]);
  return rows[0] ? toRequest(rows[0]) : undefined;
}

/**
 * Makes every change to one order wait for the one before it. Call it first in a transaction, so that everything read
 * afterwards includes what the previous change saved.
 */
export async function lockRequest(db: Queryable, id: number): Promise<StoredRequest> {
  const [rows] = await db.execute<RowDataPacket[]>('SELECT * FROM medicine_requests WHERE id = ? FOR UPDATE', [id]);
  if (!rows[0]) throw new Error('This order does not exist');
  return toRequest(rows[0]);
}

export async function findRequestByKey(db: Queryable, customerId: number, idempotencyKey: string): Promise<string | undefined> {
  const [rows] = await db.execute<RowDataPacket[]>('SELECT public_id FROM medicine_requests WHERE customer_id = ? AND idempotency_key = ?', [
    customerId,
    idempotencyKey,
  ]);
  return rows[0]?.public_id as string | undefined;
}

/** Newest first. Public IDs sort by time, so the last one on a page is the cursor for the next page. */
export async function listCustomerRequests(
  db: Queryable,
  customerId: number,
  filter: { statuses?: readonly RequestStatus[] | undefined; before?: string | undefined; limit: number },
): Promise<StoredRequest[]> {
  const where = ['customer_id = ?'];
  const values: unknown[] = [customerId];
  if (filter.statuses) {
    where.push('status IN (?)');
    values.push(filter.statuses);
  }
  if (filter.before) {
    where.push('public_id < ?');
    values.push(filter.before);
  }
  const [rows] = await db.query<RowDataPacket[]>(
    `SELECT * FROM medicine_requests WHERE ${where.join(' AND ')} ORDER BY public_id DESC LIMIT ?`,
    [...values, filter.limit],
  );
  return rows.map(toRequest);
}

/** For short texts to both sides. Never shown on a page. */
export async function findPhones(db: Queryable, requestId: number, pharmacyId: number): Promise<{ customerPhone: string; pharmacyPhone: string }> {
  const [rows] = await db.execute<RowDataPacket[]>(
    `SELECT COALESCE(u.phone, r.contact_phone) AS customer, COALESCE(o.phone, p.contact_phone) AS pharmacy
       FROM medicine_requests r JOIN users u ON u.id = r.customer_id JOIN pharmacies p ON p.id = ? JOIN users o ON o.id = p.owner_user_id WHERE r.id = ?`,
    [pharmacyId, requestId],
  );
  return { customerPhone: rows[0]!.customer, pharmacyPhone: rows[0]!.pharmacy };
}

export async function findRequestId(db: Queryable, publicId: string): Promise<number | undefined> {
  const [rows] = await db.execute<RowDataPacket[]>('SELECT id FROM medicine_requests WHERE public_id = ?', [publicId]);
  return rows[0]?.id as number | undefined;
}

/** The saved address behind a request, unless the customer has removed it. */
export async function findDeliveredAt(db: Queryable, requestId: number): Promise<Date | null> {
  const [rows] = await db.execute<RowDataPacket[]>('SELECT delivered_at FROM medicine_requests WHERE id = ?', [requestId]);
  return (rows[0]?.delivered_at as Date | null | undefined) ?? null;
}

export async function findAddressId(db: Queryable, requestId: number): Promise<string | undefined> {
  const [rows] = await db.execute<RowDataPacket[]>(
    `SELECT a.public_id FROM medicine_requests r JOIN customer_addresses a ON a.id = r.address_id AND a.archived_at IS NULL WHERE r.id = ?`,
    [requestId],
  );
  return rows[0]?.public_id as string | undefined;
}

/** What a pharmacy may know about the customer while it holds the request. */
export async function findCustomerDetails(db: Queryable, requestId: number): Promise<{ contactName: string; instructions: string | null }> {
  const [rows] = await db.execute<RowDataPacket[]>('SELECT contact_name, instructions FROM medicine_requests WHERE id = ?', [requestId]);
  return { contactName: rows[0]!.contact_name, instructions: rows[0]!.instructions };
}

export interface StoredItem {
  id: number;
  requestId: number;
  position: number;
  medicineId: number | null;
  medicinePublicId: string | null;
  medicineName: string;
  strength: string | null;
  dosageForm: string | null;
  quantity: number;
  unit: string;
  notes: string | null;
  allowSubstitute: boolean;
  referenceFileId: string | null;
}

export async function listItems(db: Queryable, requestIds: number[]): Promise<StoredItem[]> {
  if (!requestIds.length) return [];
  const [rows] = await db.query<RowDataPacket[]>(
    `SELECT i.*, m.public_id AS medicine_public_id, f.public_id AS file_public_id,
            ROW_NUMBER() OVER (PARTITION BY i.request_id ORDER BY i.id) AS position
       FROM medicine_request_items i
       LEFT JOIN medicines m ON m.id = i.medicine_id
       LEFT JOIN files f ON f.id = i.reference_file_id
      WHERE i.request_id IN (?) ORDER BY i.id`,
    [requestIds],
  );
  return rows.map((row) => ({
    id: row.id,
    requestId: row.request_id,
    position: row.position,
    medicineId: row.medicine_id,
    medicinePublicId: row.medicine_public_id,
    medicineName: row.medicine_name,
    strength: row.strength,
    dosageForm: row.dosage_form,
    quantity: row.quantity,
    unit: row.unit,
    notes: row.notes,
    allowSubstitute: row.allow_substitute === 1,
    referenceFileId: row.file_public_id,
  }));
}

export interface StoredPrescription {
  fileId: string;
  mimeType: string;
  patientName: string;
  prescriberName: string | null;
  issuedOn: string | null;
}

export async function listPrescriptions(db: Queryable, requestId: number): Promise<StoredPrescription[]> {
  const [rows] = await db.execute<RowDataPacket[]>(
    `SELECT f.public_id, f.mime_type, p.patient_name, p.prescriber_name, DATE_FORMAT(p.issued_on, '%Y-%m-%d') AS issued_on
       FROM medicine_prescriptions p JOIN files f ON f.id = p.file_id WHERE p.request_id = ? ORDER BY p.id`,
    [requestId],
  );
  return rows.map((row) => ({
    fileId: row.public_id,
    mimeType: row.mime_type,
    patientName: row.patient_name,
    prescriberName: row.prescriber_name,
    issuedOn: row.issued_on,
  }));
}

export async function listHistory(db: Queryable, requestId: number): Promise<{ status: RequestStatus; at: Date; reason: string | null }[]> {
  const [rows] = await db.execute<RowDataPacket[]>(
    'SELECT to_status, created_at, reason FROM request_status_history WHERE request_id = ? ORDER BY id',
    [requestId],
  );
  return rows.map((row) => ({ status: row.to_status, at: row.created_at, reason: row.reason }));
}

export interface StatusChange {
  requestId: number;
  from: RequestStatus | null;
  to: RequestStatus;
  actorRole: Role | 'system' | 'gateway';
  actorId: number | null;
  reason?: string | null;
}

export async function insertHistory(db: Queryable, change: StatusChange): Promise<void> {
  await db.execute(
    'INSERT INTO request_status_history (request_id, from_status, to_status, actor_role, actor_id, reason) VALUES (?, ?, ?, ?, ?, ?)',
    [change.requestId, change.from, change.to, change.actorRole, change.actorId, change.reason ?? null],
  );
  const { requestId, from, to, actorRole } = change;
  await recordEvent(db, { type: 'order.status', requestId, from, to, actorRole });
}

/** Changes the status and records it. A search only waits while a pharmacy is being looked for. The row must already be locked by the caller. */
export async function changeStatus(db: Queryable, change: StatusChange & { from: RequestStatus }): Promise<void> {
  if (!canChangeTo(change.from, change.to)) throw new Error(`An order cannot go from ${change.from} to ${change.to}`);
  await db.execute(
    `UPDATE medicine_requests SET status = ?, status_changed_at = NOW(3), next_round_at = IF(? = 'finding_pharmacy', next_round_at, NULL),
            lock_version = lock_version + 1 WHERE id = ?`,
    [change.to, change.to, change.requestId],
  );
  await insertHistory(db, change);
}

export async function saveCancellation(db: Queryable, requestId: number, userId: number, reason: string): Promise<void> {
  await db.execute('UPDATE medicine_requests SET cancelled_at = NOW(3), cancelled_by = ?, cancellation_reason = ? WHERE id = ?', [
    userId,
    reason,
    requestId,
  ]);
}

export async function setPharmacyChoice(
  db: Queryable,
  requestId: number,
  selectionMode: 'selected' | 'nearby',
  selectedPharmacyId: number | null,
): Promise<void> {
  await db.execute('UPDATE medicine_requests SET selection_mode = ?, selected_pharmacy_id = ?, search_radius_km = NULL WHERE id = ?', [
    selectionMode,
    selectedPharmacyId,
    requestId,
  ]);
}

/** Puts the request in one pharmacy's inbox. A later choice of the same pharmacy starts a new round. */
export async function sendToPharmacy(db: Queryable, requestId: number, pharmacyId: number, distanceMeters: number): Promise<void> {
  await db.execute(
    `INSERT INTO request_broadcasts (request_id, pharmacy_id, round_number, distance_meters)
     SELECT ?, ?, COALESCE(MAX(round_number), 0) + 1, ? FROM request_broadcasts WHERE request_id = ?`,
    [requestId, pharmacyId, distanceMeters, requestId],
  );
  await recordEvent(db, { type: 'request.sent', requestId, pharmacyIds: [pharmacyId] });
}

export async function closeBroadcasts(db: Queryable, requestId: number, reason: string): Promise<void> {
  const [open] = await db.execute<RowDataPacket[]>("SELECT pharmacy_id FROM request_broadcasts WHERE request_id = ? AND status = 'open'", [requestId]);
  if (!open.length) return;
  await recordEvent(db, { type: 'request.closed', requestId, pharmacyIds: open.map((row) => row.pharmacy_id as number) });
  await db.execute("UPDATE request_broadcasts SET status = 'closed', closed_reason = ? WHERE request_id = ? AND status = 'open'", [
    reason,
    requestId,
  ]);
}

export async function hasOpenRequests(db: Queryable, customerId: number, finished: readonly RequestStatus[]): Promise<boolean> {
  const [rows] = await db.query<RowDataPacket[]>('SELECT 1 FROM medicine_requests WHERE customer_id = ? AND status NOT IN (?) LIMIT 1', [
    customerId,
    finished,
  ]);
  return rows.length > 0;
}

/** The pharmacy that holds the request, or else the one the customer chose. */
export async function findChosenPharmacy(
  db: Queryable,
  requestId: number,
): Promise<{ publicId: string; name: string; area: string } | undefined> {
  const [rows] = await db.execute<RowDataPacket[]>(
    `SELECT p.public_id, p.name, COALESCE(p.line2, p.city) AS area
       FROM medicine_requests r
       LEFT JOIN pharmacy_request_reservations v ON v.live_request_id = r.id
       JOIN pharmacies p ON p.id = COALESCE(v.pharmacy_id, r.selected_pharmacy_id) WHERE r.id = ?`,
    [requestId],
  );
  return rows[0] ? { publicId: rows[0].public_id, name: rows[0].name, area: rows[0].area } : undefined;
}
