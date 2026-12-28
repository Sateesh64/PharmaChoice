import { ulid } from 'ulid';
import { logger } from '../config/logger.js';
import { recordEvent } from '../repositories/event.repository.js';
import { findAlternatives, findMedicines, findRuleForText, type Medicine } from '../repositories/medicine.repository.js';
import * as quotations from '../repositories/quotation.repository.js';
import type { NewLine, Quotation, QuotationLine, QuotationStatus } from '../repositories/quotation.repository.js';
import * as requests from '../repositories/request.repository.js';
import type { StoredItem, StoredRequest } from '../repositories/request.repository.js';
import * as reservations from '../repositories/reservation.repository.js';
import { getOrderSettings } from '../repositories/settings.repository.js';
import { findUserById } from '../repositories/user.repository.js';
import type { User } from '../types/auth.js';
import type { Dependencies, Queryable } from '../types/dependencies.js';
import { AppError, notFound, type FieldProblem } from '../utils/errors.js';
import { toPaise, toRupees } from '../utils/money.js';
import { amountsOf, totalOf } from '../utils/quotationMath.js';
import { withTransaction } from '../utils/transaction.js';
import type { QuotationBody } from '../validators/pharmacy.validator.js';
import { requireApproved, requireBusiness } from './business.service.js';
import { beginReview, closeReservation, settleOverdue, whileHolding, type Held } from './reservation.service.js';

const noQuotation = () => notFound('This quotation was not found');

// ---------------------------------------------------------------- Views

const lineView = (line: QuotationLine) => ({
  id: String(line.position),
  requestItemId: String(line.position),
  lineType: line.lineType,
  requestedName: line.requestedName,
  requestedQuantity: line.requestedQuantity,
  ...(line.medicinePublicId ? { medicineId: line.medicinePublicId } : {}),
  medicineName: line.medicineName,
  ...(line.strength ? { strength: line.strength } : {}),
  quantity: line.quantity,
  unit: line.unit,
  mrp: line.mrp,
  unitPrice: line.unitPrice,
  taxPercent: Number(line.taxPercent),
  lineTotal: line.lineTotal,
  ...(line.substitutionReason ? { substitutionReason: line.substitutionReason } : {}),
  customerDecision: line.customerDecision,
});

const quotationView = (quotation: Quotation, lines: QuotationLine[]) => ({
  id: quotation.publicId,
  requestId: quotation.requestPublicId,
  requestNumber: quotation.requestNumber,
  pharmacyName: quotation.pharmacyName,
  version: quotation.version,
  status: quotation.status,
  items: lines.filter((line) => line.quotationId === quotation.id).map(lineView),
  medicineTotal: quotation.medicineTotal,
  discount: quotation.discount,
  deliveryFee: quotation.deliveryFee,
  platformFee: quotation.platformFee,
  serviceTax: quotation.serviceTax,
  grandTotal: quotation.grandTotal,
  ...(quotation.notes ? { notes: quotation.notes } : {}),
  ...(quotation.revisionReason ? { revisionReason: quotation.revisionReason } : {}),
  ...(quotation.rejectionReason ? { rejectionReason: quotation.rejectionReason } : {}),
  ...(quotation.submittedAt ? { submittedAt: quotation.submittedAt.toISOString() } : {}),
  ...(quotation.validUntil ? { validUntil: quotation.validUntil.toISOString() } : {}),
});

async function viewAll(db: Queryable, found: Quotation[]) {
  const lines = await quotations.listLines(
    db,
    found.map(({ id }) => id),
  );
  return found.map((quotation) => quotationView(quotation, lines));
}

export const viewsOfRequest = async (db: Queryable, requestId: number) => viewAll(db, await quotations.listRequestQuotations(db, requestId));
/** All versions made during one reservation, newest first. */
export const viewsOfReservation = async (db: Queryable, reservationId: number) => viewAll(db, await quotations.listReservationQuotations(db, reservationId));

/** The quotation the customer can act on, or has accepted. */
export async function currentView(db: Queryable, requestId: number) {
  const reservation = await reservations.findLiveReservation(db, requestId);
  if (!reservation) return undefined;
  const found = (await quotations.listReservationQuotations(db, reservation.id)).find(({ status }) => status === 'submitted' || status === 'accepted');
  return found && (await viewAll(db, [found]))[0];
}

