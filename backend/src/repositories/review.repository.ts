import type { ResultSetHeader, RowDataPacket } from 'mysql2/promise';
import type { Queryable } from '../types/dependencies.js';

export type ReviewSubject = 'pharmacy' | 'rider';

export interface Review {
  id: number;
  subject: ReviewSubject;
  rating: number;
  comment: string | null;
  isHidden: boolean;
  hiddenReason: string | null;
  createdAt: Date;
  pharmacyId: number | null;
  riderId: number | null;
  subjectName: string;
  requestPublicId: string;
  requestNumber: string;
}

const SELECT = `SELECT v.*, r.public_id AS request_public_id, r.request_number, COALESCE(p.name, u.full_name) AS subject_name
  FROM reviews v JOIN medicine_requests r ON r.id = v.request_id LEFT JOIN pharmacies p ON p.id = v.pharmacy_id
  LEFT JOIN riders d ON d.id = v.rider_id LEFT JOIN users u ON u.id = d.user_id`;

const toReview = (row: RowDataPacket): Review => ({
  id: row.id,
  subject: row.subject,
  rating: row.rating,
  comment: row.comment,
  isHidden: row.is_hidden === 1,
  hiddenReason: row.hidden_reason,
  createdAt: row.created_at,
  pharmacyId: row.pharmacy_id,
  riderId: row.rider_id,
  subjectName: row.subject_name,
  requestPublicId: row.request_public_id,
  requestNumber: row.request_number,
});

export async function searchReviews(
  db: Queryable,
  search: { requestId?: number; pharmacyId?: number; rating?: number | undefined; subject?: ReviewSubject | undefined; isHidden?: boolean; offset: number; limit: number },
): Promise<Review[]> {
  const conditions = {
    'v.request_id = ?': search.requestId,
    'v.pharmacy_id = ?': search.pharmacyId,
    'v.rating = ?': search.rating,
    'v.subject = ?': search.subject,
    'v.is_hidden = ?': search.isHidden === undefined ? undefined : Number(search.isHidden),
  };
  const used = Object.entries(conditions).filter(([, value]) => value !== undefined);
  const where = used.length ? `WHERE ${used.map(([condition]) => condition).join(' AND ')}` : '';
  const [rows] = await db.query<RowDataPacket[]>(`${SELECT} ${where} ORDER BY v.id DESC LIMIT ? OFFSET ?`, [...used.map(([, value]) => value), search.limit, search.offset]);
  return rows.map(toReview);
}

export async function findReview(db: Queryable, id: number): Promise<Review | undefined> {
  const [rows] = await db.execute<RowDataPacket[]>(`${SELECT} WHERE v.id = ? FOR UPDATE OF v`, [id]);
  return rows[0] ? toReview(rows[0]) : undefined;
}

export async function insertReview(
  db: Queryable,
  review: { requestId: number; reviewerId: number; pharmacyId: number | null; riderId: number | null; rating: number; comment: string | null },
): Promise<number> {
  const [result] = await db.execute<ResultSetHeader>(
    'INSERT INTO reviews (request_id, reviewer_id, pharmacy_id, rider_id, rating, comment) VALUES (?, ?, ?, ?, ?, ?)',
    [review.requestId, review.reviewerId, review.pharmacyId, review.riderId, review.rating, review.comment],
  );
  return result.insertId;
}

export async function setHidden(db: Queryable, id: number, isHidden: boolean, reason: string): Promise<void> {
  await db.execute('UPDATE reviews SET is_hidden = ?, hidden_reason = ? WHERE id = ?', [isHidden ? 1 : 0, isHidden ? reason : null, id]);
}

/** Locks the pharmacy or rider first, so two reviews at the same moment are both counted. Hidden reviews do not count. */
export async function updateRating(db: Queryable, { pharmacyId, riderId }: Pick<Review, 'pharmacyId' | 'riderId'>): Promise<void> {
  const [table, column, id] = pharmacyId ? ['pharmacies', 'pharmacy_id', pharmacyId] : ['riders', 'rider_id', riderId!];
  await db.execute(`SELECT id FROM ${table} WHERE id = ? FOR UPDATE`, [id]);
  // A locking read sees what other transactions have saved, unlike an ordinary one.
  const [rows] = await db.execute<RowDataPacket[]>(`SELECT rating FROM reviews WHERE ${column} = ? AND is_hidden = 0 FOR SHARE`, [id]);
  const total = rows.reduce((sum, row) => sum + (row.rating as number), 0);
  await db.execute(`UPDATE ${table} SET rating_average = ?, rating_count = ? WHERE id = ?`, [rows.length ? (total / rows.length).toFixed(2) : '0.00', rows.length, id]);
}
