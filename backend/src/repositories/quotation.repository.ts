import type { ResultSetHeader, RowDataPacket } from 'mysql2/promise';
import type { Queryable } from '../types/dependencies.js';

export type QuotationStatus = 'draft' | 'submitted' | 'accepted' | 'rejected' | 'expired' | 'superseded' | 'withdrawn';
export type LineType = 'requested' | 'substitute' | 'unavailable';
export type CustomerDecision = 'not_needed' | 'pending' | 'approved' | 'rejected';

export interface FeeRule {
  id: number;
  baseFee: string;
  includedKm: string;
  perKmFee: string;
  platformFee: string;
  serviceTaxPercent: string;
}

/** The fees in force now for this area. An administrator changes them by adding a rule, so old quotations keep theirs. */
export async function findFeeRule(db: Queryable, serviceAreaId: number): Promise<FeeRule> {
  const [rows] = await db.execute<RowDataPacket[]>(
    `SELECT * FROM delivery_fee_rules WHERE service_area_id = ? AND effective_from <= NOW(3) AND (effective_to IS NULL OR effective_to > NOW(3))
      ORDER BY effective_from DESC LIMIT 1`,
    [serviceAreaId],
  );
  const row = rows[0];
  if (!row) throw new Error('No delivery fee is set for this area');
  return {
    id: row.id,
    baseFee: row.base_fee,
    includedKm: row.included_km,
    perKmFee: row.per_km_fee,
    platformFee: row.platform_fee,
    serviceTaxPercent: row.service_tax_percent,
  };
}

export interface NewLine {
  requestItemId: number;
  lineType: LineType;
  medicineId: number | null;
  medicineName: string;
  strength: string | null;
  quantity: number;
  unit: string;
  mrp: string;
  unitPrice: string;
  taxPercent: string;
  substitutionReason: string | null;
}

export interface Amounts {
  medicineTotal: string;
  discount: string;
  deliveryFee: string;
  platformFee: string;
  serviceTax: string;
}

export interface Quotation extends Amounts {
  id: number;
  publicId: string;
  reservationId: number;
  requestId: number;
  requestPublicId: string;
  requestNumber: string;
  pharmacyId: number;
  pharmacyName: string;
  version: number;
  status: QuotationStatus;
  distanceMeters: number;
  grandTotal: string;
  notes: string | null;
  revisionReason: string | null;
  rejectionReason: string | null;
  validUntil: Date | null;
  submittedAt: Date | null;
  createdAt: Date;
}

const SELECT = `SELECT q.*, v.request_id, r.public_id AS request_public_id, r.request_number, p.name AS pharmacy_name
  FROM pharmacy_quotations q JOIN pharmacy_request_reservations v ON v.id = q.reservation_id
  JOIN medicine_requests r ON r.id = v.request_id JOIN pharmacies p ON p.id = q.pharmacy_id`;

const toQuotation = (row: RowDataPacket): Quotation => ({
  id: row.id,
  publicId: row.public_id,
  reservationId: row.reservation_id,
  requestId: row.request_id,
  requestPublicId: row.request_public_id,
  requestNumber: row.request_number,
  pharmacyId: row.pharmacy_id,
  pharmacyName: row.pharmacy_name,
  version: row.version,
  status: row.status,
  distanceMeters: row.distance_meters,
  medicineTotal: row.medicine_total,
  discount: row.discount,
  deliveryFee: row.delivery_fee,
  platformFee: row.platform_fee,
  serviceTax: row.service_tax,
  grandTotal: row.grand_total,
  notes: row.notes,
  revisionReason: row.revision_reason,
  rejectionReason: row.rejection_reason,
  validUntil: row.valid_until,
  submittedAt: row.submitted_at,
  createdAt: row.created_at,
});

export async function findPharmacyQuotation(db: Queryable, pharmacyId: number, publicId: string): Promise<Quotation | undefined> {
  const [rows] = await db.execute<RowDataPacket[]>(`${SELECT} WHERE q.public_id = ? AND q.pharmacy_id = ?`, [publicId, pharmacyId]);
  return rows[0] ? toQuotation(rows[0]) : undefined;
}

