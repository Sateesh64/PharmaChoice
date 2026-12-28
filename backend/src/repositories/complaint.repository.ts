import type { ResultSetHeader, RowDataPacket } from 'mysql2/promise';
import type { Role } from '../types/auth.js';
import type { Queryable } from '../types/dependencies.js';

export const complaintCategories = ['wrong_medicine', 'missing_medicine', 'damaged', 'expired_medicine', 'late', 'behaviour', 'payment', 'safety', 'other'] as const;
export const complaintPriorities = ['normal', 'high', 'urgent'] as const;
export const complaintStatuses = ['open', 'in_progress', 'waiting_for_user', 'resolved', 'closed'] as const;
export type ComplaintCategory = (typeof complaintCategories)[number];
export type ComplaintPriority = (typeof complaintPriorities)[number];
export type ComplaintStatus = (typeof complaintStatuses)[number];

export interface Complaint {
  id: number;
  publicId: string;
  raisedBy: number;
  category: ComplaintCategory;
  subject: string;
  priority: ComplaintPriority;
  status: ComplaintStatus;
  resolution: string | null;
  resolvedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
  requestPublicId: string | null;
  requestNumber: string | null;
  raiserName: string;
  raiserPhone: string | null;
  raiserEmail: string | null;
  raiserRole: Role;
  assigneeId: string | null;
  assigneeName: string | null;
}

const SELECT = `SELECT c.*, r.public_id AS request_public_id, r.request_number, u.full_name, u.phone, u.email, a.public_id AS assignee_id, a.full_name AS assignee_name,
    (SELECT m.sender_role FROM complaint_messages m WHERE m.complaint_id = c.id ORDER BY m.id LIMIT 1) AS raiser_role
  FROM complaints c JOIN users u ON u.id = c.raised_by LEFT JOIN medicine_requests r ON r.id = c.request_id LEFT JOIN users a ON a.id = c.assigned_to`;

const toComplaint = (row: RowDataPacket): Complaint => ({
  id: row.id,
  publicId: row.public_id,
  raisedBy: row.raised_by,
  category: row.category,
  subject: row.subject,
  priority: row.priority,
  status: row.status,
  resolution: row.resolution,
  resolvedAt: row.resolved_at,
  createdAt: row.created_at,
  updatedAt: row.updated_at,
  requestPublicId: row.request_public_id,
  requestNumber: row.request_number,
  raiserName: row.full_name,
  raiserPhone: row.phone,
  raiserEmail: row.email,
  raiserRole: row.raiser_role,
  assigneeId: row.assignee_id,
  assigneeName: row.assignee_name,
});

export async function insertComplaint(
  db: Queryable,
  complaint: { publicId: string; raisedBy: number; requestId: number | null; category: ComplaintCategory; subject: string; priority: ComplaintPriority },
): Promise<number> {
  const [result] = await db.execute<ResultSetHeader>(
    'INSERT INTO complaints (public_id, raised_by, request_id, category, subject, priority) VALUES (?, ?, ?, ?, ?, ?)',
    [complaint.publicId, complaint.raisedBy, complaint.requestId, complaint.category, complaint.subject, complaint.priority],
  );
  return result.insertId;
}

export async function findComplaint(db: Queryable, publicId: string, options = { lock: false }): Promise<Complaint | undefined> {
  const [rows] = await db.execute<RowDataPacket[]>(`${SELECT} WHERE c.public_id = ?${options.lock ? ' FOR UPDATE OF c' : ''}`, [publicId]);
  return rows[0] ? toComplaint(rows[0]) : undefined;
}

