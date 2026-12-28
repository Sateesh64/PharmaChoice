import type { ResultSetHeader, RowDataPacket } from 'mysql2/promise';
import { ulid } from 'ulid';
import type { Queryable } from '../types/dependencies.js';

export interface StockItem {
  id: number;
  publicId: string;
  medicineId: number;
  medicinePublicId: string;
  mrp: string;
  price: string;
  taxPercent: string;
  lowStockAt: number;
  isAvailable: boolean;
  /** Unexpired units. */
  stock: number;
}

export interface Prices {
  mrp: string;
  price: string;
  taxPercent: string;
  lowStockAt: number;
  isAvailable: boolean;
}

const TODAY = 'DATE(NOW() + INTERVAL 330 MINUTE)'; // the date in India
const STOCK = `(SELECT COALESCE(SUM(b.quantity), 0) FROM pharmacy_medicine_batches b WHERE b.pharmacy_medicine_id = s.id AND b.expires_on > ${TODAY})`;
const SELECT = `SELECT s.*, m.public_id AS medicine_public_id, ${STOCK} AS stock
  FROM pharmacy_medicines s JOIN medicines m ON m.id = s.medicine_id JOIN medicine_categories c ON c.id = m.category_id`;

const toItem = (row: RowDataPacket): StockItem => ({
  id: row.id,
  publicId: row.public_id,
  medicineId: row.medicine_id,
  medicinePublicId: row.medicine_public_id,
  mrp: row.mrp,
  price: row.price,
  taxPercent: row.tax_percent,
  lowStockAt: row.low_stock_at,
  isAvailable: row.is_available === 1,
  stock: Number(row.stock),
});

export type StockFilter = 'low' | 'expiring' | 'unavailable';

export async function searchStock(
  db: Queryable,
  pharmacyId: number,
  search: { q?: string | undefined; category?: string | undefined; filter?: StockFilter | undefined; expiringDays: number; offset: number; limit: number },
): Promise<StockItem[]> {
  const where = ['s.pharmacy_id = ?', 's.archived_at IS NULL'];
  const values: (string | number)[] = [pharmacyId];
  if (search.q) {
    where.push('(LOCATE(?, m.brand_name) > 0 OR LOCATE(?, m.generic_name) > 0)');
    values.push(search.q, search.q);
  }
  if (search.category) {
    where.push('c.slug = ?');
    values.push(search.category);
  }
  if (search.filter === 'low') where.push(`${STOCK} <= s.low_stock_at`);
  if (search.filter === 'unavailable') where.push('s.is_available = 0');
  if (search.filter === 'expiring') {
    where.push(`EXISTS (SELECT 1 FROM pharmacy_medicine_batches b
      WHERE b.pharmacy_medicine_id = s.id AND b.quantity > 0 AND b.expires_on <= ${TODAY} + INTERVAL ? DAY)`);
    values.push(search.expiringDays);
  }
  const [rows] = await db.query<RowDataPacket[]>(`${SELECT} WHERE ${where.join(' AND ')} ORDER BY m.brand_name, s.id LIMIT ? OFFSET ?`, [
    ...values,
    search.limit,
    search.offset,
  ]);
  return rows.map(toItem);
}

/** Always asks for the pharmacy too, so nobody can open another pharmacy's stock. */
export async function findStockItem(db: Queryable, pharmacyId: number, publicId: string): Promise<StockItem | undefined> {
  const [rows] = await db.execute<RowDataPacket[]>(`${SELECT} WHERE s.pharmacy_id = ? AND s.public_id = ? AND s.archived_at IS NULL`, [pharmacyId, publicId]);
  return rows[0] ? toItem(rows[0]) : undefined;
}

/** What the pharmacy lists of these medicines, by medicine. */
export async function findStockOf(db: Queryable, pharmacyId: number, medicineIds: number[]): Promise<Map<number, StockItem>> {
  if (!medicineIds.length) return new Map();
  const [rows] = await db.query<RowDataPacket[]>(`${SELECT} WHERE s.pharmacy_id = ? AND s.medicine_id IN (?) AND s.archived_at IS NULL`, [
    pharmacyId,
    medicineIds,
  ]);
  return new Map(rows.map((row) => [row.medicine_id as number, toItem(row)]));
}

/** Lists a medicine. One that was archived comes back with the new prices. Returns nothing if it is already listed. */
export async function listMedicine(db: Queryable, pharmacyId: number, medicineId: number, prices: Prices): Promise<StockItem | undefined> {
  const values = [prices.mrp, prices.price, prices.taxPercent, prices.lowStockAt, prices.isAvailable ? 1 : 0];
  const [restored] = await db.execute<ResultSetHeader>(
    `UPDATE pharmacy_medicines SET mrp = ?, price = ?, tax_percent = ?, low_stock_at = ?, is_available = ?, archived_at = NULL
      WHERE pharmacy_id = ? AND medicine_id = ? AND archived_at IS NOT NULL`,
    [...values, pharmacyId, medicineId],
  );
  if (!restored.affectedRows) {
    const [inserted] = await db.execute<ResultSetHeader>(
      `INSERT IGNORE INTO pharmacy_medicines (public_id, mrp, price, tax_percent, low_stock_at, is_available, pharmacy_id, medicine_id)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      [ulid(), ...values, pharmacyId, medicineId],
    );
    if (!inserted.affectedRows) return undefined;
  }
  return (await findStockOf(db, pharmacyId, [medicineId])).get(medicineId);
}

export async function updatePrices(db: Queryable, id: number, prices: Prices): Promise<void> {
  await db.execute('UPDATE pharmacy_medicines SET mrp = ?, price = ?, tax_percent = ?, low_stock_at = ?, is_available = ? WHERE id = ?', [
    prices.mrp,
    prices.price,
    prices.taxPercent,
    prices.lowStockAt,
    prices.isAvailable ? 1 : 0,
    id,
  ]);
}

export async function archiveStockItem(db: Queryable, id: number): Promise<void> {
  await db.execute('UPDATE pharmacy_medicines SET archived_at = NOW(3), is_available = 0 WHERE id = ?', [id]);
}

export interface Batch {
  batchNumber: string;
  expiresOn: string;
  quantity: number;
}

/** The quantity replaces the earlier count of the same batch. It is not added to it. */
export async function saveBatch(db: Queryable, itemId: number, batch: Batch): Promise<void> {
  await db.execute(
    `INSERT INTO pharmacy_medicine_batches (pharmacy_medicine_id, batch_number, expires_on, quantity) VALUES (?, ?, ?, ?) AS new
     ON DUPLICATE KEY UPDATE expires_on = new.expires_on, quantity = new.quantity`,
    [itemId, batch.batchNumber, batch.expiresOn, batch.quantity],
  );
}

/** Batches with something left, the first to expire first. */
export async function listBatches(db: Queryable, itemIds: number[]): Promise<(Batch & { itemId: number; isExpired: boolean })[]> {
  if (!itemIds.length) return [];
  const [rows] = await db.query<RowDataPacket[]>(
    `SELECT pharmacy_medicine_id, batch_number, DATE_FORMAT(expires_on, '%Y-%m-%d') AS expiry_date, quantity, expires_on <= ${TODAY} AS is_expired
       FROM pharmacy_medicine_batches WHERE pharmacy_medicine_id IN (?) AND quantity > 0 ORDER BY expires_on, id`,
    [itemIds],
  );
  return rows.map((row) => ({
    itemId: row.pharmacy_medicine_id,
    batchNumber: row.batch_number,
    expiresOn: row.expiry_date,
    quantity: row.quantity,
    isExpired: row.is_expired === 1,
  }));
}
