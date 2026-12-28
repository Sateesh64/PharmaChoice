import { ulid } from 'ulid';
import { authPolicy } from '../config/authPolicy.js';
import { env } from '../config/env.js';
import { requestPolicy } from '../config/requestPolicy.js';
import { isDemoEmail } from '../config/showcase.js';
import { insertAudit } from '../repositories/audit.repository.js';
import { closeAllSessions } from '../repositories/session.repository.js';
import {
  activateUser,
  clearFailedLogins,
  clearUnconfirmedEmail,
  confirmPhone,
  countFailedLogin,
  findUserByContact,
  findUserById,
  findUserByPublicId,
  insertUser,
  replacePendingUser,
  setOnlyRole,
  updatePassword,
} from '../repositories/user.repository.js';
import type { Client, Identity, Role, User } from '../types/auth.js';
import type { Dependencies } from '../types/dependencies.js';
import type { Contact } from '../utils/contact.js';
import { keyedHash, sameHash } from '../utils/crypto.js';
import { AppError } from '../utils/errors.js';
import { readResetToken, signResetToken } from '../utils/tokens.js';
import { withTransaction } from '../utils/transaction.js';
import { checkCode, checkCodeLimits, prepareCode, sendCode, sendCodeQuietly, type CodeSent } from './otp.service.js';
import { hashPassword, passwordMatches } from './password.service.js';
import { clearUse, countUse } from './limit.service.js';
import { openSession, type OpenedSession } from './session.service.js';
import { protectDemoAccount } from './showcase.service.js';

const isAdmin = (user: User) => user.roles.includes('admin');

const badCredentials = () => new AppError(401, 'BAD_CREDENTIALS', 'The mobile number, email or password is not right');
const suspended = () => new AppError(403, 'ACCOUNT_SUSPENDED', 'This account is suspended. Please contact support');
const locked = () =>
  new AppError(
    423,
    'ACCOUNT_LOCKED',
    `Too many wrong passwords. Wait ${authPolicy.password.lockMinutes} minutes, or sign in with a code`,
    undefined,
    authPolicy.password.lockMinutes * 60,
  );
export const contactInUse = (field: 'phone' | 'email') => {
  const message = `This ${field === 'phone' ? 'mobile number' : 'email'} is already used by another account`;
  return new AppError(409, 'CONTACT_IN_USE', message, [{ field, message }]);
};

async function limitSignInTries({ redis }: Dependencies, client: Client): Promise<void> {
  const use = await countUse(redis, { name: 'sign-in-address', subject: client.ip, max: authPolicy.signInTriesPerAddress, seconds: 900 });
  if (use.exceeded) throw new AppError(429, 'RATE_LIMITED', 'Too many tries. Please wait a few minutes', undefined, use.resetSeconds);
}

// ---------------------------------------------------------------- Registration

export interface Registration {
  fullName: string;
  phone: string;
  email: string;
  password?: string | undefined;
  role: Exclude<Role, 'admin'>;
  acceptedPrivacyVersion: string;
}

/** Nobody can keep an address they never confirmed, so a stranger cannot block its real owner for long. */
export const canClaimEmail = (holder: User) =>
  !holder.emailVerified &&
  (holder.status === 'pending' || Date.now() - holder.createdAt.getTime() > requestPolicy.unconfirmedEmailHoldHours * 3_600_000);

/** Saves an unconfirmed account and texts a code. The account opens only when the code is entered. */
export async function register(dependencies: Dependencies, input: Registration, client: Client): Promise<CodeSent> {
  const phone: Contact = { channel: 'sms', value: input.phone };
  await checkCodeLimits(dependencies, phone, 'register', client);
  const passwordHash = input.password ? await hashPassword(input.password) : null;
  const details = { fullName: input.fullName, phone: input.phone, email: input.email, passwordHash };

  const prepared = await withTransaction(dependencies.db, async (tx) => {
    const samePhone = await findUserByContact(tx, phone, { lock: true });
    if (samePhone && samePhone.status !== 'pending') throw contactInUse('phone');
    const sameEmail = await findUserByContact(tx, { channel: 'email', value: input.email }, { lock: true });
    if (sameEmail && !canClaimEmail(sameEmail)) throw contactInUse('email');
    if (sameEmail && sameEmail.id !== samePhone?.id) await clearUnconfirmedEmail(tx, sameEmail.id);

    let userId = samePhone?.id;
    if (userId) await replacePendingUser(tx, userId, details);
    else userId = await insertUser(tx, { publicId: ulid(), ...details });

    await setOnlyRole(tx, userId, input.role);
    await insertAudit(tx, {
      actorId: userId,
      action: 'account.register',
      entityType: 'user',
      entityId: userId,
      after: { role: input.role, acceptedPrivacyVersion: input.acceptedPrivacyVersion },
      ip: client.ip,
    });
    return prepareCode(tx, { contact: phone, purpose: 'register', userId, client });
  }).catch((error: { code?: string; sqlMessage?: string }) => {
    // Two people registered the same contact at the same moment. The unique index let one through.
    if (error.code === 'ER_DUP_ENTRY') throw contactInUse(error.sqlMessage?.includes('uq_users_email') ? 'email' : 'phone');
    throw error;
  });
  return sendCode(dependencies, prepared);
}