// ---------------------------------------------------------------- Writing a quotation

export type RestrictedItem = StoredItem & { rule: Medicine['prescriptionRule']; medicine: Medicine | undefined };

/** The rule of each requested medicine now. A typed name that contains a known medicine follows that medicine's rule. */
export async function withRules(db: Queryable, items: StoredItem[]): Promise<RestrictedItem[]> {
  const known = await findMedicines(
    db,
    items.flatMap((item) => item.medicinePublicId ?? []),
  );
  const result: RestrictedItem[] = [];
  for (const item of items) {
    const medicine = known.find(({ publicId }) => publicId === item.medicinePublicId);
    // A medicine that left the catalogue after the request keeps the strict rule.
    const rule = medicine?.prescriptionRule ?? (item.medicinePublicId ? 'required' : await findRuleForText(db, item.medicineName));
    result.push({ ...item, rule, medicine });
  }
  return result;
}

/** Other makers of the same contents, strength and form. Never for a medicine that needs a prescription. */
export async function permittedSubstitutes(db: Queryable, item: RestrictedItem): Promise<Medicine[]> {
  if (!item.allowSubstitute || item.rule !== 'not_required' || !item.medicine) return [];
  return (await findAlternatives(db, item.medicine)).filter(({ prescriptionRule }) => prescriptionRule === 'not_required');
}

/**
 * Turns the pharmacy's answer into lines. The name of a requested medicine always comes from the request, so a pharmacy
 * cannot replace one silently: another medicine is only possible as a substitute, which the customer must approve.
 */
async function buildLines(db: Queryable, items: RestrictedItem[], answers: QuotationBody['items']): Promise<NewLine[]> {
  const problems: FieldProblem[] = [];
  const lines: NewLine[] = [];
  const refuse = (code: string, position: number, message: string) => {
    throw new AppError(422, code, message, [{ field: `items.${position}`, message }]);
  };
  for (const [index, item] of items.entries()) {
    const given = answers.filter(({ requestItemId }) => requestItemId === String(item.position));
    const answer = given[0];
    if (given.length !== 1 || !answer) {
      problems.push({ field: `items.${index}`, message: `Give one answer for ${item.medicineName}` });
      continue;
    }
    const line = { requestItemId: item.id, medicineId: item.medicineId, medicineName: item.medicineName, strength: item.strength, unit: item.unit };
    if (answer.lineType === 'unavailable') {
      lines.push({ ...line, lineType: 'unavailable', quantity: 0, mrp: '0.00', unitPrice: '0.00', taxPercent: '0.00', substitutionReason: null });
      continue;
    }
    if (item.rule === 'prohibited') refuse('MEDICINE_NOT_ORDERABLE', index, `${item.medicineName} cannot be sold online. Mark it as not available`);
    if (toPaise(answer.unitPrice) > toPaise(answer.mrp)) refuse('PRICE_ABOVE_MRP', index, `The price of ${item.medicineName} is above its MRP`);
    const prices = { quantity: answer.quantity, mrp: answer.mrp, unitPrice: answer.unitPrice, taxPercent: answer.taxPercent };
    if (answer.lineType === 'requested') {
      if (answer.quantity > item.quantity) problems.push({ field: `items.${index}`, message: `The customer asked for ${item.quantity} of ${item.medicineName}` });
      lines.push({ ...line, ...prices, lineType: 'requested', substitutionReason: null });
      continue;
    }
    const substitute = (await permittedSubstitutes(db, item)).find(({ publicId }) => publicId === answer.medicineId);
    if (!substitute) {
      refuse('SUBSTITUTION_NOT_ALLOWED', index, `This cannot be offered instead of ${item.medicineName}`);
      continue;
    }
    lines.push({
      requestItemId: item.id,
      ...prices,
      lineType: 'substitute',
      medicineId: substitute.id,
      medicineName: substitute.brandName,
      strength: substitute.strength,
      unit: substitute.packSize,
      substitutionReason: answer.substitutionReason,
    });
  }
  if (answers.length > items.length) problems.push({ field: 'items', message: 'There are more answers than medicines' });
  if (problems.length) throw new AppError(400, 'VALIDATION_FAILED', problems[0]!.message, problems);
  return lines;
}

