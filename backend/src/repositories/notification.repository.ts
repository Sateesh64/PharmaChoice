import type { ResultSetHeader, RowDataPacket } from 'mysql2/promise';
import { notificationPolicy } from '../config/notificationPolicy.js';
import type { Queryable } from '../types/dependencies.js';

/** A message for one person. Never put a medicine, a delivery code or a reason that somebody typed in it: it can appear on a locked screen. */
export interface NewNotification {
  userId: number;
  requestId: number | null;
  type: string;
  title: string;
  body: string;
  link: string | null;
  push: boolean;
  email: boolean;
}

export async function insertNotification(db: Queryable, note: NewNotification): Promise<number> {
  const [result] = await db.execute<ResultSetHeader>(
    `INSERT INTO notifications (user_id, request_id, type, title, body, link, push_status, email_status, next_send_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, IF(?, NOW(3), NULL))`,
    [
      note.userId,
      note.requestId,
      note.type,
      note.title,
      note.body,
      note.link,
      note.push ? 'waiting' : 'not_sent',
      note.email ? 'waiting' : 'not_sent',
      note.push || note.email ? 1 : 0,
    ],
  );
  return result.insertId;
}

export interface Notification {
  id: number;
  type: string;
  title: string;
  body: string;
  link: string | null;
  readAt: Date | null;
  createdAt: Date;
}

export async function listNotifications(
  db: Queryable,
  userId: number,
  { onlyUnread, before, limit }: { onlyUnread: boolean; before?: number | undefined; limit: number },
): Promise<Notification[]> {
  const [rows] = await db.query<RowDataPacket[]>(
    `SELECT id, type, title, body, link, read_at, created_at FROM notifications
      WHERE user_id = ? ${onlyUnread ? 'AND read_at IS NULL' : ''} ${before ? 'AND id < ?' : ''} ORDER BY id DESC LIMIT ?`,
    [userId, ...(before ? [before] : []), limit],
  );
  return rows.map((row) => ({
    id: row.id,
    type: row.type,
    title: row.title,
    body: row.body,
    link: row.link,
    readAt: row.read_at,
    createdAt: row.created_at,
  }));
}

export async function countUnread(db: Queryable, userId: number): Promise<number> {
  const [rows] = await db.execute<RowDataPacket[]>('SELECT COUNT(*) AS n FROM notifications WHERE user_id = ? AND read_at IS NULL', [userId]);
  return rows[0]!.n as number;
}

/** Without ids, all of them. The user is always part of the condition, so nobody can change another person's. */
export async function markRead(db: Queryable, userId: number, ids?: number[]): Promise<void> {
  await db.query(`UPDATE notifications SET read_at = NOW(3) WHERE user_id = ? AND read_at IS NULL ${ids ? 'AND id IN (?)' : ''}`, [userId, ...(ids ? [ids] : [])]);
}

const chatType = (channel: string) => `chat.${channel}`;

export async function hasUnreadChatNote(db: Queryable, userId: number, requestId: number, channel: string): Promise<boolean> {
  const [rows] = await db.execute<RowDataPacket[]>('SELECT 1 FROM notifications WHERE user_id = ? AND request_id = ? AND type = ? AND read_at IS NULL LIMIT 1', [
    userId,
    requestId,
    chatType(channel),
  ]);
  return rows.length > 0;
}

export async function markChatNotesRead(db: Queryable, userId: number, requestId: number, channel: string): Promise<boolean> {
  const [result] = await db.execute<ResultSetHeader>(
    'UPDATE notifications SET read_at = NOW(3) WHERE user_id = ? AND request_id = ? AND type = ? AND read_at IS NULL',
    [userId, requestId, chatType(channel)],
  );
  return result.affectedRows > 0;
}

