import { ulid } from 'ulid';
import { authPolicy } from '../config/authPolicy.js';
import { env } from '../config/env.js';
import { logger } from '../config/logger.js';
import { insertAudit } from '../repositories/audit.repository.js';
import { findBusinessOf } from '../repositories/business.repository.js';
import * as monitor from '../repositories/monitor.repository.js';
import { findRiderOf } from '../repositories/rider.repository.js';
import { closeAllSessions } from '../repositories/session.repository.js';
import * as users from '../repositories/user.repository.js';
import type { Client, User, UserStatus } from '../types/auth.js';
import type { Dependencies, Queryable } from '../types/dependencies.js';
import { keyedHash, sameHash } from '../utils/crypto.js';
import { AppError, notFound } from '../utils/errors.js';
import { readInvitation, signInvitation } from '../utils/tokens.js';
import { withTransaction } from '../utils/transaction.js';
import { canClaimEmail, confirmPassword, contactInUse } from './auth.service.js';
import { limitUse } from './limit.service.js';
import { orderView } from './monitor.service.js';
import { hashPassword } from './password.service.js';
import { protectDemoAccount } from './showcase.service.js';
import { publicUser } from './user.view.js';

const noAccount = () => notFound('This account was not found');

// ---------------------------------------------------------------- Customers

interface PeopleSearch {
  q?: string | undefined;
  status?: UserStatus | undefined;
  cursor: number;
  limit: number;
}

async function list({ db }: Dependencies, role: 'customer' | 'admin', { cursor, limit, ...search }: PeopleSearch) {
  const found = await users.listUsers(db, { ...search, role, offset: cursor, limit: limit + 1 });
  return { items: found.slice(0, limit).map(publicUser), nextCursor: found.length > limit ? String(cursor + limit) : null };
}
export const listCustomers = (dependencies: Dependencies, search: PeopleSearch) => list(dependencies, 'customer', search);
export const listAdmins = (dependencies: Dependencies, search: PeopleSearch) => list(dependencies, 'admin', search);

export async function getCustomer({ db }: Dependencies, admin: User, publicId: string, client: Client) {
  const user = await users.findUserByPublicId(db, publicId);
  if (!user?.roles.includes('customer')) throw notFound('This customer was not found');
  await insertAudit(db, { actorId: admin.id, action: 'customer.view', entityType: 'user', entityId: user.id, ip: client.ip });
  return {
    user: publicUser(user),
    totals: await monitor.sumCustomer(db, user.id),
    requests: (await monitor.searchOrders(db, { customerId: user.id, limit: 50 })).map(orderView),
  };
}

// ---------------------------------------------------------------- Suspending an account

/** A pharmacy or rider at work holds other people's orders. Their own page gives those back first. */
async function requireIdle(tx: Queryable, user: User): Promise<void> {
  const works = (await findBusinessOf(tx, user.id))?.verificationStatus === 'approved' || (await findRiderOf(tx, user.id))?.verificationStatus === 'approved';
  if (works) throw new AppError(409, 'SUSPEND_WORK_FIRST', 'Suspend the pharmacy or rider first, under Pharmacies or Riders. That also gives back their orders');
}

/** A suspended person is signed out everywhere at once and cannot sign in. Orders that are under way go on. */
export async function setStatus(dependencies: Dependencies, admin: User, publicId: string, input: { status: 'active' | 'suspended'; reason: string }, client: Client) {
  const { db, sms } = dependencies;
  const target = await users.findUserByPublicId(db, publicId);
  if (!target) throw noAccount();
  if (input.status === 'suspended') protectDemoAccount(target.email);
  if (target.id === admin.id) throw new AppError(409, 'OWN_ACCOUNT', 'You cannot suspend yourself. Ask another administrator');
  const changed = await withTransaction(db, async (tx) => {
    // Both rows in the same order, so two administrators who suspend each other cannot both succeed.
    for (const id of [admin.id, target.id].toSorted((a, b) => a - b)) await users.lockUser(tx, id);
    if ((await users.findUserById(tx, admin.id, { lock: true }))?.status !== 'active') throw new AppError(403, 'ACCOUNT_SUSPENDED', 'This account is suspended');
    const user = (await users.findUserById(tx, target.id, { lock: true }))!;
    if (user.status === input.status) return undefined;
    if (user.status !== 'active' && user.status !== 'suspended') throw new AppError(409, 'WRONG_STATUS', 'This account was never confirmed, or it is closed');
    if (input.status === 'suspended') {
      await requireIdle(tx, user);
      await closeAllSessions(tx, user.id);
    }
    await users.setStatus(tx, user.id, input.status);
    await insertAudit(tx, {
      actorId: admin.id,
      action: input.status === 'suspended' ? 'account.suspend' : 'account.reactivate',
      entityType: 'user',
      entityId: user.id,
      before: { status: user.status },
      after: { status: input.status, reason: input.reason },
      ip: client.ip,
    });
    return user;
  });
  if (changed?.phone) {
    await sms
      .send({ to: changed.phone, template: 'account_status', values: { status: input.status === 'suspended' ? 'suspended' : 'open again' } })
      .catch((error: unknown) => logger.error({ err: error }, 'A person could not be told about their account'));
  }
  return publicUser((await users.findUserByPublicId(db, publicId))!);
}