/** A draft is the pharmacy's own business, so a customer never sees one. */
export async function findCustomerQuotation(db: Queryable, customerId: number, publicId: string): Promise<Quotation | undefined> {
  const [rows] = await db.execute<RowDataPacket[]>(`${SELECT} WHERE q.public_id = ? AND r.customer_id = ? AND q.submitted_at IS NOT NULL`, [
    publicId,
    customerId,
  ]);
  return rows[0] ? toQuotation(rows[0]) : undefined;
}

export async function findQuotationById(db: Queryable, id: number): Promise<Quotation> {
  const [rows] = await db.execute<RowDataPacket[]>(`${SELECT} WHERE q.id = ?`, [id]);
  return toQuotation(rows[0]!);
}

export async function listReservationQuotations(db: Queryable, reservationId: number): Promise<Quotation[]> {
  const [rows] = await db.execute<RowDataPacket[]>(`${SELECT} WHERE q.reservation_id = ? ORDER BY q.version DESC`, [reservationId]);
  return rows.map(toQuotation);
}

export async function listRequestQuotations(db: Queryable, requestId: number): Promise<Quotation[]> {
  const [rows] = await db.execute<RowDataPacket[]>(`${SELECT} WHERE v.request_id = ? AND q.submitted_at IS NOT NULL ORDER BY q.id DESC`, [requestId]);
  return rows.map(toQuotation);
}

export async function listPharmacyQuotations(
  db: Queryable,
  pharmacyId: number,
  search: { status?: QuotationStatus | undefined; before?: string | undefined; limit: number },
): Promise<Quotation[]> {
  const where = ['q.pharmacy_id = ?'];
  const values: (string | number)[] = [pharmacyId];
  if (search.status) {
    where.push('q.status = ?');
    values.push(search.status);
  }
  if (search.before) {
    where.push('q.public_id < ?');
    values.push(search.before);
  }
  const [rows] = await db.query<RowDataPacket[]>(`${SELECT} WHERE ${where.join(' AND ')} ORDER BY q.public_id DESC LIMIT ?`, [...values, search.limit]);
  return rows.map(toQuotation);
}

export interface QuotationLine extends NewLine {
  quotationId: number;
  /** Position of the medicine in the request, counted from 1. */
  position: number;
  medicinePublicId: string | null;
  requestedName: string;
  requestedQuantity: number;
  lineTotal: string;
  customerDecision: CustomerDecision;
}

export async function listLines(db: Queryable, quotationIds: number[]): Promise<QuotationLine[]> {
  if (!quotationIds.length) return [];
  const [rows] = await db.query<RowDataPacket[]>(
    `SELECT l.*, m.public_id AS medicine_public_id, i.medicine_name AS requested_name, i.quantity AS requested_quantity,
            (SELECT COUNT(*) FROM medicine_request_items o WHERE o.request_id = i.request_id AND o.id <= i.id) AS position
       FROM pharmacy_quotation_items l JOIN medicine_request_items i ON i.id = l.request_item_id
       LEFT JOIN medicines m ON m.id = l.medicine_id
      WHERE l.quotation_id IN (?) ORDER BY l.request_item_id`,
    [quotationIds],
  );
  return rows.map((row) => ({
    quotationId: row.quotation_id,
    requestItemId: row.request_item_id,
    position: Number(row.position),
    lineType: row.line_type,
    medicineId: row.medicine_id,
    medicinePublicId: row.medicine_public_id,
    medicineName: row.medicine_name,
    strength: row.strength,
    quantity: row.quantity,
    unit: row.unit,
    mrp: row.mrp,
    unitPrice: row.unit_price,
    taxPercent: row.tax_percent,
    substitutionReason: row.substitution_reason,
    requestedName: row.requested_name,
    requestedQuantity: row.requested_quantity,
    lineTotal: row.line_total,
    customerDecision: row.customer_decision,
  }));
}

