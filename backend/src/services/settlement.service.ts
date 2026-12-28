import { ulid } from 'ulid';
import { logger } from '../config/logger.js';
import { findEarningTerms } from '../repositories/assignment.repository.js';
import { insertAudit } from '../repositories/audit.repository.js';
import { findBusiness } from '../repositories/business.repository.js';
import { findCommissionRule } from '../repositories/finance.repository.js';
import type { Quotation } from '../repositories/quotation.repository.js';
import type { Refund } from '../repositories/refund.repository.js';
import { findRider } from '../repositories/rider.repository.js';
import * as settlements from '../repositories/settlement.repository.js';
import type { Payee, PayoutAccount, Settlement, SettlementStatus } from '../repositories/settlement.repository.js';
import { getFailedDeliveryPay, getSettlementSettings } from '../repositories/settings.repository.js';
import { findUserById } from '../repositories/user.repository.js';
import type { Client, User } from '../types/auth.js';
import type { Dependencies, Queryable } from '../types/dependencies.js';
import { decrypt, encrypt } from '../utils/encryption.js';
import { AppError, notFound } from '../utils/errors.js';
import { percentOf, toPaise, toRupees } from '../utils/money.js';
import { nothing, scaleShare, shareOf, subtractShare } from '../utils/settlementMath.js';
import { withTransaction } from '../utils/transaction.js';
import { requireBusiness } from './business.service.js';
import { requireRider } from './rider.service.js';

// ---------------------------------------------------------------- What each order owes the pharmacy

/** Recorded when the order is paid, with the commission of that moment. It stays on hold until after the delivery. */
export async function recordSale(tx: Queryable, quotation: Quotation, paymentId: number): Promise<void> {
  const rule = await findCommissionRule(tx, quotation.pharmacyId);
  const { statutoryPercent } = await getSettlementSettings(tx);
  await settlements.insertSettlement(tx, {
    ...shareOf(toPaise(quotation.medicineTotal) - toPaise(quotation.discount), { ...rule, statutoryPercent }),
    publicId: ulid(),
    requestId: quotation.requestId,
    paymentId,
    pharmacyId: quotation.pharmacyId,
    riderId: null,
    kind: 'pharmacy_sale',
    status: 'on_hold',
    eligibleAt: null,
    adjustsId: null,
  });
}

/** The order was cancelled before it was handed over, so the pharmacy keeps its medicines and is owed nothing. */
export async function cancelSale(tx: Queryable, requestId: number): Promise<void> {
  const sale = await settlements.findSale(tx, requestId);
  if (sale) await settlements.cancelSettlement(tx, sale.id);
}

/**
 * Takes a finished refund back from the pharmacy that has to bear it. If the pharmacy has not been paid yet, the sale
 * is replaced by a smaller one. If it has, the amount is deducted from its next payout.
 */
export async function recoverRefund(tx: Queryable, refund: Refund): Promise<void> {
  const taken = toPaise(refund.medicineAmount);
  if (refund.borneBy !== 'pharmacy' || taken === 0n) return;
  const sale = await settlements.findSale(tx, refund.requestId);
  if (!sale || toPaise(sale.gross) === 0n) return;
  const share = scaleShare(sale, taken);
  const row = { publicId: ulid(), requestId: sale.requestId, paymentId: sale.paymentId, pharmacyId: sale.pharmacyId, riderId: null };
  if (sale.status !== 'on_hold' && sale.status !== 'eligible') {
    const back = subtractShare(nothing, share);
    await settlements.insertSettlement(tx, { ...row, ...back, kind: 'adjustment', status: 'eligible', eligibleAt: new Date(), adjustsId: sale.id });
    return;
  }
  await settlements.cancelSettlement(tx, sale.id);
  if (taken < toPaise(sale.gross)) {
    const left = subtractShare(sale, share);
    await settlements.insertSettlement(tx, { ...row, ...left, kind: 'pharmacy_sale', status: sale.status, eligibleAt: sale.eligibleAt, adjustsId: null });
  }
}

/**
 * The rider's part of the delivery fee, as promised in the offer. Complaints about medicines do not hold it back.
 * After a failed delivery the rider gets the part that the settings say.
 */
export async function recordRiderPay(tx: Queryable, work: { requestId: number; riderId: number; earning: string }, options = { failed: false }): Promise<void> {
  const pay = options.failed ? percentOf(toPaise(work.earning), await getFailedDeliveryPay(tx)) : toPaise(work.earning);
  if (pay === 0n) return;
  const { paymentId } = await findEarningTerms(tx, work.requestId);
  await settlements.insertSettlement(tx, {
    ...nothing,
    gross: toRupees(pay),
    publicId: ulid(),
    requestId: work.requestId,
    paymentId,
    pharmacyId: null,
    riderId: work.riderId,
    kind: 'rider_delivery',
    status: 'eligible',
    eligibleAt: new Date(),
    adjustsId: null,
  });
}

