import { logger } from '../config/logger.js';
import { anonymiseAddresses } from '../repositories/address.repository.js';
import { insertAudit } from '../repositories/audit.repository.js';
import { deleteUnusedFiles } from '../repositories/file.repository.js';
import { hasOpenRequests } from '../repositories/request.repository.js';
import { closeAllSessions } from '../repositories/session.repository.js';
import {
  anonymiseUser,
  clearUnconfirmedEmail,
  findUserByContact,
  findUserById,
  lockUser,
  setConfirmedContact,
  updateName,
} from '../repositories/user.repository.js';
import type { Client, Identity, User } from '../types/auth.js';
import type { Dependencies } from '../types/dependencies.js';
import { finishedStatuses } from '../types/request.js';
import { maskContact, type Contact } from '../utils/contact.js';
import { AppError } from '../utils/errors.js';
import { withTransaction } from '../utils/transaction.js';
import { confirmPassword, contactInUse } from './auth.service.js';
import { checkCode, checkCodeLimits, prepareCode, sendCode, type CodeSent } from './otp.service.js';
import { protectDemoAccount } from './showcase.service.js';

const fieldOf = (contact: Contact) => (contact.channel === 'sms' ? 'phone' : 'email');

/** The contact now on the account, if its owner has confirmed it. */
function confirmedContact(user: User, channel: Contact['channel']): Contact | undefined {
  const value = channel === 'sms' ? user.phone : user.email;
  const isConfirmed = channel === 'sms' ? user.phoneVerified : user.emailVerified;
  return value && isConfirmed ? { channel, value } : undefined;
}

export async function rename({ db }: Dependencies, { user }: Identity, fullName: string): Promise<User> {
  protectDemoAccount(user.email);
  await updateName(db, user.id, fullName);
  return { ...user, fullName };
}

/**
 * Sends a code to a new contact, or to an email that was never confirmed. Replacing a confirmed contact needs the
 * password, because whoever controls the contact can sign in.
 */
export async function requestContactChange(
  dependencies: Dependencies,
  { user }: Identity,
  contact: Contact,
  currentPassword: string | undefined,
  client: Client,
): Promise<CodeSent> {
  protectDemoAccount(user.email);
  const field = fieldOf(contact);
  const current = confirmedContact(user, contact.channel);
  if (current?.value === contact.value) {
    const message = 'This is already confirmed on your account';
    throw new AppError(400, 'VALIDATION_FAILED', message, [{ field, message }]);
  }
  if (current) await confirmPassword(dependencies, user, currentPassword);
  await checkCodeLimits(dependencies, contact, 'change_contact', client);

  const holder = await findUserByContact(dependencies.db, contact);
  if (holder && holder.id !== user.id && confirmedContact(holder, contact.channel)) throw contactInUse(field);
  const prepared = await withTransaction(dependencies.db, (tx) =>
    prepareCode(tx, { contact, purpose: 'change_contact', userId: user.id, client }),
  );
  return sendCode(dependencies, prepared);
}

export async function confirmContactChange(
  dependencies: Dependencies,
  { user, sessionId }: Identity,
  challengeId: string,
  code: string,
  client: Client,
): Promise<User> {
  const result = await withTransaction(dependencies.db, async (tx) => {
    const check = await checkCode(tx, challengeId, code);
    if (!check.ok) return check.error;
    if (check.purpose !== 'change_contact' || check.userId !== user.id) return new AppError(400, 'OTP_INVALID', 'That code is for something else');

    const { contact } = check;
    const holder = await findUserByContact(tx, contact, { lock: true });
    if (holder && holder.id !== user.id) {
      if (contact.channel === 'sms' || holder.emailVerified) return contactInUse(fieldOf(contact));
      await clearUnconfirmedEmail(tx, holder.id); // the code proves whose address it is
    }
    const replaced = confirmedContact(user, contact.channel);
    await setConfirmedContact(tx, user.id, contact);
    if (replaced) await closeAllSessions(tx, user.id, sessionId);
    await insertAudit(tx, {
      actorId: user.id,
      action: `account.${fieldOf(contact)}_confirmed`,
      entityType: 'user',
      entityId: user.id,
      ...(replaced ? { before: { contact: maskContact(replaced) } } : {}),
      after: { contact: maskContact(contact) },
      ip: client.ip,
    });
    return { replaced, updated: await findUserById(tx, user.id) };
  }).catch((error: { code?: string }) => {
    if (error.code === 'ER_DUP_ENTRY') throw new AppError(409, 'CONTACT_IN_USE', 'This is already used by another account');
    throw error;
  });
  if (result instanceof AppError) throw result;
  if (result.replaced) warnOldContact(dependencies, result.replaced);
  return result.updated!;
}

/** Tells the old contact, so an owner whose account was taken over finds out. The change stands even if this fails. */
function warnOldContact({ sms, email }: Dependencies, old: Contact): void {
  const sending =
    old.channel === 'sms'
      ? sms.send({ to: old.value, template: 'contact_changed', values: { what: 'mobile number' } })
      : email.send({
          to: old.value,
          subject: 'Your PharmaChoice email was changed',
          text: 'The email of your PharmaChoice account was changed. If this was not you, contact support.',
        });
  sending.catch((error: unknown) => logger.error({ err: error, channel: old.channel }, 'The old contact could not be told of a change'));
}

/**
 * Closes a customer's account and removes what identifies them. Orders and prescriptions already sent are kept,
 * because pharmacies must keep those records. They then point to an account with no name or contact.
 */
export async function closeAccount(
  dependencies: Dependencies,
  { user }: Identity,
  currentPassword: string | undefined,
  client: Client,
): Promise<void> {
  protectDemoAccount(user.email);
  if (user.roles.some((role) => role !== 'customer')) {
    throw new AppError(403, 'CONTACT_SUPPORT', 'Please contact support to close this kind of account');
  }
  if (!user.passwordHash) {
    const message = 'Add a password first, so we can check that this is you';
    throw new AppError(400, 'WRONG_PASSWORD', message, [{ field: 'currentPassword', message }]);
  }
  await confirmPassword(dependencies, user, currentPassword);
  const storageKeys = await withTransaction(dependencies.db, async (tx) => {
    await lockUser(tx, user.id); // a new request locks the same row, so none can slip in
    if (await hasOpenRequests(tx, user.id, finishedStatuses)) {
      throw new AppError(409, 'ACTIVE_ORDERS', 'You have a request in progress. Cancel it or wait until it is finished');
    }
    const keys = await deleteUnusedFiles(tx, user.id);
    await anonymiseAddresses(tx, user.id);
    await anonymiseUser(tx, user.id);
    await closeAllSessions(tx, user.id);
    await insertAudit(tx, { actorId: user.id, action: 'account.close', entityType: 'user', entityId: user.id, ip: client.ip });
    return keys;
  });
  const removed = await Promise.allSettled(storageKeys.map((key) => dependencies.storage.remove(key)));
  for (const result of removed) if (result.status === 'rejected') logger.error({ err: result.reason }, 'An unused file could not be removed');
}
