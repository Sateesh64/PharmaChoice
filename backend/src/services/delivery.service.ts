import { logger } from '../config/logger.js';
import * as assignments from '../repositories/assignment.repository.js';
import type { Assignment } from '../repositories/assignment.repository.js';
import { insertAudit } from '../repositories/audit.repository.js';
import * as deliveries from '../repositories/delivery.repository.js';
import type { DeliveryCode } from '../repositories/delivery.repository.js';
import { recordEvent } from '../repositories/event.repository.js';
import { lockUnusedFiles } from '../repositories/file.repository.js';
import * as requests from '../repositories/request.repository.js';
import type { StoredRequest } from '../repositories/request.repository.js';
import { findInboxEntry } from '../repositories/reservation.repository.js';
import { listDocuments } from '../repositories/rider.repository.js';
import { getRiderSettings } from '../repositories/settings.repository.js';
import type { Client, Role, User } from '../types/auth.js';
import type { Dependencies, Queryable } from '../types/dependencies.js';
import { carryingStatuses, statusLabels, type RequestStatus } from '../types/request.js';
import { randomCode, sameHash } from '../utils/crypto.js';
import { decrypt, encrypt } from '../utils/encryption.js';
import { AppError, notFound } from '../utils/errors.js';
import { metersBetween, type Point } from '../utils/geo.js';
import { withTransaction } from '../utils/transaction.js';
import { getDelivery } from './assignment.service.js';
import { adminAssignmentView } from './assignment.view.js';
import { requireBusiness } from './business.service.js';
import type { SmsMessage } from './integrations/sms/interface.js';
import { limitUse } from './limit.service.js';
import { scan as checkScan } from './qr.service.js';
import { requireRider } from './rider.service.js';
import { recordRiderPay, startComplaintWindow } from './settlement.service.js';

const noOrder = () => notFound('This order was not found');
const wrongStatus = (status: RequestStatus) => new AppError(409, 'WRONG_STATUS', `This cannot be done now. The status is: ${statusLabels[status]}`);

/** A text is a help, not a condition: the step is saved, and the website shows it too. */
async function tell({ sms }: Pick<Dependencies, 'sms'>, message: SmsMessage): Promise<void> {
  await sms.send(message).catch((error: unknown) => logger.error({ err: error }, 'A text about a delivery could not be sent'));
}

// ---------------------------------------------------------------- Steps of the rider

interface Step {
  tx: Queryable;
  request: StoredRequest;
  assignment: Assignment;
  /** Changes the status in the name of this rider. */
  moveTo: (status: RequestStatus, reason?: string) => Promise<void>;
}

/** Runs one step on a delivery that this rider holds now, with the order locked. A returned error is thrown after saving. */
async function onDelivery(dependencies: Dependencies, user: User, assignmentId: string, work: (step: Step) => Promise<AppError | void>): Promise<void> {
  const { db } = dependencies;
  const rider = await requireRider(db, user);
  const found = await assignments.findAssignment(db, rider.id, assignmentId);
  if (!found) throw noOrder();
  const problem = await withTransaction(db, async (tx) => {
    const request = await requests.lockRequest(tx, found.requestId);
    const assignment = (await assignments.findAssignment(tx, rider.id, assignmentId))!;
    if (assignment.status === 'completed' && request.status === 'delivered') throw new AppError(409, 'ALREADY_DELIVERED', 'This order is already delivered');
    if (assignment.status !== 'accepted') throw new AppError(409, 'WRONG_STATUS', 'You do not hold this order any more');
    return work({
      tx,
      request,
      assignment,
      moveTo: (to, reason) => requests.changeStatus(tx, { requestId: request.id, from: request.status, to, actorRole: 'rider', actorId: user.id, reason: reason ?? null }),
    });
  });
  if (problem) throw problem;
}

export async function start(dependencies: Dependencies, user: User, assignmentId: string) {
  await onDelivery(dependencies, user, assignmentId, async ({ request, moveTo }) => {
    if (request.status === 'rider_to_pharmacy') return; // pressed twice
    if (request.status !== 'rider_assigned') throw wrongStatus(request.status);
    await moveTo('rider_to_pharmacy');
  });
  return getDelivery(dependencies, user, assignmentId);
}

export async function arrive(dependencies: Dependencies, user: User, assignmentId: string, place: Point) {
  const { pharmacyMeters } = await getRiderSettings(dependencies.db);
  await onDelivery(dependencies, user, assignmentId, async ({ tx, request, assignment, moveTo }) => {
    if (request.status === 'rider_at_pharmacy') return;
    if (request.status !== 'rider_to_pharmacy') throw wrongStatus(request.status);
    const distance = metersBetween(place, { latitude: assignment.pharmacyLatitude, longitude: assignment.pharmacyLongitude });
    if (distance > pharmacyMeters) throw new AppError(422, 'TOO_FAR', `You are about ${distance} m from the pharmacy. Go closer and try again`);
    await deliveries.insertVisit(tx, assignment.id, assignment.pharmacyId);
    await moveTo('rider_at_pharmacy');
  });
  return getDelivery(dependencies, user, assignmentId);
}