/** An offer that somebody took or that ended is no longer news for any of the riders who were asked. */
export async function markOfferNotesRead(db: Queryable, requestId: number): Promise<void> {
  await db.execute("UPDATE notifications SET read_at = NOW(3) WHERE request_id = ? AND type = 'offer.sent' AND read_at IS NULL", [requestId]);
}

export async function deleteOldNotifications(db: Queryable, olderThanDays: number, limit: number): Promise<number> {
  const [result] = await db.query<ResultSetHeader>('DELETE FROM notifications WHERE created_at < NOW(3) - INTERVAL ? DAY LIMIT ?', [olderThanDays, limit]);
  return result.affectedRows;
}

// ---------------------------------------------------------------- Sending by push and email

export interface WaitingMessage {
  id: number;
  userId: number;
  type: string;
  title: string;
  body: string;
  link: string | null;
  needsPush: boolean;
  needsEmail: boolean;
  /** Only a confirmed address of an active account. */
  email: string | null;
  ageSeconds: number;
}

/** Takes messages that are due. Until the next try, no other server takes them, so nobody gets one twice in normal work. */
export async function claimMessages(db: Queryable, limit: number): Promise<WaitingMessage[]> {
  const [rows] = await db.query<RowDataPacket[]>(
    `SELECT n.*, u.email, u.email_verified_at, u.status, TIMESTAMPDIFF(SECOND, n.created_at, NOW(3)) AS age
       FROM notifications n JOIN users u ON u.id = n.user_id WHERE n.next_send_at <= NOW(3) ORDER BY n.next_send_at LIMIT ? FOR UPDATE OF n SKIP LOCKED`,
    [limit],
  );
  if (!rows.length) return [];
  await db.query('UPDATE notifications SET send_tries = send_tries + 1, next_send_at = NOW(3) + INTERVAL ? SECOND WHERE id IN (?)', [
    notificationPolicy.retrySeconds,
    rows.map((row) => row.id),
  ]);
  return rows.map((row) => ({
    id: row.id,
    userId: row.user_id,
    type: row.type,
    title: row.title,
    body: row.body,
    link: row.link,
    needsPush: row.push_status === 'waiting',
    needsEmail: row.email_status === 'waiting',
    email: row.email && row.email_verified_at && row.status === 'active' ? row.email : null,
    ageSeconds: Number(row.age),
  }));
}

export type SendResult = 'sent' | 'not_sent' | 'failed' | 'again';

/** "again" is tried once more until the last try, which then counts as failed. MySQL applies SET from left to right. */
export async function saveSendResult(db: Queryable, id: number, result: { push?: SendResult; email?: SendResult }): Promise<void> {
  const next = (value: SendResult | undefined, column: string) => (value === undefined ? column : value === 'again' ? `IF(send_tries >= ${notificationPolicy.maxTries}, 'failed', 'waiting')` : `'${value}'`);
  await db.execute(
    `UPDATE notifications SET push_status = ${next(result.push, 'push_status')}, email_status = ${next(result.email, 'email_status')},
            next_send_at = IF(push_status = 'waiting' OR email_status = 'waiting', next_send_at, NULL) WHERE id = ?`,
    [id],
  );
}

// ---------------------------------------------------------------- Browsers that take push messages

/** A browser belongs to the person who used it last. */
export async function savePushDevice(db: Queryable, device: { userId: number; sessionId: string; token: string }): Promise<void> {
  await db.execute(
    'INSERT INTO push_devices (user_id, session_id, token) VALUES (?, ?, ?) ON DUPLICATE KEY UPDATE user_id = VALUES(user_id), session_id = VALUES(session_id)',
    [device.userId, device.sessionId, device.token],
  );
}

export async function removePushDevices(db: Queryable, userId: number, sessionId: string): Promise<void> {
  await db.execute('DELETE FROM push_devices WHERE user_id = ? AND session_id = ?', [userId, sessionId]);
}

export async function removePushToken(db: Queryable, token: string): Promise<void> {
  await db.execute('DELETE FROM push_devices WHERE token = ?', [token]);
}