/** Fees come from the settings of the area, never from the pharmacy. */
async function price({ tx, request, reservation }: Held, body: QuotationBody) {
  const items = await withRules(tx, await requests.listItems(tx, [request.id]));
  const lines = await buildLines(tx, items, body.items);
  // A customer may reject any substitute, so a discount may only cover what is certain to stay.
  const certain = totalOf(lines.filter(({ lineType }) => lineType === 'requested'));
  if (toPaise(body.discount) > certain) {
    const message = 'The discount is more than the price of the requested medicines';
    throw new AppError(400, 'VALIDATION_FAILED', message, [{ field: 'discount', message }]);
  }
  const rule = await quotations.findFeeRule(tx, request.serviceAreaId);
  return { items, lines, rule, amounts: amountsOf(lines, body.discount, rule, reservation.distanceMeters) };
}

async function insertDraft(held: Held, user: User, body: QuotationBody, version: number, revisionReason: string | null) {
  const { lines, rule, amounts } = await price(held, body);
  const publicId = ulid();
  await quotations.insertQuotation(
    held.tx,
    {
      ...amounts,
      publicId,
      version,
      revisionReason,
      reservationId: held.reservation.id,
      pharmacyId: held.business.id,
      feeRuleId: rule.id,
      distanceMeters: held.reservation.distanceMeters,
      notes: body.notes,
      preparedBy: user.id,
    },
    lines,
  );
  return (await quotations.findPharmacyQuotation(held.tx, held.business.id, publicId))!;
}

export const createDraft = (dependencies: Dependencies, user: User, reservationId: string, body: QuotationBody) =>
  whileHolding(dependencies, user, reservationId, async (held) => {
    if ((await quotations.listReservationQuotations(held.tx, held.reservation.id)).length) {
      throw new AppError(409, 'QUOTATION_EXISTS', 'This request already has a quotation. Edit or revise it');
    }
    await beginReview(held, user);
    return (await viewAll(held.tx, [await insertDraft(held, user, body, 1, null)]))[0];
  });

/** Finds the reservation behind a quotation of this pharmacy, then runs the work while it holds that reservation. */
async function onQuotation<T>(dependencies: Dependencies, user: User, quotationId: string, work: (held: Held, quotation: Quotation) => Promise<T>): Promise<T> {
  const { db } = dependencies;
  const business = await requireApproved(db, user);
  const found = await quotations.findPharmacyQuotation(db, business.id, quotationId);
  if (!found) throw noQuotation();
  const reservation = await reservations.findReservationById(db, found.reservationId);
  return whileHolding(dependencies, user, reservation.publicId, async (held) =>
    work(held, (await quotations.findPharmacyQuotation(held.tx, business.id, quotationId))!),
  );
}

const notDraft = () => new AppError(409, 'NOT_A_DRAFT', 'This quotation was already sent');

export const editDraft = (dependencies: Dependencies, user: User, quotationId: string, body: QuotationBody) =>
  onQuotation(dependencies, user, quotationId, async (held, quotation) => {
    if (quotation.status !== 'draft') throw notDraft();
    const { lines, amounts } = await price(held, body);
    await quotations.replaceDraft(held.tx, quotation.id, amounts, body.notes, lines);
    return (await viewAll(held.tx, [(await quotations.findPharmacyQuotation(held.tx, held.business.id, quotationId))!]))[0];
  });

/** A medicine that needs a prescription is quoted only after a pharmacist of this pharmacy has approved one. */
async function requireReadyToSend({ tx, request, reservation }: Held, quotation: Quotation): Promise<void> {
  const offered = (await quotations.listLines(tx, [quotation.id])).filter(({ lineType }) => lineType !== 'unavailable');
  if (!offered.length) throw new AppError(422, 'NOTHING_AVAILABLE', 'Nothing in this quotation is available. Release the request instead');
  const items = await withRules(tx, await requests.listItems(tx, [request.id]));
  const restricted = items.filter((item) => item.rule !== 'not_required' && offered.some((line) => line.requestItemId === item.id));
  if (!restricted.length) return;
  const reviews = await reservations.listReviews(tx, reservation);
  const isChecked = reviews.every(({ review }) => review) && reviews.some(({ review }) => review?.decision === 'approved');
  if (isChecked) return;
  const names = restricted.map(({ medicineName }) => medicineName).join(', ');
  throw new AppError(422, 'PRESCRIPTION_NOT_APPROVED', `A pharmacist must check every prescription and approve one before you quote ${names}`);
}

