import { logger } from '../config/logger.js';
import type { VerificationStatus } from '../config/pharmacyPolicy.js';
import { listAssignments, sumWork } from '../repositories/assignment.repository.js';
import { insertAudit } from '../repositories/audit.repository.js';
import * as riders from '../repositories/rider.repository.js';
import type { Rider } from '../repositories/rider.repository.js';
import type { Client, User } from '../types/auth.js';
import type { Dependencies } from '../types/dependencies.js';
import { AppError, notFound, type FieldProblem } from '../utils/errors.js';
import { withTransaction } from '../utils/transaction.js';
import { decisions, type Decision } from './approval.service.js';
import { releaseAll } from './assignment.service.js';
import { adminAssignmentView } from './assignment.view.js';
import { forgetPosition } from './position.service.js';
import { documentView, requiredDocuments, riderView } from './rider.service.js';
import { protectDemoAccount } from './showcase.service.js';

const noRider = () => notFound('This rider was not found');

export async function listRiders(
  { db }: Dependencies,
  { cursor, limit, ...search }: { q?: string | undefined; status?: VerificationStatus | undefined; cursor: number; limit: number },
) {
  const found = await riders.searchRiders(db, { ...search, offset: cursor, limit: limit + 1 });
  return { items: found.slice(0, limit).map(riderView), nextCursor: found.length > limit ? String(cursor + limit) : null };
}

export async function getRider({ db }: Dependencies, publicId: string) {
  const rider = await riders.findRider(db, publicId);
  if (!rider) throw noRider();
  const latest = { riderId: rider.id, limit: 20 };
  return {
    profile: riderView(rider),
    documents: (await riders.listDocuments(db, rider.id)).map(documentView),
    work: await sumWork(db, rider.id),
    active: (await listAssignments(db, { group: 'active', ...latest })).map(adminAssignmentView),
    completed: (await listAssignments(db, { group: 'completed', ...latest })).map(adminAssignmentView),
    cancelled: (await listAssignments(db, { group: 'cancelled', ...latest })).map(adminAssignmentView),
  };
}

export async function reviewDocument(
  { db }: Dependencies,
  admin: User,
  documentId: string,
  input: { decision: 'approved' | 'rejected'; reason: string | null },
  client: Client,
) {
  return withTransaction(db, async (tx) => {
    const document = await riders.findDocument(tx, documentId);
    if (!document) throw notFound('This document was not found');
    const reason = input.decision === 'rejected' ? input.reason : null;
    if (!(await riders.reviewDocument(tx, document.id, { status: input.decision, reason, adminId: admin.id }))) {
      throw new AppError(409, 'WRONG_STATUS', 'The rider has replaced this document. Please open the new one');
    }
    await insertAudit(tx, {
      actorId: admin.id,
      action: `rider_document.${input.decision}`,
      entityType: 'rider_document',
      entityId: document.id,
      before: { status: document.status },
      after: { status: input.decision, reason },
      ip: client.ip,
    });
    return documentView((await riders.findDocument(tx, documentId))!);
  });
}

/** The same steps as for a pharmacy. A suspended rider goes offline and loses the orders that were not collected yet. */
export async function decide(dependencies: Dependencies, admin: User, publicId: string, input: { decision: Decision; reason: string | null }, client: Client) {
  const { db, redis } = dependencies;
  const { from, to, label } = decisions[input.decision];
  const rider = await withTransaction(db, async (tx) => {
    const found = await riders.findRider(tx, publicId, { lock: true });
    if (!found) throw noRider();
    if (input.decision === 'suspend') protectDemoAccount(found.email);
    if (!from.includes(found.verificationStatus)) {
      throw new AppError(409, 'WRONG_STATUS', 'The status of this rider has changed. Please load the page again');
    }
    if (to === 'approved') {
      if (!found.isLicenceCurrent) throw new AppError(409, 'LICENCE_EXPIRED', 'The driving licence has expired');
      const documents = await riders.listDocuments(tx, found.id);
      const open: FieldProblem[] = requiredDocuments(found)
        .filter((type) => !documents.some((document) => document.documentType === type && document.status === 'approved' && !document.isExpired))
        .map((field) => ({ field, message: 'Approve this document first' }));
      if (open.length) throw new AppError(409, 'DOCUMENTS_NOT_APPROVED', 'Approve every required document first', open);
    }
    await riders.setVerification(tx, found.id, { status: to, reason: input.reason, adminId: admin.id });
    await insertAudit(tx, {
      actorId: admin.id,
      action: `rider.${input.decision}`,
      entityType: 'rider',
      entityId: found.id,
      before: { status: found.verificationStatus },
      after: { status: to, reason: input.reason },
      ip: client.ip,
    });
    return found;
  });
  await forgetPosition(redis, rider.id);
  if (input.decision === 'suspend') await releaseAll(dependencies, rider, admin.id);
  await tellRider(dependencies, rider, label, input.reason);
  return riderView((await riders.findRider(db, publicId))!);
}

/** The decision stands even if the message cannot be sent. The rider also sees it on the website. */
async function tellRider({ sms, email }: Dependencies, rider: Rider, label: string, reason: string | null): Promise<void> {
  try {
    if (rider.phone) await sms.send({ to: rider.phone, template: 'rider_status', values: { status: label } });
    else if (rider.email) {
      const text = [`You are now ${label} as a rider on PharmaChoice.`, reason && `Reason: ${reason}`, 'Sign in to see what to do next.'];
      await email.send({ to: rider.email, subject: `Your registration is ${label}`, text: text.filter(Boolean).join('\n') });
    }
  } catch (error) {
    logger.error({ err: error }, 'A rider could not be told about a decision');
  }
}

export async function setCapacity({ db }: Dependencies, admin: User, publicId: string, maxActiveDeliveries: number, client: Client) {
  return withTransaction(db, async (tx) => {
    const rider = await riders.findRider(tx, publicId, { lock: true });
    if (!rider) throw noRider();
    await riders.setCapacity(tx, rider.id, maxActiveDeliveries);
    await insertAudit(tx, {
      actorId: admin.id,
      action: 'rider.capacity',
      entityType: 'rider',
      entityId: rider.id,
      before: { maxActiveDeliveries: rider.maxActiveDeliveries },
      after: { maxActiveDeliveries },
      ip: client.ip,
    });
    return riderView((await riders.findRider(tx, publicId))!);
  });
}
