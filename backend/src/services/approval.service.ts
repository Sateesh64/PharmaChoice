import { logger } from '../config/logger.js';
import type { VerificationStatus } from '../config/pharmacyPolicy.js';
import { insertAudit } from '../repositories/audit.repository.js';
import * as businesses from '../repositories/business.repository.js';
import type { Business } from '../repositories/business.repository.js';
import { findActiveCode } from '../repositories/qr.repository.js';
import { findUserById } from '../repositories/user.repository.js';
import type { Client, User } from '../types/auth.js';
import type { Dependencies } from '../types/dependencies.js';
import { AppError, notFound, type FieldProblem } from '../utils/errors.js';
import { withTransaction } from '../utils/transaction.js';
import { businessView, documentView, requiredDocuments } from './business.service.js';
import { issueCode } from './qr.service.js';
import { releaseAll } from './reservation.service.js';
import { protectDemoAccount } from './showcase.service.js';

const noPharmacy = () => notFound('This pharmacy was not found');

export async function listPharmacies(
  { db }: Dependencies,
  filter: { q?: string | undefined; status?: VerificationStatus | undefined; cursor: number; limit: number },
) {
  const { cursor, limit, ...search } = filter;
  const found = await businesses.searchBusinesses(db, { ...search, offset: cursor, limit: limit + 1 });
  return { items: found.slice(0, limit).map(businessView), nextCursor: found.length > limit ? String(cursor + limit) : null };
}

export async function getPharmacy({ db }: Dependencies, publicId: string) {
  const business = await businesses.findBusiness(db, publicId);
  if (!business) throw noPharmacy();
  const { answeredQuotations, acceptedQuotations, ...performance } = await businesses.countPerformance(db, business.id);
  return {
    profile: businessView(business),
    documents: (await businesses.listDocuments(db, business.id)).map(documentView),
    ...performance,
    quoteAcceptancePercent: answeredQuotations ? Math.round((acceptedQuotations / answeredQuotations) * 100) : 0,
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
    const document = await businesses.findDocument(tx, documentId);
    if (!document) throw notFound('This document was not found');
    const reason = input.decision === 'rejected' ? input.reason : null;
    if (!(await businesses.reviewDocument(tx, document.id, { status: input.decision, reason, adminId: admin.id }))) {
      throw new AppError(409, 'WRONG_STATUS', 'The pharmacy has replaced this document. Please open the new one');
    }
    await insertAudit(tx, {
      actorId: admin.id,
      action: `pharmacy_document.${input.decision}`,
      entityType: 'pharmacy_document',
      entityId: document.id,
      before: { status: document.status },
      after: { status: input.decision, reason },
      ip: client.ip,
    });
    return documentView((await businesses.findDocument(tx, documentId))!);
  });
}

export type Decision = 'approve' | 'reject' | 'suspend' | 'restore';

/** Used for riders too. */
export const decisions: Record<Decision, { from: VerificationStatus[]; to: VerificationStatus; label: string }> = {
  approve: { from: ['submitted'], to: 'approved', label: 'approved' },
  reject: { from: ['submitted', 'suspended'], to: 'rejected', label: 'not approved' },
  suspend: { from: ['approved'], to: 'suspended', label: 'suspended' },
  restore: { from: ['suspended'], to: 'approved', label: 'approved again' },
};

/** An administrator decides about the business only after deciding about each required document. */
export async function decide(
  dependencies: Dependencies,
  admin: User,
  publicId: string,
  input: { decision: Decision; reason: string | null },
  client: Client,
) {
  const { from, to, label } = decisions[input.decision];
  const business = await withTransaction(dependencies.db, async (tx) => {
    const found = await businesses.findBusiness(tx, publicId, { lock: true });
    if (!found) throw noPharmacy();
    if (input.decision === 'suspend') protectDemoAccount((await findUserById(tx, found.ownerUserId))?.email);
    if (!from.includes(found.verificationStatus)) {
      throw new AppError(409, 'WRONG_STATUS', 'The status of this pharmacy has changed. Please load the page again');
    }
    if (to === 'approved') {
      if (!found.isLicenceCurrent) throw new AppError(409, 'LICENCE_EXPIRED', 'The drug licence has expired');
      const documents = await businesses.listDocuments(tx, found.id);
      const open: FieldProblem[] = requiredDocuments(found)
        .filter((type) => !documents.some((document) => document.documentType === type && document.status === 'approved' && !document.isExpired))
        .map((field) => ({ field, message: 'Approve this document first' }));
      if (open.length) throw new AppError(409, 'DOCUMENTS_NOT_APPROVED', 'Approve every required document first', open);
    }
    await businesses.setVerification(tx, found.id, { status: to, reason: input.reason, adminId: admin.id });
    if (to === 'approved' && !(await findActiveCode(tx, found.id))) await issueCode(tx, found.id, admin.id, 'First code');
    await insertAudit(tx, {
      actorId: admin.id,
      action: `pharmacy.${input.decision}`,
      entityType: 'pharmacy',
      entityId: found.id,
      before: { status: found.verificationStatus },
      after: { status: to, reason: input.reason },
      ip: client.ip,
    });
    return found;
  });
  if (input.decision === 'suspend') await releaseAll(dependencies, business.id, admin.id);
  await tellOwner(dependencies, business, label, input.reason);
  return businessView((await businesses.findBusiness(dependencies.db, publicId))!);
}

/** The decision stands even if the message cannot be sent. The owner also sees it on the website. */
async function tellOwner({ db, sms, email }: Dependencies, business: Business, label: string, reason: string | null): Promise<void> {
  try {
    const owner = await findUserById(db, business.ownerUserId);
    if (owner?.email && owner.emailVerified) {
      const text = [`${business.name} is now ${label} on PharmaChoice.`, reason && `Reason: ${reason}`, 'Sign in to see what to do next.'];
      await email.send({ to: owner.email, subject: `Your pharmacy is ${label}`, text: text.filter(Boolean).join('\n') });
    } else if (owner?.phone) {
      await sms.send({ to: owner.phone, template: 'pharmacy_status', values: { status: label } });
    }
  } catch (error) {
    logger.error({ err: error }, 'A pharmacy could not be told about a decision');
  }
}