/** Called when an order is delivered, or is back in the pharmacy. */
export async function startComplaintWindow(tx: Queryable, requestId: number): Promise<void> {
  await settlements.startHold(tx, requestId, (await getSettlementSettings(tx)).holdHours);
}

export const releaseDue = async ({ db }: Pick<Dependencies, 'db'>) => ({ settlementsReleased: await settlements.releaseDueSettlements(db) });

// ---------------------------------------------------------------- Lists

const settlementView = (settlement: Settlement) => ({
  id: settlement.publicId,
  requestNumber: settlement.requestNumber,
  payeeId: settlement.payeeId,
  payeeName: settlement.payeeName,
  payeeRole: settlement.pharmacyId ? 'pharmacy' : 'rider',
  kind: settlement.kind,
  grossAmount: settlement.gross,
  commission: settlement.commission,
  commissionTax: settlement.commissionTax,
  statutoryDeductions: settlement.statutoryDeductions,
  netAmount: settlement.net,
  status: settlement.status,
  isTest: settlement.isTest,
  createdAt: settlement.createdAt.toISOString(),
  ...(settlement.eligibleAt ? { eligibleAt: settlement.eligibleAt.toISOString() } : {}),
  ...(settlement.bankReference ? { bankReference: settlement.bankReference } : {}),
  ...(settlement.paidAt ? { paidAt: settlement.paidAt.toISOString() } : {}),
});

interface Page {
  status?: SettlementStatus | undefined;
  cursor?: string | undefined;
  limit: number;
}
export const viewsOfRequest = async (db: Queryable, requestId: number) => (await settlements.searchSettlements(db, { requestId, limit: 50 })).map(settlementView);
const pageOf = (found: Settlement[], limit: number) => ({
  items: found.slice(0, limit).map(settlementView),
  nextCursor: found.length > limit ? (found[limit - 1]?.publicId ?? null) : null,
});

/** The pharmacy or the rider behind an account, for their own pages. */
async function payeeOf(db: Queryable, user: User, kind: Payee['kind'], options = { lock: false }): Promise<Payee> {
  return { kind, id: (await (kind === 'pharmacy' ? requireBusiness : requireRider)(db, user, options)).id };
}

export async function listOwn({ db }: Dependencies, user: User, kind: Payee['kind'], { status, cursor, limit }: Page) {
  const payee = await payeeOf(db, user, kind);
  return pageOf(await settlements.searchSettlements(db, { payee, status, before: cursor, limit: limit + 1 }), limit);
}

export async function getOwnPayouts({ db }: Dependencies, user: User, kind: Payee['kind']) {
  const payee = await payeeOf(db, user, kind);
  return { totals: await settlements.sumSettlements(db, payee), accounts: (await settlements.listPayoutAccounts(db, payee)).map(accountView) };
}

export async function listForAdmin({ db }: Dependencies, { status, cursor, limit, payee }: Page & { payee?: Payee['kind'] | undefined }) {
  return pageOf(await settlements.searchSettlements(db, { kind: payee, status, before: cursor, limit: limit + 1 }), limit);
}

// ---------------------------------------------------------------- Recording a payout

/**
 * Records a bank transfer that an administrator has made. PharmaChoice moves no money here. One transfer may cover
 * several orders of the same payee, and must include everything that payee still owes back.
 */
export async function markPaid(
  { db }: Dependencies,
  admin: User,
  input: { settlementIds: string[]; bankReference: string; paidOn: string; expectedTotal: string },
  client: Client,
) {
  const ids = [...new Set(input.settlementIds)];
  return withTransaction(db, async (tx) => {
    const found = await settlements.lockSettlements(tx, ids);
    const first = found[0];
    if (!first || found.length !== ids.length) throw notFound('A settlement was not found. Please load the page again');
    if (found.some(({ payeeId }) => payeeId !== first.payeeId)) throw new AppError(422, 'DIFFERENT_PAYEES', 'One payout can only go to one payee');
    if (found.some(({ status }) => status !== 'eligible')) {
      throw new AppError(409, 'WRONG_STATUS', 'One of these cannot be paid now. Please load the page again');
    }
    const owed = await settlements.findOpenAdjustments(tx, first);
    if (owed.some((id) => !ids.includes(id))) {
      throw new AppError(409, 'ADJUSTMENTS_OPEN', `${first.payeeName} still owes money from a refund. Include every adjustment in this payout`);
    }
    const total = found.reduce((sum, { net }) => sum + toPaise(net), 0n);
    if (total < 0n) throw new AppError(422, 'NOTHING_TO_PAY', 'The adjustments are larger than these settlements. Add more settlements');
    if (total !== toPaise(input.expectedTotal)) throw new AppError(409, 'TOTAL_CHANGED', `The total is now ₹${toRupees(total)}. Please check it again`);
    const payee: Payee = first.pharmacyId ? { kind: 'pharmacy', id: first.pharmacyId } : { kind: 'rider', id: first.riderId! };
    if (!(await settlements.listPayoutAccounts(tx, payee)).some(({ status }) => status === 'active')) {
      throw new AppError(409, 'NO_PAYOUT_ACCOUNT', `${first.payeeName} has no approved bank account yet`);
    }
    if (await settlements.isReferenceUsed(tx, input.bankReference)) {
      throw new AppError(409, 'REFERENCE_USED', 'This bank reference is already recorded for another payout');
    }
    await settlements.markPaid(tx, found.map(({ id }) => id), input.bankReference, input.paidOn);
    for (const { id } of found) {
      await insertAudit(tx, {
        actorId: admin.id,
        action: 'settlement.mark_paid',
        entityType: 'settlement',
        entityId: id,
        after: { bankReference: input.bankReference, paidOn: input.paidOn, total: toRupees(total) },
        ip: client.ip,
      });
    }
    return (await settlements.lockSettlements(tx, ids)).map(settlementView);
  });
}