// ---------------------------------------------------------------- Codes

/** Codes go only to a contact the owner has confirmed. Otherwise a mistyped email would let a stranger in. */
function mayReceiveCode(user: User | undefined, contact: Contact, purpose: 'login' | 'reset_password'): user is User {
  if (user?.status !== 'active') return false;
  if (!(contact.channel === 'sms' ? user.phoneVerified : user.emailVerified)) return false;
  // An administrator needs two separate proofs: a password (reset by email only), then a code by text.
  if (isAdmin(user)) return purpose === 'reset_password' && contact.channel === 'email';
  return true;
}

export async function requestCode(
  dependencies: Dependencies,
  contact: Contact,
  purpose: 'login' | 'reset_password',
  client: Client,
): Promise<CodeSent> {
  await checkCodeLimits(dependencies, contact, purpose, client);
  const user = await findUserByContact(dependencies.db, contact);
  const prepared = await withTransaction(dependencies.db, (tx) =>
    prepareCode(tx, { contact, purpose, userId: mayReceiveCode(user, contact, purpose) ? user.id : null, client }),
  );
  return sendCodeQuietly(dependencies, prepared);
}

export interface ResetGrant {
  resetToken: string;
  expiresInSeconds: number;
}

export const passwordFingerprint = (user: User) => keyedHash(`password:${user.publicId}:${user.passwordHash ?? ''}`);

export type VerifiedCode = { kind: 'session'; session: OpenedSession } | { kind: 'reset'; grant: ResetGrant };

/** Finishes whatever the code was for: a registration, a sign-in, an administrator's second step, or a password reset. */
export async function verifyCode(dependencies: Dependencies, challengeId: string, code: string, client: Client): Promise<VerifiedCode> {
  await limitSignInTries(dependencies, client);
  const result = await withTransaction(dependencies.db, async (tx): Promise<VerifiedCode | AppError> => {
    const check = await checkCode(tx, challengeId, code);
    if (!check.ok) return check.error;

    if (check.purpose === 'register') await activateUser(tx, check.userId);
    const user = await findUserById(tx, check.userId);
    if (user?.status !== 'active') return suspended();

    switch (check.purpose) {
      case 'reset_password':
        return {
          kind: 'reset',
          grant: {
            resetToken: signResetToken(user.publicId, passwordFingerprint(user)),
            expiresInSeconds: authPolicy.resetTokenMinutes * 60,
          },
        };
      case 'register':
      case 'login':
      case 'second_factor':
        await clearFailedLogins(tx, user.id);
        if (check.purpose === 'second_factor') await confirmPhone(tx, user.id);
        return { kind: 'session', session: await openSession(tx, user, client) };
      case 'change_contact':
        return new AppError(400, 'OTP_INVALID', 'This code is for changing a contact, not for signing in');
    }
  });
  if (result instanceof AppError) throw result;
  return result;
}

// ---------------------------------------------------------------- Passwords

export type SignInResult = { kind: 'session'; session: OpenedSession } | { kind: 'second_factor'; sent: CodeSent };

