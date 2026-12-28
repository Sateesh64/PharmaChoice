import type { ResultSetHeader, RowDataPacket } from 'mysql2/promise';
import { authPolicy } from '../config/authPolicy.js';
import type { Role, User, UserStatus } from '../types/auth.js';
import type { Queryable } from '../types/dependencies.js';
import type { Contact } from '../utils/contact.js';

const SELECT_USER = `
  SELECT u.id, u.public_id, u.full_name, u.phone, u.email, u.password_hash, u.phone_verified_at, u.email_verified_at,
         u.status, u.created_at, (u.locked_until IS NOT NULL AND u.locked_until > NOW(3)) AS is_locked,
         (SELECT GROUP_CONCAT(r.code ORDER BY ur.is_primary DESC, r.id)
            FROM user_roles ur JOIN roles r ON r.id = ur.role_id WHERE ur.user_id = u.id) AS roles
    FROM users u`;

function toUser(row: RowDataPacket): User {
  return {
    id: row.id,
    publicId: row.public_id,
    fullName: row.full_name,
    phone: row.phone,
    email: row.email,
    passwordHash: row.password_hash,
    phoneVerified: row.phone_verified_at !== null,
    emailVerified: row.email_verified_at !== null,
    isLocked: row.is_locked === 1,
    status: row.status,
    roles: row.roles ? (String(row.roles).split(',') as Role[]) : [],
    createdAt: row.created_at,
  };
}

async function findOne(db: Queryable, where: string, values: (string | number)[], lock: boolean): Promise<User | undefined> {
  const [rows] = await db.execute<RowDataPacket[]>(`${SELECT_USER} WHERE ${where}${lock ? ' FOR UPDATE OF u' : ''}`, values);
  return rows[0] ? toUser(rows[0]) : undefined;
}

export const findUserByContact = (db: Queryable, contact: Contact, options = { lock: false }) =>
  findOne(db, contact.channel === 'sms' ? 'u.phone = ?' : 'u.email = ?', [contact.value], options.lock);

export const findUserById = (db: Queryable, id: number, options = { lock: false }) => findOne(db, 'u.id = ?', [id], options.lock);

export const findUserByPublicId = (db: Queryable, publicId: string, options = { lock: false }) =>
  findOne(db, 'u.public_id = ?', [publicId], options.lock);

/** Finds the user only while the session they signed in with is still open. */
export const findUserInSession = (db: Queryable, publicId: string, sessionId: string) =>
  findOne(
    db,
    `u.public_id = ? AND EXISTS (SELECT 1 FROM user_sessions s
       WHERE s.family_id = ? AND s.user_id = u.id AND s.revoked_at IS NULL AND s.expires_at > NOW(3))`,
    [publicId, sessionId],
    false,
  );

/**
 * Makes changes for one user wait for each other. Call it first in a transaction: MySQL fixes what a transaction can
 * see at its first ordinary read, so everything read after this includes what the previous change saved.
 */
export async function lockUser(db: Queryable, id: number): Promise<UserStatus | undefined> {
  const [rows] = await db.execute<RowDataPacket[]>('SELECT status FROM users WHERE id = ? FOR UPDATE', [id]);
  return rows[0]?.status as UserStatus | undefined;
}

export interface NewUser {
  publicId: string;
  fullName: string;
  phone: string;
  email: string;
  passwordHash: string | null;
}

export async function insertUser(db: Queryable, user: NewUser): Promise<number> {
  const [result] = await db.execute<ResultSetHeader>(
    'INSERT INTO users (public_id, full_name, phone, email, password_hash) VALUES (?, ?, ?, ?, ?)',
    [user.publicId, user.fullName, user.phone, user.email, user.passwordHash],
  );
  return result.insertId;
}

/** Someone registered this number but never confirmed it. The new registration replaces what they typed. */
export async function replacePendingUser(db: Queryable, id: number, user: Omit<NewUser, 'publicId'>): Promise<void> {
  await db.execute(
    "UPDATE users SET full_name = ?, phone = ?, email = ?, password_hash = ?, failed_logins = 0, locked_until = NULL WHERE id = ? AND status = 'pending'",
    [user.fullName, user.phone, user.email, user.passwordHash, id],
  );
}

/** Frees an email address that its holder never confirmed. */
export async function clearUnconfirmedEmail(db: Queryable, id: number): Promise<void> {
  await db.execute('UPDATE users SET email = NULL WHERE id = ? AND email_verified_at IS NULL', [id]);
}

