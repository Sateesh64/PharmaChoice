import { ulid } from 'ulid';
import { env } from '../config/env.js';
import { logger } from '../config/logger.js';
import { notificationPolicy } from '../config/notificationPolicy.js';
import { insertAudit } from '../repositories/audit.repository.js';
import { recordEvent } from '../repositories/event.repository.js';
import * as notifications from '../repositories/notification.repository.js';
import type { Announcement, Audience, Notification, SendResult, WaitingMessage } from '../repositories/notification.repository.js';
import type { Client, Identity, Role, User } from '../types/auth.js';
import type { Dependencies } from '../types/dependencies.js';
import { withTransaction } from '../utils/transaction.js';
import { limitUse } from './limit.service.js';

export const audienceRoles: Record<Audience, Role> = { customers: 'customer', pharmacies: 'pharmacy', riders: 'rider' };

// ---------------------------------------------------------------- The inbox of one person

const view = ({ id, type, title, body, link, readAt, createdAt }: Notification) => ({
  id: String(id),
  type,
  title,
  body,
  ...(link ? { link } : {}),
  ...(readAt ? { readAt: readAt.toISOString() } : {}),
  createdAt: createdAt.toISOString(),
});

export async function list({ db }: Dependencies, user: User, { unread, cursor, limit }: { unread: boolean; cursor?: number | undefined; limit: number }) {
  const found = await notifications.listNotifications(db, user.id, { onlyUnread: unread, before: cursor, limit: limit + 1 });
  return { items: found.slice(0, limit).map(view), nextCursor: found.length > limit ? String(found[limit - 1]!.id) : null };
}

export const countUnread = async ({ db }: Dependencies, user: User) => ({ unread: await notifications.countUnread(db, user.id) });

/** The other open pages of this person hear about it, so their counters go down too. */
export async function markRead({ db, live }: Dependencies, user: User, ids: number[] | undefined) {
  await notifications.markRead(db, user.id, ids);
  await live.send({ users: [user.id] }, 'changed', { topic: 'notifications' });
  return { unread: await notifications.countUnread(db, user.id) };
}

// ---------------------------------------------------------------- Browsers that take push messages

export async function allowPush({ db, push }: Dependencies, { user, sessionId }: Identity, token: string) {
  await notifications.savePushDevice(db, { userId: user.id, sessionId, token });
  return { isTest: push.isTest };
}

export const stopPush = ({ db }: Dependencies, { user, sessionId }: Identity) => notifications.removePushDevices(db, user.id, sessionId);

// ---------------------------------------------------------------- Announcements

const announcementView = ({ publicId, audience, title, body, recipients, createdBy, createdAt }: Announcement) => ({
  id: publicId,
  audience,
  title,
  body,
  ...(recipients === null ? {} : { recipients }),
  createdBy,
  createdAt: createdAt.toISOString(),
});

/** Goes to every active account of one role: in the inbox and by push. It cannot be called back. */
export async function announce({ db, redis }: Dependencies, admin: User, input: { audience: Audience; title: string; body: string }, client: Client) {
  await limitUse(redis, { name: 'announcement', subject: admin.publicId, max: notificationPolicy.announcementsPerDay, seconds: 86_400 });
  return withTransaction(db, async (tx) => {
    const id = await notifications.insertAnnouncement(tx, { ...input, publicId: ulid(), createdBy: admin.id });
    await insertAudit(tx, { actorId: admin.id, action: 'announcement.send', entityType: 'announcement', entityId: id, after: input, ip: client.ip });
    await recordEvent(tx, { type: 'announcement.sent', announcementId: id });
    return announcementView(await notifications.findAnnouncement(tx, id));
  });
}

export async function listAnnouncements({ db }: Dependencies, { cursor, limit }: { cursor: number; limit: number }) {
  const found = await notifications.listAnnouncements(db, { offset: cursor, limit: limit + 1 });
  return { items: found.slice(0, limit).map(announcementView), nextCursor: found.length > limit ? String(cursor + limit) : null };
}

// ---------------------------------------------------------------- Sending by push and email

type Channels = Pick<Dependencies, 'db' | 'push' | 'email'>;

const pageOf = ({ link }: WaitingMessage) => `${env.PUBLIC_WEB_ORIGIN}${link ?? '/'}`;

async function sendPush({ db, push }: Channels, message: WaitingMessage): Promise<SendResult> {
  const seconds = (message.type === 'offer.sent' ? notificationPolicy.offerPushSeconds : notificationPolicy.pushSeconds) - message.ageSeconds;
  if (seconds <= 0) return 'failed'; // too late to be useful
  const tokens = await notifications.listPushTokens(db, message.userId);
  let result: SendResult = 'not_sent';
  let error: unknown;
  for (const token of tokens) {
    try {
      const answer = await push.send({ token, title: message.title, body: message.body, link: pageOf(message), seconds });
      if (answer === 'gone') await notifications.removePushToken(db, token);
      else result = 'sent';
    } catch (problem) {
      error = problem;
    }
  }
  if (!error) return result;
  logger.error({ err: error, notification: message.id }, 'A push message could not be sent');
  return result === 'sent' ? 'sent' : 'again'; // one browser has it, so a second try would repeat it there
}

async function sendEmail({ email }: Channels, message: WaitingMessage): Promise<SendResult> {
  if (!message.email) return 'not_sent';
  try {
    await email.send({ to: message.email, subject: message.title, text: `${message.body}\n\n${pageOf(message)}\n\nPharmaChoice` });
    return 'sent';
  } catch (error) {
    logger.error({ err: error, notification: message.id }, 'An email could not be sent');
    return 'again';
  }
}

/** Sends what is waiting for push or email. The message is already in the person's inbox, whatever happens here. */
export async function sendWaiting(channels: Channels): Promise<{ sent: number }> {
  const { db } = channels;
  let sent = 0;
  for (;;) {
    const messages = await withTransaction(db, (tx) => notifications.claimMessages(tx, notificationPolicy.sendBatch));
    await Promise.all(
      messages.map(async (message) => {
        const push = message.needsPush ? await sendPush(channels, message) : undefined;
        const email = message.needsEmail ? await sendEmail(channels, message) : undefined;
        await notifications.saveSendResult(db, message.id, { ...(push ? { push } : {}), ...(email ? { email } : {}) });
      }),
    );
    sent += messages.length;
    if (messages.length < notificationPolicy.sendBatch) return { sent };
  }
}