/** Only browsers that are still signed in. */
export async function listPushTokens(db: Queryable, userId: number): Promise<string[]> {
  const [rows] = await db.query<RowDataPacket[]>(
    `SELECT p.token FROM push_devices p WHERE p.user_id = ? AND EXISTS (SELECT 1 FROM user_sessions s
        WHERE s.family_id = p.session_id AND s.user_id = p.user_id AND s.revoked_at IS NULL AND s.expires_at > NOW(3)) ORDER BY p.updated_at DESC LIMIT ?`,
    [userId, notificationPolicy.devicesPerPerson],
  );
  return rows.map((row) => row.token as string);
}

/** Browsers whose sign-in has ended. */
export async function deleteOldPushDevices(db: Queryable, limit: number): Promise<number> {
  const [result] = await db.query<ResultSetHeader>(
    `DELETE FROM push_devices WHERE NOT EXISTS (SELECT 1 FROM user_sessions s
        WHERE s.family_id = push_devices.session_id AND s.revoked_at IS NULL AND s.expires_at > NOW(3)) LIMIT ?`,
    [limit],
  );
  return result.affectedRows;
}

// ---------------------------------------------------------------- Announcements

export const audiences = ['customers', 'pharmacies', 'riders'] as const;
export type Audience = (typeof audiences)[number];

export interface Announcement {
  id: number;
  publicId: string;
  audience: Audience;
  title: string;
  body: string;
  recipients: number | null;
  createdBy: string;
  createdAt: Date;
}

export async function insertAnnouncement(db: Queryable, announcement: { publicId: string; audience: Audience; title: string; body: string; createdBy: number }): Promise<number> {
  const [result] = await db.execute<ResultSetHeader>('INSERT INTO announcements (public_id, audience, title, body, created_by) VALUES (?, ?, ?, ?, ?)', [
    announcement.publicId,
    announcement.audience,
    announcement.title,
    announcement.body,
    announcement.createdBy,
  ]);
  return result.insertId;
}

const SELECT_ANNOUNCEMENT = 'SELECT a.*, u.full_name FROM announcements a JOIN users u ON u.id = a.created_by';
const toAnnouncement = (row: RowDataPacket): Announcement => ({
  id: row.id,
  publicId: row.public_id,
  audience: row.audience,
  title: row.title,
  body: row.body,
  recipients: row.recipients,
  createdBy: row.full_name,
  createdAt: row.created_at,
});

export async function findAnnouncement(db: Queryable, id: number): Promise<Announcement> {
  const [rows] = await db.execute<RowDataPacket[]>(`${SELECT_ANNOUNCEMENT} WHERE a.id = ?`, [id]);
  return toAnnouncement(rows[0]!);
}

export async function listAnnouncements(db: Queryable, page: { offset: number; limit: number }): Promise<Announcement[]> {
  const [rows] = await db.query<RowDataPacket[]>(`${SELECT_ANNOUNCEMENT} ORDER BY a.id DESC LIMIT ? OFFSET ?`, [page.limit, page.offset]);
  return rows.map(toAnnouncement);
}

/** One notification for every active account of this role, in one statement. */
export async function handOutAnnouncement(db: Queryable, announcement: Announcement, role: string): Promise<number> {
  const [result] = await db.execute<ResultSetHeader>(
    `INSERT INTO notifications (user_id, type, title, body, push_status, next_send_at)
     SELECT u.id, 'announcement', ?, ?, 'waiting', NOW(3) FROM users u JOIN user_roles x ON x.user_id = u.id JOIN roles r ON r.id = x.role_id
      WHERE r.code = ? AND u.status = 'active'`,
    [announcement.title, announcement.body, role],
  );
  await db.execute('UPDATE announcements SET recipients = ? WHERE id = ?', [result.affectedRows, announcement.id]);
  return result.affectedRows;
}