// ---------------------------------------------------------------- New administrators

/** Includes the contacts, so an invitation that went to a wrong address stops working when it is corrected. */
const invitationFingerprint = (user: User) => keyedHash(`invitation:${user.publicId}:${user.email ?? ''}:${user.phone ?? ''}:${user.passwordHash ?? ''}`);

/**
 * Adds an administrator who still has to accept. The link in the email proves the address, and the code at the first
 * sign-in proves the mobile number. Inviting the same number again replaces an invitation nobody accepted.
 */
export async function inviteAdmin(
  dependencies: Dependencies,
  admin: User,
  input: { fullName: string; phone: string; email: string; currentPassword: string },
  client: Client,
) {
  const { db, redis, email } = dependencies;
  await confirmPassword(dependencies, admin, input.currentPassword);
  await limitUse(redis, { name: 'admin-invitation', subject: admin.publicId, max: authPolicy.invitationsPerDay, seconds: 86_400 });
  const { fullName, phone } = input;
  const details = { fullName, phone, email: input.email, passwordHash: null };
  const invited = await withTransaction(db, async (tx) => {
    const samePhone = await users.findUserByContact(tx, { channel: 'sms', value: phone }, { lock: true });
    if (samePhone && samePhone.status !== 'pending') throw contactInUse('phone');
    const sameEmail = await users.findUserByContact(tx, { channel: 'email', value: input.email }, { lock: true });
    if (sameEmail && !canClaimEmail(sameEmail)) throw contactInUse('email');
    if (sameEmail && sameEmail.id !== samePhone?.id) await users.clearUnconfirmedEmail(tx, sameEmail.id);
    let id = samePhone?.id;
    if (id) await users.replacePendingUser(tx, id, details);
    else id = await users.insertUser(tx, { publicId: ulid(), ...details });
    await users.setOnlyRole(tx, id, 'admin');
    await insertAudit(tx, { actorId: admin.id, action: 'admin.invite', entityType: 'user', entityId: id, after: { fullName }, ip: client.ip });
    return (await users.findUserById(tx, id))!;
  }).catch((error: { code?: string; sqlMessage?: string }) => {
    if (error.code === 'ER_DUP_ENTRY') throw contactInUse(error.sqlMessage?.includes('uq_users_email') ? 'email' : 'phone');
    throw error;
  });
  // After the # a browser keeps the token to itself, so it does not appear in the log of any server.
  const link = `${env.PUBLIC_WEB_ORIGIN}/admin-invitation#${signInvitation(invited.publicId, invitationFingerprint(invited))}`;
  await email
    .send({
      to: input.email,
      subject: 'You are invited to manage PharmaChoice',
      text: `${admin.fullName} invites you as an administrator. Choose your password within ${authPolicy.invitationHours} hours: ${link}`,
    })
    .catch((error: unknown) => {
      logger.error({ err: error }, 'An invitation could not be sent');
      throw new AppError(503, 'NOT_SENT', 'The invitation could not be sent. Please invite this person again in a few minutes');
    });
  return publicUser(invited);
}

/** Only for an invitation that nobody has accepted. Its link stops working. */
export async function withdrawInvitation({ db }: Dependencies, admin: User, publicId: string, client: Client): Promise<void> {
  await withTransaction(db, async (tx) => {
    const user = await users.findUserByPublicId(tx, publicId, { lock: true });
    if (!user?.roles.includes('admin')) throw notFound('This invitation was not found');
    if (user.status !== 'pending') throw new AppError(409, 'WRONG_STATUS', 'This invitation was already accepted. Suspend the account instead');
    await users.anonymiseUser(tx, user.id);
    await insertAudit(tx, { actorId: admin.id, action: 'admin.withdraw_invitation', entityType: 'user', entityId: user.id, ip: client.ip });
  });
}

/** The new administrator chooses a password and can then sign in, with a code to the mobile number. */
export async function acceptInvitation({ db }: Dependencies, token: string, newPassword: string, client: Client): Promise<void> {
  const expired = () => new AppError(410, 'TOKEN_EXPIRED', 'This invitation has expired or was used already. Ask for a new one');
  const claims = readInvitation(token);
  if (!claims) throw expired();
  const passwordHash = await hashPassword(newPassword);
  await withTransaction(db, async (tx) => {
    const user = await users.findUserByPublicId(tx, claims.userId, { lock: true });
    if (user?.status !== 'pending' || !user.roles.includes('admin') || !sameHash(claims.fingerprint, invitationFingerprint(user))) throw expired();
    await users.acceptInvitation(tx, user.id, passwordHash);
    await insertAudit(tx, { actorId: user.id, action: 'admin.accept_invitation', entityType: 'user', entityId: user.id, ip: client.ip });
  });
}