export async function insertQuotation(
  db: Queryable,
  quotation: Amounts & {
    publicId: string;
    reservationId: number;
    pharmacyId: number;
    version: number;
    feeRuleId: number;
    distanceMeters: number;
    notes: string | null;
    revisionReason: string | null;
    preparedBy: number;
  },
  lines: NewLine[],
): Promise<number> {
  const [result] = await db.execute<ResultSetHeader>(
    `INSERT INTO pharmacy_quotations (public_id, reservation_id, pharmacy_id, version, delivery_fee_rule_id, distance_meters, medicine_total,
       discount, delivery_fee, platform_fee, service_tax, notes, revision_reason, prepared_by) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      quotation.publicId,
      quotation.reservationId,
      quotation.pharmacyId,
      quotation.version,
      quotation.feeRuleId,
      quotation.distanceMeters,
      quotation.medicineTotal,
      quotation.discount,
      quotation.deliveryFee,
      quotation.platformFee,
      quotation.serviceTax,
      quotation.notes,
      quotation.revisionReason,
      quotation.preparedBy,
    ],
  );
  await insertLines(db, result.insertId, lines);
  return result.insertId;
}

async function insertLines(db: Queryable, quotationId: number, lines: NewLine[]): Promise<void> {
  await db.query(
    `INSERT INTO pharmacy_quotation_items (quotation_id, request_item_id, line_type, medicine_id, medicine_name, strength, quantity, unit, mrp,
       unit_price, tax_percent, substitution_reason, customer_decision) VALUES ?`,
    [
      lines.map((line) => [
        quotationId,
        line.requestItemId,
        line.lineType,
        line.medicineId,
        line.medicineName,
        line.strength,
        line.quantity,
        line.unit,
        line.mrp,
        line.unitPrice,
        line.taxPercent,
        line.substitutionReason,
        line.lineType === 'substitute' ? 'pending' : 'not_needed',
      ]),
    ],
  );
}

export async function replaceDraft(db: Queryable, id: number, amounts: Amounts, notes: string | null, lines: NewLine[]): Promise<void> {
  await db.execute(
    `UPDATE pharmacy_quotations SET medicine_total = ?, discount = ?, delivery_fee = ?, platform_fee = ?, service_tax = ?, notes = ?
      WHERE id = ? AND status = 'draft'`,
    [amounts.medicineTotal, amounts.discount, amounts.deliveryFee, amounts.platformFee, amounts.serviceTax, notes, id],
  );
  await db.execute('DELETE FROM pharmacy_quotation_items WHERE quotation_id = ?', [id]);
  await insertLines(db, id, lines);
}

export async function submitQuotation(db: Queryable, id: number, minutes: number): Promise<void> {
  await db.execute(
    "UPDATE pharmacy_quotations SET status = 'submitted', submitted_at = NOW(3), valid_until = NOW(3) + INTERVAL ? MINUTE WHERE id = ? AND status = 'draft'",
    [minutes, id],
  );
}

export async function decideQuotation(db: Queryable, id: number, status: 'accepted' | 'rejected', reason: string | null = null): Promise<void> {
  await db.execute("UPDATE pharmacy_quotations SET status = ?, decided_at = NOW(3), rejection_reason = ? WHERE id = ? AND status = 'submitted'", [
    status,
    reason,
    id,
  ]);
}

export async function supersedeQuotation(db: Queryable, id: number): Promise<void> {
  await db.execute("UPDATE pharmacy_quotations SET status = 'superseded' WHERE id = ? AND status = 'submitted'", [id]);
}

/** When a reservation ends, its open quotations end with it. */
export async function closeQuotations(db: Queryable, reservationId: number, status: 'expired' | 'withdrawn'): Promise<void> {
  await db.execute(
    `UPDATE pharmacy_quotations SET status = IF(status = 'draft', 'withdrawn', ?)
      WHERE reservation_id = ? AND status IN ('draft', 'submitted', 'accepted')`,
    [status, reservationId],
  );
}

export async function saveDecision(db: Queryable, line: QuotationLine, decision: 'approved' | 'rejected', medicineTotal: string): Promise<void> {
  await db.execute(
    "UPDATE pharmacy_quotation_items SET customer_decision = ?, decided_at = NOW(3) WHERE quotation_id = ? AND request_item_id = ? AND line_type = 'substitute'",
    [decision, line.quotationId, line.requestItemId],
  );
  await db.execute('UPDATE pharmacy_quotations SET medicine_total = ? WHERE id = ?', [medicineTotal, line.quotationId]);
}