export async function updateName(db: Queryable, id: number, fullName: string): Promise<void> {
  await db.execute('UPDATE users SET full_name = ? WHERE id = ?', [fullName, id]);
}

/** Saves a contact that its owner has just confirmed with a code. */
export async function setConfirmedContact(db: Queryable, id: number, contact: Contact): Promise<void> {
  const column = contact.channel === 'sms' ? 'phone' : 'email';
  await db.execute(`UPDATE users SET ${column} = ?, ${column}_verified_at = NOW(3) WHERE id = ?`, [contact.value, id]);
}

/** The row stays, because past orders and audit records point to it. Nothing in it identifies the person. */
export async function anonymiseUser(db: Queryable, id: number): Promise<void> {
  await db.execute(
    `UPDATE users SET full_name = 'Deleted account', phone = NULL, email = NULL, password_hash = NULL, phone_verified_at = NULL,
            email_verified_at = NULL, status = 'deleted' WHERE id = ?`,
    [id],
  );
}

/** Gives the user exactly this one role. */
export async function setOnlyRole(db: Queryable, userId: number, role: Role): Promise<void> {
  await db.execute('DELETE FROM user_roles WHERE user_id = ?', [userId]);
  await db.execute('INSERT INTO user_roles (user_id, role_id, is_primary) SELECT ?, id, 1 FROM roles WHERE code = ?', [userId, role]);
}

export async function activateUser(db: Queryable, id: number): Promise<void> {
  await db.execute("UPDATE users SET status = 'active', phone_verified_at = NOW(3) WHERE id = ? AND status = 'pending'", [id]);
}

/** An administrator opens the invitation that was sent to their email. */
export async function acceptInvitation(db: Queryable, id: number, passwordHash: string): Promise<void> {
  await db.execute("UPDATE users SET status = 'active', email_verified_at = NOW(3), password_hash = ? WHERE id = ? AND status = 'pending'", [passwordHash, id]);
}

/** The code sent to it was right, so the number belongs to this person. */
export async function confirmPhone(db: Queryable, id: number): Promise<void> {
  await db.execute('UPDATE users SET phone_verified_at = COALESCE(phone_verified_at, NOW(3)) WHERE id = ?', [id]);
}

export async function setStatus(db: Queryable, id: number, status: 'active' | 'suspended'): Promise<void> {
  await db.execute('UPDATE users SET status = ? WHERE id = ?', [status, id]);
}

export async function listUsers(
  db: Queryable,
  search: { role: Role; q?: string | undefined; status?: UserStatus | undefined; offset: number; limit: number },
): Promise<User[]> {
  const where = ['EXISTS (SELECT 1 FROM user_roles x JOIN roles y ON y.id = x.role_id WHERE x.user_id = u.id AND y.code = ?)'];
  const values: (string | number)[] = [search.role];
  if (search.status) {
    where.push('u.status = ?');
    values.push(search.status);
  }
  if (search.q) {
    where.push('(LOCATE(?, u.full_name) > 0 OR LOCATE(?, u.email) > 0 OR LOCATE(?, u.phone) > 0)');
    values.push(search.q, search.q, search.q.replace(/[\s-]/g, ''));
  }
  const [rows] = await db.query<RowDataPacket[]>(`${SELECT_USER} WHERE ${where.join(' AND ')} ORDER BY u.id DESC LIMIT ? OFFSET ?`, [...values, search.limit, search.offset]);
  return rows.map(toUser);
}

/** Counts a wrong password in one statement, so tries made at the same moment are all counted. MySQL applies SET from left to right. */
export async function countFailedLogin(db: Queryable, id: number): Promise<void> {
  await db.execute(
    `UPDATE users
        SET failed_logins = failed_logins + 1,
            locked_until  = IF(failed_logins >= ?, NOW(3) + INTERVAL ? MINUTE, locked_until),
            failed_logins = IF(failed_logins >= ?, 0, failed_logins)
      WHERE id = ? AND (locked_until IS NULL OR locked_until <= NOW(3))`,
    [authPolicy.password.maxFailures, authPolicy.password.lockMinutes, authPolicy.password.maxFailures, id],
  );
}

export async function clearFailedLogins(db: Queryable, id: number): Promise<void> {
  await db.execute('UPDATE users SET failed_logins = 0, locked_until = NULL WHERE id = ?', [id]);
}

export async function updatePassword(db: Queryable, id: number, passwordHash: string): Promise<void> {
  await db.execute('UPDATE users SET password_hash = ?, failed_logins = 0, locked_until = NULL WHERE id = ?', [passwordHash, id]);
}