export async function scan(dependencies: Dependencies, user: User, assignmentId: string, input: Point & { qrToken: string }) {
  await checkScan(dependencies, user, assignmentId, input);
  return getDelivery(dependencies, user, assignmentId);
}

const ownerOf = (requestId: number) => `delivery:${requestId}`;

/** The rider has the package. From now on a code of the customer is needed to finish. It is saved encrypted. */
export async function collect(dependencies: Dependencies, user: User, assignmentId: string) {
  let message: SmsMessage | undefined;
  await onDelivery(dependencies, user, assignmentId, async ({ tx, request, assignment, moveTo }) => {
    if (request.status === 'collected') return;
    if (request.status !== 'qr_verified') throw new AppError(409, 'QR_NOT_VERIFIED', 'Scan the code of the pharmacy first');
    if (!assignment.handedOverAt) throw new AppError(409, 'HANDOVER_MISSING', 'The pharmacy must confirm the handover first');
    const { codeHours } = await getRiderSettings(tx);
    const code = randomCode();
    await deliveries.saveCollection(tx, assignment.id);
    await deliveries.insertCode(tx, request.id, encrypt(code, ownerOf(request.id)), codeHours);
    await moveTo('collected');
    const { customerPhone } = await requests.findPhones(tx, request.id, assignment.pharmacyId);
    message = { to: customerPhone, template: 'delivery_code', values: { requestNumber: request.requestNumber, code } };
  });
  if (message) await tell(dependencies, message);
  return getDelivery(dependencies, user, assignmentId);
}

export async function depart(dependencies: Dependencies, user: User, assignmentId: string) {
  await onDelivery(dependencies, user, assignmentId, async ({ request, moveTo }) => {
    if (request.status === 'rider_to_customer') return;
    if (request.status !== 'collected') throw wrongStatus(request.status);
    await moveTo('rider_to_customer');
  });
  return getDelivery(dependencies, user, assignmentId);
}

/** Normally the position does this by itself (location.service). */
export async function near(dependencies: Dependencies, user: User, assignmentId: string) {
  await onDelivery(dependencies, user, assignmentId, async ({ request, moveTo }) => {
    if (request.status === 'out_for_delivery') return;
    if (request.status !== 'rider_to_customer') throw wrongStatus(request.status);
    await moveTo('out_for_delivery');
  });
  return getDelivery(dependencies, user, assignmentId);
}

function problemWith(code: DeliveryCode | undefined): AppError | undefined {
  if (!code || code.verifiedAt) return new AppError(409, 'WRONG_STATUS', 'This order has no code to check');
  if (code.attemptsLeft <= 0) return new AppError(423, 'OTP_LOCKED', 'Too many wrong codes. Please contact support, who can finish this delivery');
  if (code.isExpired) return new AppError(410, 'OTP_EXPIRED', 'This code has expired. Ask the customer to open the order, where a new code appears');
  return undefined;
}

/** Closes the order, pays the rider's share into the next payout, and starts the time in which the customer can complain. */
async function finish(tx: Queryable, assignment: Assignment, options = { failed: false }): Promise<void> {
  await assignments.endAssignment(tx, assignment, 'completed');
  await recordRiderPay(tx, assignment, options);
  await startComplaintWindow(tx, assignment.requestId);
}

/** Only the customer's code ends a delivery. Wrong tries are counted, even though the reply is an error. */
export async function deliver(dependencies: Dependencies, user: User, assignmentId: string, input: { code: string; place: Point | null }) {
  let message: SmsMessage | undefined;
  await onDelivery(dependencies, user, assignmentId, async ({ tx, request, assignment, moveTo }) => {
    if (request.status !== 'rider_to_customer' && request.status !== 'out_for_delivery') throw wrongStatus(request.status);
    const code = await deliveries.lockCode(tx, request.id);
    const problem = problemWith(code);
    if (problem) return problem;
    if (!sameHash(input.code, decrypt(code!.codeEncrypted, ownerOf(request.id)))) {
      await deliveries.countWrongCode(tx, request.id);
      const left = code!.attemptsLeft - 1;
      return new AppError(400, 'OTP_INVALID', left ? `This code is wrong. ${left} ${left === 1 ? 'try' : 'tries'} left` : 'This code is wrong, and it was the last try. Please contact support');
    }
    await deliveries.saveDelivery(tx, request.id, { method: 'otp', userId: user.id, place: input.place, proofFileId: null });
    await moveTo('delivered');
    await finish(tx, assignment);
    const { customerPhone } = await requests.findPhones(tx, request.id, assignment.pharmacyId);
    message = { to: customerPhone, template: 'order_delivered', values: { requestNumber: request.requestNumber } };
    return undefined;
  });
  if (message) await tell(dependencies, message);
  return getDelivery(dependencies, user, assignmentId);
}