async function send({ tx, reservation }: Held, quotation: Quotation): Promise<number> {
  const { decisionMinutes } = await getOrderSettings(tx);
  await quotations.submitQuotation(tx, quotation.id, decisionMinutes);
  await reservations.extendReservation(tx, reservation.id, decisionMinutes);
  return decisionMinutes;
}

/** The quotation stands even if the text cannot be sent. The customer also sees it on the website. */
async function tellCustomer({ db, sms }: Dependencies, request: StoredRequest, minutes: number): Promise<void> {
  try {
    const customer = await findUserById(db, request.customerId);
    if (customer?.phone) await sms.send({ to: customer.phone, template: 'quotation_ready', values: { requestNumber: request.requestNumber, minutes } });
  } catch (error) {
    logger.error({ err: error }, 'The customer could not be told about a quotation');
  }
}

export async function submit(dependencies: Dependencies, user: User, quotationId: string) {
  const { request, minutes, view } = await onQuotation(dependencies, user, quotationId, async (held, quotation) => {
    const { tx, request } = held;
    if (quotation.status === 'submitted') return { request, minutes: undefined, view: (await viewAll(tx, [quotation]))[0] }; // pressed twice
    if (quotation.status !== 'draft') throw notDraft();
    await requireReadyToSend(held, quotation);
    const minutes = await send(held, quotation);
    await requests.changeStatus(tx, {
      requestId: request.id,
      from: request.status,
      to: 'quotation_pending_approval',
      actorRole: 'pharmacy',
      actorId: user.id,
    });
    return { request, minutes, view: (await viewAll(tx, [(await quotations.findPharmacyQuotation(tx, held.business.id, quotationId))!]))[0] };
  });
  if (minutes) await tellCustomer(dependencies, request, minutes);
  return view;
}

/** Replaces a sent quotation until the customer has decided. The old version stays in the history. */
export async function revise(dependencies: Dependencies, user: User, quotationId: string, { reason, ...body }: QuotationBody & { reason: string }) {
  const { request, minutes, view } = await onQuotation(dependencies, user, quotationId, async (held, quotation) => {
    const { tx, request } = held;
    if (quotation.status !== 'submitted') throw new AppError(409, 'QUOTATION_NOT_OPEN', 'This quotation can no longer be changed');
    const { maxRevisions } = await getOrderSettings(tx);
    if (quotation.version > maxRevisions) throw new AppError(409, 'REVISION_LIMIT', `A quotation can be changed ${maxRevisions} times`);
    await quotations.supersedeQuotation(tx, quotation.id);
    const next = await insertDraft(held, user, body, quotation.version + 1, reason);
    await requireReadyToSend(held, next);
    const minutes = await send(held, next);
    await recordEvent(tx, { type: 'quotation.revised', requestId: request.id });
    return { request, minutes, view: (await viewAll(tx, [(await quotations.findPharmacyQuotation(tx, held.business.id, next.publicId))!]))[0] };
  });
  await tellCustomer(dependencies, request, minutes);
  return view;
}

export async function listForPharmacy(
  dependencies: Dependencies,
  user: User,
  filter: { status?: QuotationStatus | undefined; cursor?: string | undefined; limit: number },
) {
  const { db } = dependencies;
  const business = await requireBusiness(db, user);
  await settleOverdue(dependencies, { pharmacyId: business.id });
  const found = await quotations.listPharmacyQuotations(db, business.id, { status: filter.status, before: filter.cursor, limit: filter.limit + 1 });
  const page = found.slice(0, filter.limit);
  return { items: await viewAll(db, page), nextCursor: found.length > filter.limit ? (page.at(-1)?.publicId ?? null) : null };
}

// ---------------------------------------------------------------- The customer's answer

export async function listForCustomer({ db }: Dependencies, user: User, requestId: string) {
  const request = await requests.findCustomerRequest(db, user.id, requestId);
  if (!request) throw notFound('This request was not found');
  return viewAll(db, await quotations.listRequestQuotations(db, request.id));
}

interface Offer {
  tx: Queryable;
  request: StoredRequest;
  quotation: Quotation;
  reservation: reservations.Reservation;
}

