import { ulid } from 'ulid';
import { logger } from '../config/logger.js';
import { supportPolicy } from '../config/supportPolicy.js';
import { insertAudit } from '../repositories/audit.repository.js';
import * as complaints from '../repositories/complaint.repository.js';
import type { Complaint, ComplaintCategory, ComplaintMessage, ComplaintPriority, ComplaintStatus } from '../repositories/complaint.repository.js';
import { recordEvent } from '../repositories/event.repository.js';
import { lockUnusedFiles } from '../repositories/file.repository.js';
import { findUserByPublicId } from '../repositories/user.repository.js';
import type { Client, User } from '../types/auth.js';
import type { Dependencies, Queryable } from '../types/dependencies.js';
import { AppError, notFound } from '../utils/errors.js';
import { withTransaction } from '../utils/transaction.js';
import { limitUse } from './limit.service.js';

const noComplaint = () => notFound('This complaint was not found');
const isAdmin = (user: User) => user.roles.includes('admin');
const roleOf = (user: User) => user.roles[0] ?? 'customer';

// ---------------------------------------------------------------- Views

const summaryView = (complaint: Complaint) => ({
  id: complaint.publicId,
  category: complaint.category,
  subject: complaint.subject,
  priority: complaint.priority,
  status: complaint.status,
  createdAt: complaint.createdAt.toISOString(),
  updatedAt: complaint.updatedAt.toISOString(),
  ...(complaint.requestNumber ? { requestNumber: complaint.requestNumber, requestId: complaint.requestPublicId } : {}),
  ...(complaint.resolution ? { resolution: complaint.resolution } : {}),
});

const adminSummaryView = (complaint: Complaint) => ({
  ...summaryView(complaint),
  raisedBy: { name: complaint.raiserName, role: complaint.raiserRole, phone: complaint.raiserPhone, email: complaint.raiserEmail },
  ...(complaint.assigneeId ? { assignedTo: { id: complaint.assigneeId, name: complaint.assigneeName } } : {}),
});

/** The person who complained reads "PharmaChoice", and not which administrator wrote. */
const messageView = (message: ComplaintMessage, forAdmin: boolean) => ({
  id: String(message.id),
  senderRole: message.senderRole,
  senderName: message.senderRole === 'admin' && !forAdmin ? 'PharmaChoice' : message.senderName,
  body: message.body,
  createdAt: message.createdAt.toISOString(),
  ...(message.fileId ? { fileId: message.fileId } : {}),
  ...(forAdmin ? { isInternal: message.isInternal } : {}),
});

const canReopen = ({ status, resolvedAt }: Complaint) =>
  status === 'resolved' && resolvedAt !== null && Date.now() - resolvedAt.getTime() < supportPolicy.reopenDays * 86_400_000;
const isOpen = ({ status }: Complaint) => status !== 'resolved' && status !== 'closed';

async function detailView(db: Queryable, user: User, publicId: string) {
  const complaint = (await complaints.findComplaint(db, publicId))!;
  const messages = await complaints.listMessages(db, complaint.id, { withInternal: isAdmin(user) });
  const view = isAdmin(user) ? adminSummaryView(complaint) : summaryView(complaint);
  return {
    ...view,
    // The numbers are only for telling messages apart, so they start at 1 in each complaint.
    messages: messages.map((message, index) => ({ ...messageView(message, isAdmin(user)), id: String(index + 1) })),
    canReply: isAdmin(user) || isOpen(complaint) || canReopen(complaint),
  };
}

// ---------------------------------------------------------------- Raising and answering

/** Wrong or expired medicines and safety come before everything else. The person cannot choose the priority. */
const priorities: Partial<Record<ComplaintCategory, ComplaintPriority>> = {
  safety: 'urgent',
  wrong_medicine: 'urgent',
  expired_medicine: 'urgent',
  damaged: 'high',
  missing_medicine: 'high',
  payment: 'high',
};

