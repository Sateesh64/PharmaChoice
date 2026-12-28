import type { ResultSetHeader, RowDataPacket } from 'mysql2/promise';
import type { Queryable } from '../types/dependencies.js';
import { recordEvent } from './event.repository.js';

// ---------------------------------------------------------------- Stock of paid orders

/** One line of the accepted quotation that is really supplied. */
export interface OrderLine {
  id: number;
  /** Position of the medicine in the request, counted from 1. */
  position: number;
  medicineId: number | null;
  medicineName: string;
  strength: string | null;
  unit: string;
  quantity: number;
  unitPrice: string;
  taxPercent: string;
}

export async function listOrderLines(db: Queryable, quotationId: number): Promise<OrderLine[]> {
  const [rows] = await db.execute<RowDataPacket[]>(
    `SELECT l.*, (SELECT COUNT(*) FROM medicine_request_items o WHERE o.request_id = i.request_id AND o.id <= i.id) AS position
       FROM pharmacy_quotation_items l JOIN medicine_request_items i ON i.id = l.request_item_id
      WHERE l.quotation_id = ? AND l.line_type <> 'unavailable' AND l.customer_decision <> 'rejected' ORDER BY l.request_item_id`,
    [quotationId],
  );
  return rows.map((row) => ({
    id: row.id,
    position: Number(row.position),
    medicineId: row.medicine_id,
    medicineName: row.medicine_name,
    strength: row.strength,
    unit: row.unit,
    quantity: row.quantity,
    unitPrice: row.unit_price,
    taxPercent: row.tax_percent,
  }));
}

export interface StockBatch {
  id: number;
  batchNumber: string;
  expiresOn: string;
  quantity: number;
  isExpired: boolean;
}

const TODAY = 'DATE(NOW() + INTERVAL 330 MINUTE)'; // the date in India

/** Batches of one medicine at one pharmacy, the first to expire first. Locked, so two orders cannot take the same units. */
export async function lockBatches(db: Queryable, pharmacyId: number, medicineId: number): Promise<StockBatch[]> {
  const [rows] = await db.execute<RowDataPacket[]>(
    `SELECT b.id, b.batch_number, DATE_FORMAT(b.expires_on, '%Y-%m-%d') AS expiry_date, b.quantity, b.expires_on <= ${TODAY} AS is_expired
       FROM pharmacy_medicine_batches b JOIN pharmacy_medicines s ON s.id = b.pharmacy_medicine_id
      WHERE s.pharmacy_id = ? AND s.medicine_id = ? ORDER BY b.expires_on, b.id FOR UPDATE OF b`,
    [pharmacyId, medicineId],
  );
  return rows.map((row) => ({
    id: row.id,
    batchNumber: row.batch_number,
    expiresOn: row.expiry_date,
    quantity: row.quantity,
    isExpired: row.is_expired === 1,
  }));
}

export async function takeFromBatch(db: Queryable, take: { requestId: number; lineId: number; batchId: number; quantity: number }): Promise<void> {
  await db.execute('UPDATE pharmacy_medicine_batches SET quantity = quantity - ? WHERE id = ?', [take.quantity, take.batchId]);
  await db.execute('INSERT INTO order_stock_allocations (request_id, quotation_item_id, batch_id, quantity) VALUES (?, ?, ?, ?)', [
    take.requestId,
    take.lineId,
    take.batchId,
    take.quantity,
  ]);
}

export async function returnStock(db: Queryable, requestId: number): Promise<void> {
  await db.execute(
    `UPDATE pharmacy_medicine_batches b JOIN (SELECT batch_id, SUM(quantity) AS total FROM order_stock_allocations
        WHERE request_id = ? AND returned_at IS NULL GROUP BY batch_id) a ON a.batch_id = b.id SET b.quantity = b.quantity + a.total`,
    [requestId],
  );
  await db.execute('UPDATE order_stock_allocations SET returned_at = NOW(3) WHERE request_id = ? AND returned_at IS NULL', [requestId]);
}

/** The batches set aside for an order, as a starting point for the pharmacist. */
export async function listAllocations(db: Queryable, requestId: number): Promise<(Omit<StockBatch, 'id' | 'isExpired'> & { lineId: number })[]> {
  const [rows] = await db.execute<RowDataPacket[]>(
    `SELECT a.quotation_item_id, a.quantity, b.batch_number, DATE_FORMAT(b.expires_on, '%Y-%m-%d') AS expiry_date
       FROM order_stock_allocations a JOIN pharmacy_medicine_batches b ON b.id = a.batch_id
      WHERE a.request_id = ? AND a.returned_at IS NULL ORDER BY a.id`,
    [requestId],
  );
  return rows.map((row) => ({ lineId: row.quotation_item_id, batchNumber: row.batch_number, expiresOn: row.expiry_date, quantity: row.quantity }));
}

export async function setPreparation(db: Queryable, requestId: number, status: 'preparing' | 'ready'): Promise<void> {
  await db.execute('UPDATE medicine_requests SET preparation_status = ? WHERE id = ?', [status, requestId]);
  await recordEvent(db, { type: 'order.changed', requestId });
}

// ---------------------------------------------------------------- Bills

export interface Bill {
  id: number;
  publicId: string;
  requestId: number;
  quotationId: number;
  pharmacyId: number;
  billNumber: string;
  medicineTotal: string;
  discount: string;
  netTotal: string;
  fileRowId: number | null;
  fileId: string | null;
  generatedBy: number;
  createdAt: Date;
}