/** For one person their own, newest first. For administrators all of them, the most urgent open ones first. */
export async function searchComplaints(
  db: Queryable,
  search: { raisedBy?: number; requestId?: number; status?: ComplaintStatus | 'unfinished' | undefined; priority?: ComplaintPriority | undefined; offset: number; limit: number },
): Promise<Complaint[]> {
  const conditions = {
    'c.raised_by = ?': search.raisedBy,
    'c.request_id = ?': search.requestId,
    'c.status = ?': search.status === 'unfinished' ? undefined : search.status,
    'c.priority = ?': search.priority,
  };
  const used = Object.entries(conditions).filter(([, value]) => value !== undefined);
  const where = [...used.map(([condition]) => condition), ...(search.status === 'unfinished' ? ["c.status IN ('open', 'in_progress', 'waiting_for_user')"] : [])];
  const order = search.raisedBy ? 'c.id DESC' : "c.status IN ('resolved', 'closed'), c.status = 'waiting_for_user', c.priority DESC, c.id";
  const [rows] = await db.query<RowDataPacket[]>(`${SELECT} ${where.length ? `WHERE ${where.join(' AND ')}` : ''} ORDER BY ${order} LIMIT ? OFFSET ?`, [
    ...used.map(([, value]) => value),
    search.limit,
    search.offset,
  ]);
  return rows.map(toComplaint);
}

export async function updateComplaint(
  db: Queryable,
  id: number,
  change: { status: ComplaintStatus; priority: ComplaintPriority; assignedTo?: number | undefined; resolution: string | null },
): Promise<void> {
  await db.execute(
    `UPDATE complaints SET status = ?, priority = ?, assigned_to = COALESCE(?, assigned_to), resolution = ?,
       resolved_at = IF(? IN ('resolved', 'closed'), COALESCE(resolved_at, NOW(3)), NULL) WHERE id = ?`,
    [change.status, change.priority, change.assignedTo ?? null, change.resolution, change.status, id],
  );
}

export interface ComplaintMessage {
  id: number;
  senderRole: Role;
  senderName: string;
  body: string;
  fileId: string | null;
  isInternal: boolean;
  createdAt: Date;
}

export async function insertMessage(
  db: Queryable,
  message: { complaintId: number; senderId: number; senderRole: Role; body: string; fileId: number | null; isInternal: boolean },
): Promise<void> {
  await db.execute('INSERT INTO complaint_messages (complaint_id, sender_id, sender_role, body, file_id, is_internal) VALUES (?, ?, ?, ?, ?, ?)', [
    message.complaintId,
    message.senderId,
    message.senderRole,
    message.body,
    message.fileId,
    message.isInternal ? 1 : 0,
  ]);
}

export async function listMessages(db: Queryable, complaintId: number, options: { withInternal: boolean }): Promise<ComplaintMessage[]> {
  const [rows] = await db.query<RowDataPacket[]>(
    `SELECT m.id, m.sender_role, u.full_name, m.body, f.public_id AS file_id, m.is_internal, m.created_at
       FROM complaint_messages m JOIN users u ON u.id = m.sender_id LEFT JOIN files f ON f.id = m.file_id
      WHERE m.complaint_id = ? ${options.withInternal ? '' : 'AND m.is_internal = 0'} ORDER BY m.id`,
    [complaintId],
  );
  return rows.map((row) => ({
    id: row.id,
    senderRole: row.sender_role,
    senderName: row.full_name,
    body: row.body,
    fileId: row.file_id,
    isInternal: row.is_internal === 1,
    createdAt: row.created_at,
  }));
}

/** An order this person takes part in: as its customer, its pharmacy after accepting, or its rider after accepting. */
export async function findOwnRequest(db: Queryable, userId: number, requestPublicId: string): Promise<number | undefined> {
  const [rows] = await db.execute<RowDataPacket[]>(
    `SELECT r.id FROM medicine_requests r WHERE r.public_id = ? AND (r.customer_id = ?
        OR EXISTS (SELECT 1 FROM pharmacy_request_reservations v JOIN pharmacies p ON p.id = v.pharmacy_id WHERE v.request_id = r.id AND p.owner_user_id = ?)
        OR EXISTS (SELECT 1 FROM rider_assignments a JOIN riders d ON d.id = a.rider_id WHERE a.request_id = r.id AND d.user_id = ? AND a.status IN ('accepted', 'completed', 'released')))`,
    [requestPublicId, userId, userId, userId],
  );
  return rows[0]?.id as number | undefined;
}