async function takeFiles(tx: Queryable, user: User, fileIds: string[]): Promise<number[]> {
  const files = await lockUnusedFiles(tx, user.id, 'complaint', fileIds);
  if (files.size !== new Set(fileIds).size) throw new AppError(422, 'FILE_NOT_USABLE', 'A file is missing or was already used. Please upload it again');
  return [...files.values()];
}

export async function raise(
  { db, redis }: Dependencies,
  user: User,
  input: { category: ComplaintCategory; subject: string; message: string; requestId?: string | undefined; fileIds: string[] },
) {
  if (isAdmin(user)) throw new AppError(403, 'WRONG_ROLE', 'Administrators answer complaints and do not raise them');
  await limitUse(redis, { name: 'complaint', subject: user.publicId, max: supportPolicy.complaintsPerDay, seconds: 86_400 });
  const publicId = ulid();
  await withTransaction(db, async (tx) => {
    const requestId = input.requestId ? await complaints.findOwnRequest(tx, user.id, input.requestId) : null;
    if (requestId === undefined) throw notFound('This order was not found');
    const files = await takeFiles(tx, user, input.fileIds);
    const { category, subject } = input;
    const complaintId = await complaints.insertComplaint(tx, { publicId, raisedBy: user.id, requestId, category, subject, priority: priorities[category] ?? 'normal' });
    const message = { complaintId, senderId: user.id, senderRole: roleOf(user), isInternal: false };
    await complaints.insertMessage(tx, { ...message, body: input.message, fileId: files[0] ?? null });
    for (const fileId of files.slice(1)) await complaints.insertMessage(tx, { ...message, body: 'One more file', fileId });
    await recordEvent(tx, { type: 'complaint.changed', complaintId, what: 'raised' });
  });
  return detailView(db, user, publicId);
}

export async function listOwn({ db }: Dependencies, user: User, { cursor, limit }: { cursor: number; limit: number }) {
  const found = await complaints.searchComplaints(db, { raisedBy: user.id, offset: cursor, limit: limit + 1 });
  return { items: found.slice(0, limit).map(summaryView), nextCursor: found.length > limit ? String(cursor + limit) : null };
}

/** Another person's complaint looks the same as one that does not exist. */
function requireAccess(complaint: Complaint | undefined, user: User): Complaint {
  if (!complaint || (complaint.raisedBy !== user.id && !isAdmin(user))) throw noComplaint();
  return complaint;
}

export async function get({ db }: Dependencies, user: User, publicId: string) {
  requireAccess(await complaints.findComplaint(db, publicId), user);
  return detailView(db, user, publicId);
}

/** An answer moves the complaint to the other side. A note for colleagues changes nothing and is never shown to the person. */
export async function reply(
  dependencies: Dependencies,
  user: User,
  publicId: string,
  input: { body: string; fileId?: string | undefined; isInternal: boolean },
) {
  const { db, redis } = dependencies;
  if (input.isInternal && !isAdmin(user)) throw new AppError(403, 'WRONG_ROLE', 'Only an administrator can write a note');
  await limitUse(redis, { name: 'complaint-reply', subject: user.publicId, max: supportPolicy.repliesPerHour, seconds: 3600 });
  const complaint = await withTransaction(db, async (tx) => {
    const found = requireAccess(await complaints.findComplaint(tx, publicId, { lock: true }), user);
    if (!input.isInternal && !isOpen(found) && !(canReopen(found) || (isAdmin(user) && found.status === 'resolved'))) {
      throw new AppError(409, 'COMPLAINT_CLOSED', 'This complaint is closed. Please raise a new one');
    }
    const [fileId = null] = await takeFiles(tx, user, input.fileId ? [input.fileId] : []);
    await complaints.insertMessage(tx, { complaintId: found.id, senderId: user.id, senderRole: roleOf(user), body: input.body, fileId, isInternal: input.isInternal });
    if (!input.isInternal) {
      const status: ComplaintStatus = isAdmin(user) ? 'waiting_for_user' : isOpen(found) && found.status !== 'waiting_for_user' ? found.status : 'in_progress';
      await complaints.updateComplaint(tx, found.id, { status, priority: found.priority, resolution: null });
      await recordEvent(tx, { type: 'complaint.changed', complaintId: found.id, what: isAdmin(user) ? 'answer' : 'message' });
    }
    return found;
  });
  if (isAdmin(user) && !input.isInternal) await tellRaiser(dependencies, complaint, 'There is an answer to your complaint');
  return detailView(db, user, publicId);
}