export async function findBill(db: Queryable, requestId: number): Promise<Bill | undefined> {
  const [rows] = await db.execute<RowDataPacket[]>(
    'SELECT b.*, f.public_id AS file_public_id FROM purchase_bills b LEFT JOIN files f ON f.id = b.file_id WHERE b.request_id = ?',
    [requestId],
  );
  const row = rows[0];
  if (!row) return undefined;
  return {
    id: row.id,
    publicId: row.public_id,
    requestId: row.request_id,
    quotationId: row.quotation_id,
    pharmacyId: row.pharmacy_id,
    billNumber: row.bill_number,
    medicineTotal: row.medicine_total,
    discount: row.discount,
    netTotal: row.net_total,
    fileRowId: row.file_id,
    fileId: row.file_public_id,
    generatedBy: row.generated_by,
    createdAt: row.created_at,
  };
}

/** Bill numbers of one pharmacy have no gaps, so they are given out one at a time. Bills are never deleted. */
export async function nextBillNumber(db: Queryable, pharmacyId: number, series: string): Promise<string> {
  await db.execute('SELECT id FROM pharmacies WHERE id = ? FOR UPDATE', [pharmacyId]);
  const [rows] = await db.execute<RowDataPacket[]>(
    "SELECT COUNT(*) AS total FROM purchase_bills WHERE pharmacy_id = ? AND bill_number LIKE CONCAT(?, '-%') FOR SHARE",
    [pharmacyId, series],
  );
  return `${series}-${String(Number(rows[0]!.total) + 1).padStart(5, '0')}`;
}

export interface BillLine {
  lineId: number;
  batchId: number | null;
  medicineName: string;
  batchNumber: string;
  expiresOn: string;
  quantity: number;
  unitPrice: string;
  taxPercent: string;
}

export async function insertBill(
  db: Queryable,
  bill: Pick<Bill, 'publicId' | 'requestId' | 'quotationId' | 'pharmacyId' | 'billNumber' | 'medicineTotal' | 'discount' | 'generatedBy'>,
  lines: BillLine[],
): Promise<void> {
  const [result] = await db.execute<ResultSetHeader>(
    `INSERT INTO purchase_bills (public_id, request_id, quotation_id, pharmacy_id, bill_number, medicine_total, discount, generated_by)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    [bill.publicId, bill.requestId, bill.quotationId, bill.pharmacyId, bill.billNumber, bill.medicineTotal, bill.discount, bill.generatedBy],
  );
  await db.query(
    `INSERT INTO purchase_bill_items (bill_id, quotation_item_id, batch_id, medicine_name, batch_number, expires_on, quantity, unit_price, tax_percent) VALUES ?`,
    [
      lines.map((line) => [
        result.insertId,
        line.lineId,
        line.batchId,
        line.medicineName,
        line.batchNumber,
        line.expiresOn,
        line.quantity,
        line.unitPrice,
        line.taxPercent,
      ]),
    ],
  );
}

export async function listBillLines(db: Queryable, billId: number): Promise<(BillLine & { lineTotal: string })[]> {
  const [rows] = await db.execute<RowDataPacket[]>(
    "SELECT *, DATE_FORMAT(expires_on, '%Y-%m-%d') AS expiry_date FROM purchase_bill_items WHERE bill_id = ? ORDER BY id",
    [billId],
  );
  return rows.map((row) => ({
    lineId: row.quotation_item_id,
    batchId: row.batch_id,
    medicineName: row.medicine_name,
    batchNumber: row.batch_number,
    expiresOn: row.expiry_date,
    quantity: row.quantity,
    unitPrice: row.unit_price,
    taxPercent: row.tax_percent,
    lineTotal: row.line_total,
  }));
}

export async function setBillFile(db: Queryable, billId: number, fileRowId: number): Promise<boolean> {
  const [result] = await db.execute<ResultSetHeader>('UPDATE purchase_bills SET file_id = ? WHERE id = ? AND file_id IS NULL', [fileRowId, billId]);
  return result.affectedRows === 1;
}

export interface BillParties {
  pharmacy: { name: string; address: string; phone: string; gstin: string | null; licences: string; pharmacist: string; registration: string };
  customer: { name: string; address: string };
  prescribers: string[];
  requestNumber: string;
  isTest: boolean;
}

export async function findBillParties(db: Queryable, requestId: number, pharmacyId: number): Promise<BillParties> {
  const [rows] = await db.execute<RowDataPacket[]>(
    `SELECT h.*, r.contact_name, r.delivery_address, r.request_number,
            EXISTS (SELECT 1 FROM payments p WHERE p.request_id = r.id AND p.status = 'captured' AND p.is_test = 1) AS is_test
       FROM pharmacies h JOIN medicine_requests r ON r.id = ? WHERE h.id = ?`,
    [requestId, pharmacyId],
  );
  const row = rows[0]!;
  const [doctors] = await db.execute<RowDataPacket[]>(
    'SELECT DISTINCT prescriber_name FROM medicine_prescriptions WHERE request_id = ? AND prescriber_name IS NOT NULL',
    [requestId],
  );
  return {
    pharmacy: {
      name: row.name,
      address: [row.line1, row.line2, row.city, `${row.state} ${row.pincode}`].filter(Boolean).join(', '),
      phone: row.contact_phone,
      gstin: row.gstin,
      licences: [row.licence_number_20, row.licence_number_21].filter(Boolean).join(', '),
      pharmacist: row.pharmacist_name,
      registration: row.pharmacist_registration,
    },
    customer: { name: row.contact_name, address: row.delivery_address },
    prescribers: doctors.map((doctor) => doctor.prescriber_name as string),
    requestNumber: row.request_number,
    isTest: row.is_test === 1,
  };
}