/** Nobody was there, or the customer refused. The rider brings the package back, and the pharmacy confirms that. */
export async function fail(dependencies: Dependencies, user: User, assignmentId: string, reason: string) {
  let messages: SmsMessage[] = [];
  await onDelivery(dependencies, user, assignmentId, async ({ tx, request, assignment, moveTo }) => {
    if (request.status === 'delivery_failed') return;
    if (request.status !== 'rider_to_customer' && request.status !== 'out_for_delivery') throw wrongStatus(request.status);
    await moveTo('delivery_failed', reason);
    const { customerPhone, pharmacyPhone } = await requests.findPhones(tx, request.id, assignment.pharmacyId);
    messages = [customerPhone, pharmacyPhone].map((to) => ({ to, template: 'delivery_failed', values: { requestNumber: request.requestNumber } }));
  });
  for (const message of messages) await tell(dependencies, message);
  return getDelivery(dependencies, user, assignmentId);
}

// ---------------------------------------------------------------- The customer's code

/** Shown only to the customer. When the code has run out, looking at it makes a new one, without new tries. */
export async function getCode({ db, redis }: Dependencies, user: User, requestId: string) {
  await limitUse(redis, { name: 'delivery-code', subject: user.publicId, max: 60, seconds: 60 });
  return withTransaction(db, async (tx) => {
    const request = await requests.findCustomerRequest(tx, user.id, requestId, { lock: true });
    if (!request) throw noOrder();
    if (!carryingStatuses.includes(request.status)) throw new AppError(409, 'WRONG_STATUS', 'The code appears when the rider has collected your order');
    let code = (await deliveries.lockCode(tx, request.id))!;
    if (code.isExpired && code.attemptsLeft > 0) {
      const { codeHours } = await getRiderSettings(tx);
      await deliveries.renewCode(tx, request.id, encrypt(randomCode(), ownerOf(request.id)), codeHours);
      code = (await deliveries.lockCode(tx, request.id))!;
    }
    return { code: decrypt(code.codeEncrypted, ownerOf(request.id)), expiresAt: code.expiresAt.toISOString(), isLocked: code.attemptsLeft <= 0 };
  });
}

// ---------------------------------------------------------------- The pharmacy's side

/** Finds an order that this pharmacy sold. */
async function findOwnOrder(db: Queryable, user: User, requestId: string): Promise<number> {
  const business = await requireBusiness(db, user);
  const entry = await findInboxEntry(db, business.id, requestId);
  const live = entry && (await assignments.findLiveAssignment(db, entry.requestId));
  if (!entry) throw noOrder();
  if (live?.pharmacyId !== business.id) throw notFoundRider();
  return entry.requestId;
}
const notFoundRider = () => new AppError(404, 'NO_RIDER_YET', 'No rider has this order yet');

/** So that the pharmacist can compare the person at the counter. The photo is behind a link that works for two minutes. */
export async function getRiderCard({ db, storage }: Dependencies, user: User, requestId: string) {
  const live = await assignments.findLiveAssignment(db, await findOwnOrder(db, user, requestId));
  const isHere = live?.status === 'accepted';
  if (!live) throw notFoundRider();
  const photo = isHere ? (await listDocuments(db, live.riderId)).find(({ documentType, status }) => documentType === 'photo' && status === 'approved') : undefined;
  return {
    name: live.riderName,
    vehicleType: live.vehicleType,
    ...(live.vehicleNumber ? { vehicleNumber: live.vehicleNumber } : {}),
    ...(photo ? { photoUrl: await storage.createViewUrl(photo.storageKey, photo.mimeType) } : {}),
    ...(isHere && live.riderPhone ? { phone: live.riderPhone } : {}),
    ...(live.arrivedAt ? { arrivedAt: live.arrivedAt.toISOString() } : {}),
    ...(live.verifiedAt ? { verifiedAt: live.verifiedAt.toISOString() } : {}),
    ...(live.handedOverAt ? { handedOverAt: live.handedOverAt.toISOString() } : {}),
    ...(live.collectedAt ? { collectedAt: live.collectedAt.toISOString() } : {}),
  };
}