/** Says only that there is news. The content stays on the website, because it can be about medicines. */
async function tellRaiser({ email }: Dependencies, complaint: Complaint, subject: string): Promise<void> {
  if (!complaint.raiserEmail) return;
  await email
    .send({ to: complaint.raiserEmail, subject, text: 'Sign in to PharmaChoice and open Help to read it.' })
    .catch((error: unknown) => logger.error({ err: error }, 'A person could not be told about their complaint'));
}

// ---------------------------------------------------------------- For administrators

export async function listForAdmin(
  { db }: Dependencies,
  { cursor, limit, ...search }: { status?: ComplaintStatus | 'unfinished' | undefined; priority?: ComplaintPriority | undefined; cursor: number; limit: number },
) {
  const found = await complaints.searchComplaints(db, { ...search, offset: cursor, limit: limit + 1 });
  return { items: found.slice(0, limit).map(adminSummaryView), nextCursor: found.length > limit ? String(cursor + limit) : null };
}

export const viewsOfRequest = async (db: Queryable, requestId: number) =>
  (await complaints.searchComplaints(db, { requestId, offset: 0, limit: 20 })).map(adminSummaryView);

export async function manage(
  dependencies: Dependencies,
  admin: User,
  publicId: string,
  input: { assignedTo?: string | undefined; priority?: ComplaintPriority | undefined; status?: Exclude<ComplaintStatus, 'open'> | undefined; resolution?: string | undefined },
  client: Client,
) {
  const { db } = dependencies;
  const complaint = await withTransaction(db, async (tx) => {
    const found = await complaints.findComplaint(tx, publicId, { lock: true });
    if (!found) throw noComplaint();
    const assignee = input.assignedTo ? await findUserByPublicId(tx, input.assignedTo) : undefined;
    if (input.assignedTo && !(assignee?.status === 'active' && isAdmin(assignee))) throw new AppError(422, 'NOT_AN_ADMIN', 'Choose an active administrator');
    const status = input.status ?? found.status;
    const isEnding = status === 'resolved' || status === 'closed';
    const resolution = isEnding ? (input.resolution ?? found.resolution) : null;
    if (isEnding && !resolution) {
      const message = 'Write how it was resolved. The person reads this';
      throw new AppError(422, 'RESOLUTION_NEEDED', message, [{ field: 'resolution', message }]);
    }
    const priority = input.priority ?? found.priority;
    await complaints.updateComplaint(tx, found.id, { status, priority, assignedTo: assignee?.id, resolution });
    await insertAudit(tx, {
      actorId: admin.id,
      action: 'complaint.manage',
      entityType: 'complaint',
      entityId: found.id,
      before: { status: found.status, priority: found.priority, assignedTo: found.assigneeName },
      after: { status, priority, assignedTo: assignee?.fullName ?? found.assigneeName },
      ip: client.ip,
    });
    const wasEnded = isEnding && isOpen(found);
    await recordEvent(tx, { type: 'complaint.changed', complaintId: found.id, what: wasEnded ? 'resolved' : 'updated' });
    return { ...found, wasEnded };
  });
  if (complaint.wasEnded) await tellRaiser(dependencies, complaint, 'Your complaint was resolved');
  return detailView(db, admin, publicId);
}