export async function signIn(dependencies: Dependencies, contact: Contact, password: string, client: Client): Promise<SignInResult> {
  await limitSignInTries(dependencies, client);
  const { db, redis } = dependencies;
  const known = await findUserByContact(db, contact);
  const user = known?.status === 'deleted' ? undefined : known;
  const matches = await passwordMatches(password, user?.passwordHash); // before any check, so every reply takes the same time
  if (user?.isLocked) throw locked();

  if (!matches) {
    if (user) {
      // The password of a shared demo account is public, so a lock would protect nothing and keep other visitors out.
      if (!(env.SHOWCASE_MODE && isDemoEmail(user.email))) await countFailedLogin(db, user.id);
    } else {
      // An unknown contact locks in the same way, so a lock does not reveal that an account exists.
      const { maxFailures, lockMinutes } = authPolicy.password;
      const use = await countUse(redis, { name: 'unknown-sign-in', subject: contact.value, max: maxFailures, seconds: lockMinutes * 60 });
      if (use.exceeded) throw locked();
    }
    throw badCredentials();
  }

  if (user?.status === 'suspended') throw suspended();
  if (user?.status !== 'active') {
    throw new AppError(403, 'NOT_VERIFIED', 'You have not confirmed your mobile number. Register again with the same number to get a new code');
  }

  if (isAdmin(user)) {
    if (!user.phone) throw new AppError(403, 'NOT_VERIFIED', 'This administrator has no mobile number for the second step');
    const phone: Contact = { channel: 'sms', value: user.phone };
    await checkCodeLimits(dependencies, phone, 'second_factor', client);
    const prepared = await withTransaction(db, (tx) => prepareCode(tx, { contact: phone, purpose: 'second_factor', userId: user.id, client }));
    return { kind: 'second_factor', sent: await sendCode(dependencies, prepared) };
  }

  const session = await withTransaction(db, async (tx) => {
    // Many guesses can be checked at the same moment. Look again, so a right guess made after the lock is refused.
    const fresh = await findUserById(tx, user.id, { lock: true });
    if (!fresh || fresh.isLocked || fresh.status !== 'active' || fresh.passwordHash !== user.passwordHash) return undefined;
    await clearFailedLogins(tx, fresh.id);
    return openSession(tx, fresh, client);
  });
  if (!session) throw locked();
  return { kind: 'session', session };
}

/** Works once and signs out every device, in case someone else was using the account. */
export async function resetPassword({ db }: Dependencies, resetToken: string, newPassword: string, client: Client): Promise<void> {
  const expired = () => new AppError(410, 'TOKEN_EXPIRED', 'This password reset has expired. Please start again');
  const claims = readResetToken(resetToken);
  if (!claims) throw expired();
  const passwordHash = await hashPassword(newPassword);
  await withTransaction(db, async (tx) => {
    const user = await findUserByPublicId(tx, claims.userId, { lock: true });
    if (user?.status !== 'active' || !sameHash(claims.fingerprint, passwordFingerprint(user))) throw expired();
    protectDemoAccount(user.email);
    await updatePassword(tx, user.id, passwordHash);
    await closeAllSessions(tx, user.id);
    await insertAudit(tx, { actorId: user.id, action: 'account.password_reset', entityType: 'user', entityId: user.id, ip: client.ip });
  });
}

/** Asks for the password again before a sensitive change. Does nothing for someone who has no password. */
export async function confirmPassword({ redis }: Dependencies, user: User, currentPassword: string | undefined): Promise<void> {
  if (!user.passwordHash) return;
  const { maxFailures, lockMinutes } = authPolicy.password;
  const limit = { name: 'confirm-password', subject: user.publicId, max: maxFailures, seconds: lockMinutes * 60 };
  const use = await countUse(redis, limit);
  if (use.exceeded) throw new AppError(429, 'RATE_LIMITED', 'Too many tries. Please wait 15 minutes', undefined, use.resetSeconds);
  if (!(await passwordMatches(currentPassword ?? '', user.passwordHash))) {
    const message = 'Your current password is not right';
    throw new AppError(400, 'WRONG_PASSWORD', message, [{ field: 'currentPassword', message }]);
  }
  await clearUse(redis, limit);
}

/** Keeps this device signed in and signs out the others. */
export async function changePassword(
  dependencies: Dependencies,
  { user, sessionId }: Identity,
  input: { currentPassword?: string | undefined; newPassword: string },
  client: Client,
): Promise<void> {
  protectDemoAccount(user.email);
  await confirmPassword(dependencies, user, input.currentPassword);
  const passwordHash = await hashPassword(input.newPassword);
  await withTransaction(dependencies.db, async (tx) => {
    await updatePassword(tx, user.id, passwordHash);
    await closeAllSessions(tx, user.id, sessionId);
    await insertAudit(tx, { actorId: user.id, action: 'account.password_change', entityType: 'user', entityId: user.id, ip: client.ip });
  });
}