export async function handOver({ db }: Dependencies, user: User, requestId: string): Promise<void> {
  const id = await findOwnOrder(db, user, requestId);
  await withTransaction(db, async (tx) => {
    const request = await requests.lockRequest(tx, id);
    const live = await assignments.findLiveAssignment(tx, id);
    if (live?.handedOverAt) return; // pressed twice
    if (live?.status !== 'accepted' || request.status !== 'qr_verified') throw new AppError(409, 'QR_NOT_VERIFIED', 'The rider must scan your code first');
    if (request.preparationStatus !== 'ready') throw new AppError(409, 'NOT_PACKED', 'Make the bill and mark the order as packed first');
    await deliveries.saveHandover(tx, live.id, user.id);
    await recordEvent(tx, { type: 'order.handed_over', requestId: id });
  });
}

/** The package is back. The pharmacist decides what happens to the medicines, so the stock is not changed. */
async function takeReturn(tx: Queryable, requestId: number, actor: { role: Role; id: number }): Promise<void> {
  const request = await requests.lockRequest(tx, requestId);
  if (request.status === 'returned') return;
  const live = await assignments.findLiveAssignment(tx, requestId);
  if (request.status !== 'delivery_failed' || !live) throw wrongStatus(request.status);
  await requests.changeStatus(tx, { requestId, from: request.status, to: 'returned', actorRole: actor.role, actorId: actor.id });
  await finish(tx, live, { failed: true });
}

export async function confirmReturn({ db }: Dependencies, user: User, requestId: string): Promise<void> {
  const id = await findOwnOrder(db, user, requestId);
  await withTransaction(db, (tx) => takeReturn(tx, id, { role: 'pharmacy', id: user.id }));
}

// ---------------------------------------------------------------- When a camera, a GPS or a phone does not work

/** Runs one step in the name of an administrator, with the order locked and the reason saved. */
async function byAdmin(
  { db }: Dependencies,
  admin: User,
  requestId: string,
  input: { action: string; reason: string },
  client: Client,
  work: (tx: Queryable, request: StoredRequest, live: Assignment) => Promise<void>,
) {
  const id = await requests.findRequestId(db, requestId);
  if (!id) throw noOrder();
  await withTransaction(db, async (tx) => {
    const request = await requests.lockRequest(tx, id);
    const live = await assignments.findLiveAssignment(tx, id);
    if (live?.status !== 'accepted') throw new AppError(409, 'WRONG_STATUS', 'No rider holds this order now');
    await work(tx, request, live);
    await insertAudit(tx, {
      actorId: admin.id,
      action: input.action,
      entityType: 'request',
      entityId: id,
      before: { status: request.status },
      after: { reason: input.reason },
      ip: client.ip,
    });
  });
  return adminAssignmentView((await assignments.findLiveAssignment(db, id))!);
}

/** Replaces the scan. The pharmacy must still confirm the handover. */
export const verifyByAdmin = (dependencies: Dependencies, admin: User, requestId: string, reason: string, client: Client) =>
  byAdmin(dependencies, admin, requestId, { action: 'request.verify_pharmacy', reason }, client, async (tx, request, live) => {
    const change = (from: RequestStatus, to: RequestStatus) =>
      requests.changeStatus(tx, { requestId: request.id, from, to, actorRole: 'admin', actorId: admin.id, reason });
    if (request.status === 'rider_to_pharmacy') {
      await deliveries.insertVisit(tx, live.id, live.pharmacyId);
      await change(request.status, 'rider_at_pharmacy');
    } else if (request.status !== 'rider_at_pharmacy') throw wrongStatus(request.status);
    await deliveries.verifyVisit(tx, live.id, { adminId: admin.id });
    await change('rider_at_pharmacy', 'qr_verified');
  });

/** Replaces the customer's code. Needs a reason and a proof, such as a photo of a signed receipt. */
export const completeByAdmin = (dependencies: Dependencies, admin: User, requestId: string, input: { reason: string; proofFileId: string }, client: Client) =>
  byAdmin(dependencies, admin, requestId, { action: 'request.complete_delivery', reason: input.reason }, client, async (tx, request, live) => {
    if (!carryingStatuses.includes(request.status)) throw wrongStatus(request.status);
    const proofFileId = (await lockUnusedFiles(tx, admin.id, 'proof', [input.proofFileId])).get(input.proofFileId);
    if (!proofFileId) throw new AppError(422, 'FILE_NOT_USABLE', 'This file is missing or was already used. Please upload it again');
    await deliveries.saveDelivery(tx, request.id, { method: 'admin_override', userId: admin.id, place: null, proofFileId });
    await requests.changeStatus(tx, { requestId: request.id, from: request.status, to: 'delivered', actorRole: 'admin', actorId: admin.id, reason: input.reason });
    await finish(tx, live);
  });

export const returnByAdmin = (dependencies: Dependencies, admin: User, requestId: string, reason: string, client: Client) =>
  byAdmin(dependencies, admin, requestId, { action: 'request.confirm_return', reason }, client, (tx, request) => takeReturn(tx, request.id, { role: 'admin', id: admin.id }));
