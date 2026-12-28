import type { ResultSetHeader, RowDataPacket } from 'mysql2/promise';
import type { Queryable } from '../types/dependencies.js';

export interface AddressDetails {
  label: 'home' | 'office' | 'other';
  contactName: string;
  contactPhone: string;
  line1: string;
  line2: string | null;
  landmark: string | null;
  city: string;
  district: string;
  state: string;
  pincode: string;
  latitude: number;
  longitude: number;
}

export interface Address extends AddressDetails {
  id: number;
  publicId: string;
  isDefault: boolean;
}

const toAddress = (row: RowDataPacket): Address => ({
  id: row.id,
  publicId: row.public_id,
  label: row.label,
  contactName: row.contact_name,
  contactPhone: row.contact_phone,
  line1: row.line1,
  line2: row.line2,
  landmark: row.landmark,
  city: row.city,
  district: row.district,
  state: row.state,
  pincode: row.pincode,
  latitude: Number(row.latitude),
  longitude: Number(row.longitude),
  isDefault: row.is_default === 1,
});

export async function listAddresses(db: Queryable, userId: number): Promise<Address[]> {
  const [rows] = await db.execute<RowDataPacket[]>(
    'SELECT * FROM customer_addresses WHERE user_id = ? AND archived_at IS NULL ORDER BY is_default DESC, id DESC',
    [userId],
  );
  return rows.map(toAddress);
}

/** Always asks for the owner too, so nobody can read another person's address by its ID. */
export async function findAddress(db: Queryable, userId: number, publicId: string): Promise<Address | undefined> {
  const [rows] = await db.execute<RowDataPacket[]>(
    'SELECT * FROM customer_addresses WHERE public_id = ? AND user_id = ? AND archived_at IS NULL',
    [publicId, userId],
  );
  return rows[0] ? toAddress(rows[0]) : undefined;
}

const COLUMNS =
  'label = ?, contact_name = ?, contact_phone = ?, line1 = ?, line2 = ?, landmark = ?, city = ?, district = ?, state = ?, pincode = ?, latitude = ?, longitude = ?';
const valuesOf = (address: AddressDetails) => [
  address.label,
  address.contactName,
  address.contactPhone,
  address.line1,
  address.line2,
  address.landmark,
  address.city,
  address.district,
  address.state,
  address.pincode,
  address.latitude,
  address.longitude,
];

export async function insertAddress(db: Queryable, userId: number, publicId: string, address: AddressDetails): Promise<number> {
  const [result] = await db.execute<ResultSetHeader>(`INSERT INTO customer_addresses SET public_id = ?, user_id = ?, ${COLUMNS}`, [
    publicId,
    userId,
    ...valuesOf(address),
  ]);
  return result.insertId;
}

export async function updateAddress(db: Queryable, id: number, address: AddressDetails): Promise<void> {
  await db.execute(`UPDATE customer_addresses SET ${COLUMNS} WHERE id = ?`, [...valuesOf(address), id]);
}

/** The database allows one default for each customer, so the old one is cleared first. */
export async function setDefaultAddress(db: Queryable, userId: number, id: number): Promise<void> {
  await db.execute('UPDATE customer_addresses SET is_default = 0 WHERE user_id = ? AND is_default = 1 AND id <> ?', [userId, id]);
  await db.execute('UPDATE customer_addresses SET is_default = 1 WHERE id = ?', [id]);
}

/** Hidden, not deleted, because past orders point to it. */
export async function archiveAddress(db: Queryable, id: number): Promise<void> {
  await db.execute('UPDATE customer_addresses SET archived_at = NOW(3), is_default = 0 WHERE id = ?', [id]);
}

/** For a closed account. Each order keeps its own copy of the address it was delivered to. */
export async function anonymiseAddresses(db: Queryable, userId: number): Promise<void> {
  await db.execute(
    `UPDATE customer_addresses
        SET contact_name = 'Deleted', contact_phone = '', line1 = 'Deleted', line2 = NULL, landmark = NULL,
            latitude = 0, longitude = 0, is_default = 0, archived_at = COALESCE(archived_at, NOW(3))
      WHERE user_id = ?`,
    [userId],
  );
}