// ---------------------------------------------------------------- Bank accounts

const ownerOf = ({ kind, id }: Payee) => `${kind}:${id}`;
const accountView = ({ accountHolder, accountLast4, ifsc, status, createdAt }: PayoutAccount) => ({
  accountHolder,
  accountLast4,
  ifsc,
  status,
  createdAt: createdAt.toISOString(),
});

/** A new account waits for an administrator. Until then, payouts still go to the earlier one. */
export async function savePayoutAccount(
  dependencies: Dependencies,
  user: User,
  kind: Payee['kind'],
  input: { accountHolder: string; accountNumber: string; ifsc: string },
  client: Client,
) {
  const { db, sms } = dependencies;
  const accounts = await withTransaction(db, async (tx) => {
    const payee = await payeeOf(tx, user, kind, { lock: true });
    const id = await settlements.insertPayoutAccount(tx, payee, {
      accountHolder: input.accountHolder,
      accountEncrypted: encrypt(input.accountNumber, ownerOf(payee)),
      accountLast4: input.accountNumber.slice(-4),
      ifsc: input.ifsc,
    });
    await insertAudit(tx, {
      actorId: user.id,
      action: 'payout_account.add',
      entityType: 'payout_account',
      entityId: id,
      after: { last4: input.accountNumber.slice(-4), ifsc: input.ifsc },
      ip: client.ip,
    });
    return settlements.listPayoutAccounts(tx, payee);
  });
  // The owner should hear about it even if someone else is using the account.
  const owner = await findUserById(db, user.id);
  if (owner?.phone) {
    await sms
      .send({ to: owner.phone, template: 'contact_changed', values: { what: 'bank account' } })
      .catch((error: unknown) => logger.error({ err: error }, 'A payee could not be told about a new bank account'));
  }
  return accounts.map(accountView);
}

async function requirePayee(db: Queryable, kind: Payee['kind'], publicId: string, options = { lock: false }): Promise<Payee> {
  const found = await (kind === 'pharmacy' ? findBusiness : findRider)(db, publicId, options);
  if (!found) throw notFound(`This ${kind} was not found`);
  return { kind, id: found.id };
}

/** The full number, for the administrator who makes the transfer. Every look is recorded. */
export async function getPayoutAccounts({ db }: Dependencies, admin: User, kind: Payee['kind'], publicId: string, client: Client) {
  const payee = await requirePayee(db, kind, publicId);
  const accounts = await settlements.listPayoutAccounts(db, payee);
  for (const { id } of accounts) {
    await insertAudit(db, { actorId: admin.id, action: 'payout_account.view', entityType: 'payout_account', entityId: id, ip: client.ip });
  }
  return accounts.map((account) => ({ ...accountView(account), accountNumber: decrypt(account.accountEncrypted, ownerOf(payee)) }));
}

export async function decidePayoutAccount(
  { db }: Dependencies,
  admin: User,
  kind: Payee['kind'],
  publicId: string,
  input: { decision: 'approve' | 'reject'; accountLast4: string },
  client: Client,
) {
  return withTransaction(db, async (tx) => {
    const payee = await requirePayee(tx, kind, publicId, { lock: true });
    const waiting = (await settlements.listPayoutAccounts(tx, payee)).find(({ status }) => status === 'pending');
    // The last digits make sure that the administrator decides about the account they looked at.
    if (waiting?.accountLast4 !== input.accountLast4) throw new AppError(409, 'WRONG_STATUS', 'This account was replaced. Please load the page again');
    await settlements.decidePayoutAccount(tx, payee, waiting.id, input.decision === 'approve');
    await insertAudit(tx, { actorId: admin.id, action: `payout_account.${input.decision}`, entityType: 'payout_account', entityId: waiting.id, ip: client.ip });
    return (await settlements.listPayoutAccounts(tx, payee)).map(accountView);
  });
}
