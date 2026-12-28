import { ulid } from 'ulid';
import { chatPolicy } from '../config/notificationPolicy.js';
import * as chat from '../repositories/chat.repository.js';
import type { ChatMessage, ChatPeople } from '../repositories/chat.repository.js';
import { recordEvent } from '../repositories/event.repository.js';
import { lockUnusedFiles } from '../repositories/file.repository.js';
import { markChatNotesRead } from '../repositories/notification.repository.js';
import type { Role, User } from '../types/auth.js';
import type { ChatChannel } from '../types/chat.js';
import type { Dependencies, Queryable } from '../types/dependencies.js';
import { finishedStatuses, trackableStatuses, type RequestStatus } from '../types/request.js';
import { AppError, notFound } from '../utils/errors.js';
import { withTransaction } from '../utils/transaction.js';
import { limitUse } from './limit.service.js';

/** How one person sees one chat. */
interface Seat {
  people: ChatPeople;
  role: Role;
  /** Missing while no pharmacy or rider holds the order. */
  partner: { id: number; name: string; role: Role } | undefined;
  isOpen: boolean;
}

/** The customer writes to the pharmacy from the moment it accepts, and to the rider while the rider has the order. */
const isOpenIn = (channel: ChatChannel, status: RequestStatus) =>
  channel === 'customer_rider' ? trackableStatuses.includes(status) : !(finishedStatuses as readonly RequestStatus[]).includes(status);

const firstName = (name: string) => name.trim().split(' ')[0]!;

/**
 * Finds the place of a person in a chat, from who holds the order now. Everyone else, administrators too, is told that
 * it does not exist. The same check runs for reading, writing and opening a photo.
 */
async function findSeat(db: Queryable, user: User, requestId: string, channel: ChatChannel): Promise<Seat> {
  const people = await chat.findChatPeople(db, requestId);
  const partnerRole: Role = channel === 'customer_rider' ? 'rider' : 'pharmacy';
  const partner = people && (partnerRole === 'rider' ? people.rider : people.pharmacy);
  if (people?.customer.id === user.id) {
    const name = partner && (partnerRole === 'rider' ? firstName(partner.name) : partner.name);
    return { people, role: 'customer', partner: partner ? { id: partner.id, name: name!, role: partnerRole } : undefined, isOpen: Boolean(partner) && isOpenIn(channel, people.status) };
  }
  if (people && partner?.id === user.id) {
    // A rider learns the customer's full name only with the package, so the chat never shows more than the first one.
    const customer = { ...people.customer, name: partnerRole === 'rider' ? firstName(people.customer.name) : people.customer.name, role: 'customer' as const };
    return { people, role: partnerRole, partner: customer, isOpen: isOpenIn(channel, people.status) };
  }
  throw notFound('This chat was not found');
}

const messageView = (message: ChatMessage, user: User, seat: Seat) => ({
  id: message.publicId,
  isMine: message.senderId === user.id,
  senderRole: message.senderId === user.id ? seat.role : seat.partner!.role,
  ...(message.body ? { body: message.body } : {}),
  ...(message.fileId ? { fileId: message.fileId, fileType: message.fileType } : {}),
  ...(message.readAt ? { readAt: message.readAt.toISOString() } : {}),
  createdAt: message.createdAt.toISOString(),
});

const pairOf = (seat: Seat, channel: ChatChannel, user: User) => ({ requestId: seat.people.requestId, channel, userId: user.id, partnerId: seat.partner!.id });

/** One page of a chat, oldest message first. Older pages follow with the cursor. */
export async function read({ db }: Dependencies, user: User, requestId: string, channel: ChatChannel, { cursor, limit }: { cursor?: string | undefined; limit: number }) {
  const seat = await findSeat(db, user, requestId, channel);
  if (!seat.partner) return { chat: { canWrite: false, unread: 0, messages: [] }, nextCursor: null };
  const pair = pairOf(seat, channel, user);
  const found = await chat.listMessages(db, pair, { before: cursor, limit: limit + 1 });
  const page = found.slice(0, limit);
  return {
    chat: {
      partner: { name: seat.partner.name, role: seat.partner.role },
      canWrite: seat.isOpen,
      unread: await chat.countUnread(db, pair),
      messages: page.toReversed().map((message) => messageView(message, user, seat)),
    },
    nextCursor: found.length > limit ? page.at(-1)!.publicId : null,
  };
}

/** Sending the same message twice, for example after a lost connection, saves it once. */
export async function write(
  { db, redis }: Dependencies,
  user: User,
  requestId: string,
  channel: ChatChannel,
  input: { clientMessageId: string; body: string | null; fileId?: string | undefined },
) {
  await limitUse(redis, { name: 'chat', subject: user.publicId, max: chatPolicy.messagesPerMinute, seconds: 60 });
  const save = () => withTransaction(db, async (tx) => {
    const seat = await findSeat(tx, user, requestId, channel);
    const known = await chat.findSentMessage(tx, seat.people.requestId, user.id, input.clientMessageId);
    if (known && seat.partner) return messageView(known, user, seat);
    if (!seat.isOpen || !seat.partner) throw new AppError(409, 'CHAT_CLOSED', 'You cannot write here now. For questions about this order, open Help');
    const fileId = input.fileId ? (await lockUnusedFiles(tx, user.id, 'chat', [input.fileId])).get(input.fileId) : null;
    if (fileId === undefined) throw new AppError(422, 'FILE_NOT_USABLE', 'This photo is missing or was already used. Please upload it again');
    const id = await chat.insertMessage(tx, { ...pairOf(seat, channel, user), publicId: ulid(), clientMessageId: input.clientMessageId, body: input.body, fileId });
    await recordEvent(tx, { type: 'chat.sent', messageId: id });
    return messageView(await chat.findChatMessage(tx, id), user, seat);
  });
  return save().catch((error: { code?: string }) => {
    if (error.code !== 'ER_DUP_ENTRY') throw error;
    return save(); // both tries arrived together, and the other one was saved
  });
}

/** The person has the chat open. The other side sees that their messages were read. */
export async function markRead({ db, live }: Dependencies, user: User, requestId: string, channel: ChatChannel): Promise<void> {
  const seat = await findSeat(db, user, requestId, channel);
  const { requestId: id, requestPublicId } = seat.people;
  if (await markChatNotesRead(db, user.id, id, channel)) await live.send({ users: [user.id] }, 'changed', { topic: 'notifications' });
  if (!seat.partner || !(await chat.markMessagesRead(db, pairOf(seat, channel, user)))) return;
  await live.send({ users: [seat.partner.id, user.id] }, 'chat_read', { requestId: requestPublicId, channel });
}

/** A photo can be opened by the person it was sent to, as long as that person has a place in the chat. */
export async function mayOpenPhoto(db: Queryable, user: User, fileId: number): Promise<boolean> {
  const found = await chat.findMessageOfFile(db, fileId);
  if (found?.message.recipientId !== user.id) return false;
  const seat = await findSeat(db, user, found.requestPublicId, found.message.channel).catch((error: unknown) => {
    if (error instanceof AppError) return undefined;
    throw error;
  });
  return seat?.partner?.id === found.message.senderId;
}
