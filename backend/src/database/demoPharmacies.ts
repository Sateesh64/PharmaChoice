import type { RowDataPacket } from 'mysql2/promise';
import { ulid } from 'ulid';
import type { Queryable } from '../types/dependencies.js';

export interface DemoPharmacy {
  name: string;
  locality: string;
  pincode: string;
  latitude: number;
  longitude: number;
  district?: string;
  /** Last characters of the demo medicines it lists. */
  medicines: string[];
}

const everyDay = JSON.stringify(Object.fromEntries(['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'].map((day) => [day, [['00:00', '23:59']]])));

/** Adds an approved pharmacy with an obviously invented licence, for development only. Real ones register on the website. */
export async function insertDemoPharmacy(db: Queryable, ownerId: number, pharmacy: DemoPharmacy, number: number): Promise<number> {
  const [existing] = await db.execute<RowDataPacket[]>('SELECT id FROM pharmacies WHERE owner_user_id = ?', [ownerId]);
  if (existing[0]) {
    await stockEmptyShelves(db, existing[0].id);
    return existing[0].id as number;
  }
  await db.execute(
    `INSERT INTO pharmacies (public_id, owner_user_id, service_area_id, name, owner_name, contact_phone, contact_email,
        licence_number_20, licence_expires_on, pharmacist_name, pharmacist_registration, line1, line2, city, district, state, pincode,
        latitude, longitude, opening_hours, is_accepting_requests, verification_status, verified_at)
     SELECT ?, u.id, (SELECT id FROM service_areas WHERE name = 'Hyderabad'), ?, u.full_name, u.phone, u.email,
        ?, CURDATE() + INTERVAL 2 YEAR, 'Demo Pharmacist', ?, 'Demo Road', ?, 'Hyderabad', ?, 'Telangana', ?, ?, ?, ?, 1, 'approved', NOW(3)
       FROM users u WHERE u.id = ?`,
    [
      ulid(),
      pharmacy.name,
      `DEMO-20-${number}`,
      `DEMO-REG-${number}`,
      pharmacy.locality,
      pharmacy.district ?? 'Hyderabad',
      pharmacy.pincode,
      pharmacy.latitude,
      pharmacy.longitude,
      everyDay,
      ownerId,
    ],
  );
  const [rows] = await db.execute<RowDataPacket[]>('SELECT id FROM pharmacies WHERE owner_user_id = ?', [ownerId]);
  const pharmacyId = rows[0]!.id as number;
  for (const suffix of pharmacy.medicines) {
    await db.execute(
      'INSERT INTO pharmacy_medicines (public_id, pharmacy_id, medicine_id, mrp, price) SELECT ?, ?, id, 50.00, 45.00 FROM medicines WHERE public_id = ?',
      [ulid(), pharmacyId, `01DEM0MED${suffix.padStart(17, '0')}`],
    );
  }
  await stockEmptyShelves(db, pharmacyId);
  return pharmacyId;
}

/** Gives every listed medicine without a batch an invented one, so the stock page has something to show. */
async function stockEmptyShelves(db: Queryable, pharmacyId: number): Promise<void> {
  await db.execute(
    `INSERT INTO pharmacy_medicine_batches (pharmacy_medicine_id, batch_number, expires_on, quantity)
     SELECT s.id, 'DEMO-1', CURDATE() + INTERVAL 1 YEAR, 100 FROM pharmacy_medicines s
      WHERE s.pharmacy_id = ? AND NOT EXISTS (SELECT 1 FROM pharmacy_medicine_batches b WHERE b.pharmacy_medicine_id = s.id)`,
    [pharmacyId],
  );
}