/** Runs the customer's answer with the order locked, and only while the quotation is open. */
async function onOffer<T>(dependencies: Dependencies, user: User, quotationId: string, work: (offer: Offer) => Promise<T>): Promise<T> {
  const { db } = dependencies;
  const found = await quotations.findCustomerQuotation(db, user.id, quotationId);
  if (!found) throw noQuotation();
  await settleOverdue(dependencies, { requestId: found.requestId });
  return withTransaction(db, async (tx) => {
    const request = await requests.lockRequest(tx, found.requestId);
    const quotation = (await quotations.findCustomerQuotation(tx, user.id, quotationId))!;
    const reservation = await reservations.findReservationById(tx, quotation.reservationId);
    if (quotation.status === 'expired' || reservation.isOverdue) throw new AppError(410, 'QUOTATION_EXPIRED', 'The time to answer this quotation ran out');
    if (quotation.status === 'superseded') throw new AppError(409, 'QUOTATION_NOT_OPEN', 'The pharmacy changed this quotation. Please look at the new one');
    return work({ tx, request, quotation, reservation });
  });
}

const requireOpen = ({ status }: Quotation) => {
  if (status !== 'submitted') throw new AppError(409, 'QUOTATION_NOT_OPEN', 'This quotation was already answered or withdrawn');
};

/** Approves or rejects one substitute. The answer can be changed until the quotation is accepted. */
export const decideSubstitute = (dependencies: Dependencies, user: User, quotationId: string, itemId: string, decision: 'approved' | 'rejected') =>
  onOffer(dependencies, user, quotationId, async ({ tx, request, quotation }) => {
    requireOpen(quotation);
    const lines = await quotations.listLines(tx, [quotation.id]);
    const line = lines.find((entry) => String(entry.position) === itemId && entry.lineType === 'substitute');
    if (!line) throw notFound('This substitute was not found');
    const kept = lines.filter((entry) => (entry === line ? decision === 'approved' : entry.customerDecision !== 'rejected'));
    await quotations.saveDecision(tx, line, decision, toRupees(totalOf(kept)));
    await recordEvent(tx, { type: 'order.changed', requestId: request.id });
    return (await viewAll(tx, [(await quotations.findCustomerQuotation(tx, user.id, quotationId))!]))[0];
  });

export const accept = (dependencies: Dependencies, user: User, quotationId: string, expectedTotal: string) =>
  onOffer(dependencies, user, quotationId, async ({ tx, request, quotation, reservation }) => {
    const view = async () => (await viewAll(tx, [(await quotations.findCustomerQuotation(tx, user.id, quotationId))!]))[0];
    if (quotation.status === 'accepted') return view(); // pressed twice
    requireOpen(quotation);
    const lines = await quotations.listLines(tx, [quotation.id]);
    if (lines.some(({ customerDecision }) => customerDecision === 'pending')) {
      throw new AppError(422, 'SUBSTITUTIONS_PENDING', 'Approve or reject every substitute first');
    }
    if (!lines.some(({ quantity, customerDecision }) => quantity > 0 && customerDecision !== 'rejected')) {
      throw new AppError(422, 'NOTHING_AVAILABLE', 'Nothing is left in this quotation. Please reject it');
    }
    if (toPaise(expectedTotal) !== toPaise(quotation.grandTotal)) {
      throw new AppError(409, 'TOTAL_CHANGED', `The total is now ₹${quotation.grandTotal}. Please check it again`);
    }
    await quotations.decideQuotation(tx, quotation.id, 'accepted');
    await reservations.extendReservation(tx, reservation.id, (await getOrderSettings(tx)).paymentMinutes);
    await requests.changeStatus(tx, { requestId: request.id, from: request.status, to: 'payment_pending', actorRole: 'customer', actorId: user.id });
    return view();
  });

/** Returns the public ID of the request, so the caller can show it again. */
export const reject = (dependencies: Dependencies, user: User, quotationId: string, reason: string) =>
  onOffer(dependencies, user, quotationId, async ({ tx, request, quotation, reservation }) => {
    if (quotation.status === 'rejected') return request.publicId;
    requireOpen(quotation);
    await quotations.decideQuotation(tx, quotation.id, 'rejected', reason);
    await closeReservation(tx, request, reservation, {
      status: 'quotation_rejected',
      actor: { role: 'customer', id: user.id },
      reason: `The quotation was rejected: ${reason}`,
    });
    return request.publicId;
  });
