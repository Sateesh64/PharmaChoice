import type { RowDataPacket } from 'mysql2/promise';
import { ulid } from 'ulid';
import type { Queryable } from '../types/dependencies.js';

/** Adds an approved rider with an obviously invented vehicle, for development only. Real ones register on the website. */
export async function insertDemoRider(db: Queryable, userId: number, number: number): Promise<number> {
  await db.execute(
    `INSERT INTO riders (public_id, user_id, service_area_id, address, vehicle_type, vehicle_number, licence_last4, licence_expires_on, verification_status, verified_at)
     SELECT ?, u.id, (SELECT id FROM service_areas WHERE name = 'Hyderabad'), 'Demo Road, Ameerpet, Hyderabad 500016', 'motorcycle', ?, '0000',
        CURDATE() + INTERVAL 2 YEAR, 'approved', NOW(3)
       FROM users u WHERE u.id = ? AND NOT EXISTS (SELECT 1 FROM riders d WHERE d.user_id = u.id)`,
    [ulid(), `TS00DE${String(number).padStart(4, '0')}`, userId],
  );
  const [rows] = await db.execute<RowDataPacket[]>('SELECT id FROM riders WHERE user_id = ?', [userId]);
  return rows[0]!.id as number;
}
