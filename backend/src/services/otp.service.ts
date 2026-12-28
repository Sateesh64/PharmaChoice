import { ulid } from 'ulid';
import { authPolicy } from '../config/authPolicy.js';
import { env } from '../config/env.js';
import { logger } from '../config/logger.js';
import { countWrongCode, insertChallenge, lockChallenge, useChallenge, type Challenge } from '../repositories/otp.repository.js';
import type { Client, CodePurpose } from '../types/auth.js';
import type { Dependencies, Queryable } from '../types/dependencies.js';
import { maskContact, type Contact } from '../utils/contact.js';
import { keyedHash, randomCode, sameHash } from '../utils/crypto.js';
import { AppError } from '../utils/errors.js';
import { clearUse, countUse } from './limit.service.js';

export interface CodeSent {
  challengeId: string;
  sentTo: string;
  expiresInSeconds: number;
  resendAfterSeconds: number;
  /** True while messages are simulated. */
  isTest: boolean;
  /** Only on the public showcase, where no message is sent and nobody can read the log. */
  testCode?: string;
}

const { code: policy } = authPolicy;
const hashCode = (challengeId: string, code: string) => keyedHash(`${challengeId}:${code}`);
const waitLimit = (contact: Contact, purpose: CodePurpose) => ({
  name: `code-wait-${purpose}`,
  subject: contact.value,
  max: 1,
  seconds: policy.resendSeconds,
});

/** Call this before doing any work for a request that would send a code. */
export async function checkCodeLimits({ redis }: Dependencies, contact: Contact, purpose: CodePurpose, client: Client): Promise<void> {
  const limits = [
    waitLimit(contact, purpose),
    { name: 'code-address', subject: client.ip, max: policy.perAddressPerHour, seconds: 3600 },
    { name: 'code-contact', subject: contact.value, max: policy.perContactPerHour, seconds: 3600 },
  ].filter((limit) => !env.SHOWCASE_MODE || limit.name === 'code-address'); // visitors share the demo accounts, so only their own address counts
  for (const limit of limits) {
    const use = await countUse(redis, limit);
    if (use.exceeded) {
      const wait = use.resetSeconds < 90 ? `${use.resetSeconds} seconds` : `${Math.ceil(use.resetSeconds / 60)} minutes`;
      throw new AppError(429, 'OTP_LIMIT', `Please wait ${wait} before asking for another code`, undefined, use.resetSeconds);
    }
  }
}

export interface PreparedCode {
  contact: Contact;
  purpose: CodePurpose;
  challengeId: string;
  code: string;
  hasAccount: boolean;
}

/** Saves the code's keyed hash. Can run inside the caller's transaction. Send the code only after that has been saved. */
export async function prepareCode(
  db: Queryable,
  input: { contact: Contact; purpose: CodePurpose; userId: number | null; client: Client },
): Promise<PreparedCode> {
  const challengeId = ulid();
  const code = randomCode();
  await insertChallenge(db, {
    publicId: challengeId,
    userId: input.userId,
    contact: input.contact,
    purpose: input.purpose,
    codeHash: hashCode(challengeId, code),
    ip: input.client.ip,
  });
  return { contact: input.contact, purpose: input.purpose, challengeId, code, hasAccount: input.userId !== null };
}

async function deliver({ sms, email, redis }: Dependencies, prepared: PreparedCode): Promise<void> {
  const { contact, code, purpose } = prepared;
  try {
    if (contact.channel === 'sms') {
      await sms.send({ to: contact.value, template: 'one_time_code', values: { code, minutes: policy.lifeMinutes } });
    } else {
      await email.send({
        to: contact.value,
        subject: 'Your PharmaChoice code',
        text: `Your code is ${code}. It works for ${policy.lifeMinutes} minutes. Do not share it with anyone.`,
      });
    }
  } catch (error) {
    logger.error({ err: error, channel: contact.channel }, 'A code could not be sent');
    await clearUse(redis, waitLimit(contact, purpose)); // let the person try again at once
    throw new AppError(502, 'CODE_NOT_SENT', 'We could not send the code. Please try again');
  }
}

function describe({ sms, email }: Dependencies, prepared: PreparedCode): CodeSent {
  return {
    challengeId: prepared.challengeId,
    sentTo: maskContact(prepared.contact),
    expiresInSeconds: policy.lifeMinutes * 60,
    resendAfterSeconds: policy.resendSeconds,
    isTest: prepared.contact.channel === 'sms' ? sms.isTest : email.isTest,
    ...(env.SHOWCASE_MODE && prepared.hasAccount ? { testCode: prepared.code } : {}),
  };
}

export async function sendCode(dependencies: Dependencies, prepared: PreparedCode): Promise<CodeSent> {
  await deliver(dependencies, prepared);
  return describe(dependencies, prepared);
}

/**
 * For requests that anyone can make about any contact. The reply is the same, and equally fast, whether or not
 * the contact has an account, so sending happens after the reply.
 */
export function sendCodeQuietly(dependencies: Dependencies, prepared: PreparedCode): CodeSent {
  if (prepared.hasAccount) deliver(dependencies, prepared).catch(() => undefined); // already logged
  return describe(dependencies, prepared);
}

export type CodeCheck = { ok: true; purpose: CodePurpose; userId: number; contact: Contact } | { ok: false; error: AppError };

const wrongCode = () => new AppError(400, 'OTP_INVALID', 'That code is not right. Check it and try again');
const deadCode = () => new AppError(410, 'OTP_EXPIRED', 'This code no longer works. Please ask for a new one');

const isDead = (challenge: Challenge) => challenge.isUsed || challenge.isExpired || challenge.attemptsLeft <= 0;

/** Returns a problem instead of throwing it, because throwing would undo the transaction and lose the count of wrong tries. */
export async function checkCode(tx: Queryable, challengeId: string, code: string): Promise<CodeCheck> {
  const challenge = await lockChallenge(tx, challengeId);
  if (!challenge || isDead(challenge)) return { ok: false, error: deadCode() };
  if (!challenge.userId || !sameHash(challenge.codeHash, hashCode(challengeId, code))) {
    await countWrongCode(tx, challenge.id);
    return { ok: false, error: challenge.attemptsLeft === 1 ? deadCode() : wrongCode() };
  }
  await useChallenge(tx, challenge.id);
  return { ok: true, purpose: challenge.purpose, userId: challenge.userId, contact: challenge.contact };
}
