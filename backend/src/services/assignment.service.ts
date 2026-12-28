import { ulid } from 'ulid';
import { logger } from '../config/logger.js';
import { riderPolicy } from '../config/riderPolicy.js';
import * as assignments from '../repositories/assignment.repository.js';
import type { Assignment, AssignmentGroup, Strategy } from '../repositories/assignment.repository.js';
import { insertAudit } from '../repositories/audit.repository.js';
import { recordEvent } from '../repositories/event.repository.js';
import * as requests from '../repositories/request.repository.js';
import type { StoredRequest } from '../repositories/request.repository.js';
import * as riders from '../repositories/rider.repository.js';
import type { Rider } from '../repositories/rider.repository.js';
import { getRiderSettings, type RiderSettings } from '../repositories/settings.repository.js';
import type { Client, Role, User } from '../types/auth.js';
import type { Dependencies, Queryable } from '../types/dependencies.js';
import { beforeCollectionStatuses, statusLabels } from '../types/request.js';
import { AppError, notFound } from '../utils/errors.js';
import { percentOf, toPaise, toRupees } from '../utils/money.js';
import { riderScore } from '../utils/riderScore.js';
import { withTransaction } from '../utils/transaction.js';
import { adminAssignmentView, assignmentView } from './assignment.view.js';
import { findRidersNear } from './position.service.js';
import { requireApprovedRider, requireRider } from './rider.service.js';

type Core = Pick<Dependencies, 'db' | 'redis' | 'sms'>;
interface Actor {
  role: Role | 'system';
  id: number | null;
}

// ---------------------------------------------------------------- Looking for a rider

/** Called when an order is paid, and when a rider drops out. The order must be locked. `searchRiders` then does the work. */
export const beginRiderSearch = (tx: Queryable, requestId: number) => assignments.beginSearch(tx, requestId);

/** Tells the customer and the pharmacy that a rider is coming. The assignment stands even if a text cannot be sent. */
async function tellAssigned({ db, sms }: Core, requestId: number): Promise<void> {
  try {
    const live = await assignments.findLiveAssignment(db, requestId);
    if (!live) return;
    const { customerPhone, pharmacyPhone } = await requests.findPhones(db, requestId, live.pharmacyId);
    for (const to of [customerPhone, pharmacyPhone]) await sms.send({ to, template: 'rider_assigned', values: { requestNumber: live.requestNumber } });
  } catch (error) {
    logger.error({ err: error }, 'A text about a rider could not be sent');
  }
}

interface Choice {
  riderId: number;
  distanceMeters: number | null;
  score: number | null;
}
interface Terms {
  strategy: Strategy;
  round: number;
  earning: string;
  adminId: number | null;
  actor: Actor;
  reason: string | null;
}

/** Gives the order to one rider. The order and the rider must be locked. */
async function assignTo(tx: Queryable, request: StoredRequest, choice: Choice, terms: Terms): Promise<void> {
  await assignments.closeOffers(tx, request.id, 'Another rider got this order');
  await assignments.insertAssignments(tx, request.id, [{ publicId: ulid(), ...choice }], { ...terms, status: 'accepted', seconds: 0 });
  await finishSearch(tx, request, terms.actor, terms.reason);
}

async function finishSearch(tx: Queryable, request: StoredRequest, actor: Actor, reason: string | null = null): Promise<void> {
  await assignments.endSearch(tx, request.id);
  await requests.changeStatus(tx, { requestId: request.id, from: request.status, to: 'rider_assigned', actorRole: actor.role, actorId: actor.id, reason });
}

/** The delivery fee of this order, times the rider's percentage. The offer promises this amount. */
async function earningOf(tx: Queryable, requestId: number): Promise<string> {
  const { deliveryFee, sharePercent } = await assignments.findEarningTerms(tx, requestId);
  return toRupees(percentOf(toPaise(deliveryFee), sharePercent));
}

/** Riders for the next round: the nearest distance that has someone new. After the last distance, everyone who did not refuse is asked again. */
async function chooseRiders(
  tx: Queryable,
  request: StoredRequest,
  near: Map<number, number>,
  search: { step: number },
  settings: RiderSettings,
): Promise<{ choices: Choice[]; step: number }> {
  const free = (await riders.findFreeRiders(tx, [...near.keys()], { requestId: request.id, serviceAreaId: request.serviceAreaId })).map((rider) => ({
    ...rider,
    distanceMeters: near.get(rider.id)!,
  }));
  const best = (candidates: typeof free, km: number) =>
    candidates
      .filter(({ distanceMeters }) => distanceMeters <= km * 1000)
      .map((rider) => ({ riderId: rider.id, distanceMeters: rider.distanceMeters, score: riderScore(rider, km * 1000) }))
      .toSorted((a, b) => b.score - a.score || a.distanceMeters - b.distanceMeters)
      .slice(0, settings.strategy === 'auto' ? 1 : settings.offersPerRound);

  for (const [step, km] of settings.radiiKm.entries()) {
    if (step < search.step) continue;
    const choices = best(free.filter(({ wasAsked }) => !wasAsked), km);
    if (choices.length) return { choices, step };
  }
  return { choices: best(free, settings.radiiKm.at(-1)!), step: settings.radiiKm.length };
}

/**
 * Does the next step of one order's search, if it is due. Safe to call twice at the same moment, and at any time:
 * MySQL decides what is still to do, and Redis only says where riders are.
 */
export async function searchRiders(dependencies: Core, requestId: number): Promise<void> {
  const { db, redis } = dependencies;
  const settings = await getRiderSettings(db);
  const place = await assignments.findSearch(db, requestId);
  if (!place?.isDue) return;
  const pharmacy = { latitude: place.pharmacyLatitude, longitude: place.pharmacyLongitude };
  const near = await findRidersNear(redis, pharmacy, settings.radiiKm.at(-1)!, settings.locationMaxAgeSeconds);

  const outcome = await withTransaction(db, async (tx) => {
    const request = await requests.lockRequest(tx, requestId);
    const search = await assignments.findSearch(tx, requestId);
    if (request.status !== 'paid' || !search?.isDue) return undefined;
    await assignments.expireOffers(tx, requestId);
    if (await assignments.countOpenOffers(tx, requestId)) return undefined;

    const { choices, step } = await chooseRiders(tx, request, near, search, settings);
    const round = search.round + 1;
    const isLast = step >= settings.radiiKm.length;
    const isNewAlert = isLast && !search.wasAlerted;
    const seconds = isLast || !choices.length ? Math.max(riderPolicy.repeatSearchSeconds, settings.offerSeconds) : settings.offerSeconds;
    await assignments.saveSearch(tx, requestId, { step: isLast ? step : step + 1, round, seconds, alert: isLast });
    if (isNewAlert) await recordEvent(tx, { type: 'rider_search.failed', requestId });
    if (!choices.length) return { isNewAlert, isAssigned: false, requestNumber: request.requestNumber };

    const earning = await earningOf(tx, requestId);
    await riders.countOffers(tx, choices.map(({ riderId }) => riderId), 'received');
    if (settings.strategy === 'auto') {
      const [choice] = choices;
      if ((await riders.lockFreeRider(tx, choice!.riderId)) !== 'free') {
        await assignments.hurrySearch(tx, requestId); // taken for another order a moment ago
        return undefined;
      }
      await riders.countOffers(tx, [choice!.riderId], 'accepted');
      await assignTo(tx, request, choice!, { strategy: 'auto', round, earning, adminId: null, actor: { role: 'system', id: null }, reason: null });
      return { isNewAlert: false, isAssigned: true, requestNumber: request.requestNumber };
    }
    await assignments.insertAssignments(tx, requestId, choices.map((choice) => ({ publicId: ulid(), ...choice })), {
      status: 'offered',
      strategy: 'offer',
      round,
      earning,
      seconds: settings.offerSeconds,
      adminId: null,
      reason: null,
    });
    return { isNewAlert, isAssigned: false, requestNumber: request.requestNumber };
  });
  if (outcome?.isNewAlert) logger.warn({ order: outcome.requestNumber }, 'No rider nearby accepted this order. An administrator can assign one by hand');
  if (outcome?.isAssigned) await tellAssigned(dependencies, requestId);
}

/** Never makes the caller fail: the order is saved, and the background worker tries again. */
export async function searchRidersSoon(dependencies: Core, requestId: number): Promise<void> {
  await searchRiders(dependencies, requestId).catch((error: unknown) => logger.error({ err: error, requestId }, 'The search for a rider could not go on'));
}

/** For the background worker. */
export async function searchForAll(dependencies: Core): Promise<{ searches: number }> {
  const due = await assignments.findDueSearches(dependencies.db, 100);
  for (const requestId of due) await searchRidersSoon(dependencies, requestId);
  return { searches: due.length };
}

// ---------------------------------------------------------------- The rider answers

const noOffer = () => notFound('This order was not found');
const taken = () => new AppError(409, 'OFFER_TAKEN', 'Another rider was faster');

export async function listOffers({ db }: Dependencies, user: User) {
  const rider = await requireRider(db, user);
  return (await assignments.listAssignments(db, { group: 'offers', riderId: rider.id, limit: 20 })).map(assignmentView);
}

/** The first rider to get here has the order. The lock makes the others wait, and a unique index refuses a second rider even if this code were wrong. */
export async function accept(dependencies: Core, user: User, offerId: string) {
  const { db } = dependencies;
  const rider = await requireApprovedRider(db, user);
  const offer = await assignments.findAssignment(db, rider.id, offerId);
  if (!offer) throw noOffer();
  const isNew = await withTransaction(db, async (tx) => {
    const request = await requests.lockRequest(tx, offer.requestId);
    const room = await riders.lockFreeRider(tx, rider.id);
    const current = (await assignments.findAssignment(tx, rider.id, offerId))!;
    if (current.status === 'accepted') return false; // pressed twice
    if (current.status === 'expired' || (current.status === 'offered' && current.isOverdue)) throw new AppError(410, 'OFFER_EXPIRED', 'The time to accept is over');
    if (current.status !== 'offered' || request.status !== 'paid') throw taken();
    if (room === 'not_ready') throw new AppError(409, 'RIDER_OFFLINE', 'Go online to accept orders');
    if (room === 'full') throw new AppError(409, 'AT_CAPACITY', 'Finish your current delivery first');
    await assignments.answerOffer(tx, current.id, 'accepted');
    await assignments.closeOffers(tx, request.id, 'Another rider got this order');
    await riders.countOffers(tx, [rider.id], 'accepted');
    await finishSearch(tx, request, { role: 'rider', id: user.id });
    return true;
  });
  if (isNew) await tellAssigned(dependencies, offer.requestId);
  return assignmentView((await assignments.findAssignment(db, rider.id, offerId))!);
}

export async function reject(dependencies: Core, user: User, offerId: string, reason: string | null): Promise<void> {
  const { db } = dependencies;
  const rider = await requireRider(db, user);
  const offer = await assignments.findAssignment(db, rider.id, offerId);
  if (!offer) throw noOffer();
  await withTransaction(db, async (tx) => {
    const request = await requests.lockRequest(tx, offer.requestId);
    const current = (await assignments.findAssignment(tx, rider.id, offerId))!;
    if (current.status === 'accepted') throw new AppError(409, 'WRONG_STATUS', 'You already accepted this order');
    if (current.status !== 'offered') return; // it is over anyway
    await assignments.answerOffer(tx, current.id, 'rejected', reason);
    if (!(await assignments.countOpenOffers(tx, request.id))) await assignments.hurrySearch(tx, request.id); // nobody left to wait for
  });
  await searchRidersSoon(dependencies, offer.requestId);
}

export async function listDeliveries(
  { db }: Dependencies,
  user: User,
  { status, cursor, limit }: { status: Exclude<AssignmentGroup, 'offers'>; cursor?: string | undefined; limit: number },
) {
  const rider = await requireRider(db, user);
  const found = await assignments.listAssignments(db, { group: status, riderId: rider.id, before: cursor, limit: limit + 1 });
  return { items: found.slice(0, limit).map(assignmentView), nextCursor: found.length > limit ? (found[limit - 1]?.publicId ?? null) : null };
}

export async function getDelivery({ db }: Pick<Dependencies, 'db'>, user: User, assignmentId: string) {
  const assignment = await assignments.findAssignment(db, (await requireRider(db, user)).id, assignmentId);
  if (!assignment) throw noOffer();
  return assignmentView(assignment);
}

// ---------------------------------------------------------------- A rider drops out

/** Takes the order from its rider and withdraws open offers. For an order that is being cancelled. The order must be locked. */
export async function stopRiders(tx: Queryable, requestId: number, reason: string): Promise<void> {
  await assignments.closeOffers(tx, requestId, reason);
  await assignments.endSearch(tx, requestId);
  const live = await assignments.findLiveAssignment(tx, requestId);
  if (!live) return;
  await assignments.endAssignment(tx, live, 'released', reason);
  await recordEvent(tx, { type: 'delivery.taken_back', requestId, riderId: live.riderId, byRider: false });
}

/** Before the handover the order can go to another rider. The search starts again from the nearest distance. */
async function takeBack(tx: Queryable, request: StoredRequest, live: Assignment, actor: Actor, reason: string): Promise<void> {
  if (!beforeCollectionStatuses.includes(request.status) || live.handedOverAt) {
    throw new AppError(409, 'ALREADY_COLLECTED', 'The package is already with the rider. Only an administrator can help now');
  }
  await assignments.endAssignment(tx, live, 'released', reason);
  await recordEvent(tx, { type: 'delivery.taken_back', requestId: request.id, riderId: live.riderId, byRider: actor.role === 'rider' });
  await requests.changeStatus(tx, { requestId: request.id, from: request.status, to: 'paid', actorRole: actor.role, actorId: actor.id, reason: 'The rider dropped out' });
  await assignments.beginSearch(tx, request.id);
}

export async function release(dependencies: Core, user: User, assignmentId: string, reason: string): Promise<void> {
  const { db } = dependencies;
  const rider = await requireRider(db, user);
  const found = await assignments.findAssignment(db, rider.id, assignmentId);
  if (!found) throw noOffer();
  await withTransaction(db, async (tx) => {
    const request = await requests.lockRequest(tx, found.requestId);
    const current = (await assignments.findAssignment(tx, rider.id, assignmentId))!;
    if (current.status === 'released') return; // pressed twice
    if (current.status !== 'accepted') throw new AppError(409, 'WRONG_STATUS', 'You do not hold this order');
    await takeBack(tx, request, current, { role: 'rider', id: user.id }, reason);
  });
  await searchRidersSoon(dependencies, found.requestId);
}

/** Used when an administrator suspends a rider. Packages that are already with the rider stay there, and the administrator sees them. */
export async function releaseAll(dependencies: Core, rider: Rider, adminId: number): Promise<void> {
  for (const { id, requestId } of await assignments.listAssignments(dependencies.db, { group: 'active', riderId: rider.id, limit: 10 })) {
    await withTransaction(dependencies.db, async (tx) => {
      const request = await requests.lockRequest(tx, requestId);
      const live = await assignments.findLiveAssignment(tx, requestId);
      if (live?.id !== id || live.status !== 'accepted' || live.handedOverAt || !beforeCollectionStatuses.includes(request.status)) return;
      await takeBack(tx, request, live, { role: 'admin', id: adminId }, 'You were suspended');
    });
    await searchRidersSoon(dependencies, requestId);
  }
}

// ---------------------------------------------------------------- The administrator assigns by hand

/** Works for an order without a rider, and moves an order from one rider to another before the handover. */
export async function assignByAdmin(dependencies: Core, admin: User, requestId: string, input: { riderId: string; reason: string }, client: Client) {
  const { db, redis } = dependencies;
  const id = await requests.findRequestId(db, requestId);
  const rider = await riders.findRider(db, input.riderId);
  if (!id) throw noOffer();
  if (!rider) throw notFound('This rider was not found');
  const place = await assignments.findSearch(db, id);
  const near = place ? await findRidersNear(redis, { latitude: place.pharmacyLatitude, longitude: place.pharmacyLongitude }, 100, 3600) : new Map<number, number>();
  await withTransaction(db, async (tx) => {
    let request = await requests.lockRequest(tx, id);
    const room = await riders.lockFreeRider(tx, rider.id);
    const live = await assignments.findLiveAssignment(tx, id);
    if (live?.riderId === rider.id && live.status === 'accepted') return; // pressed twice
    if (request.status !== 'paid' && !beforeCollectionStatuses.includes(request.status)) {
      throw new AppError(409, 'WRONG_STATUS', `This order needs no rider now. The status is: ${statusLabels[request.status]}`);
    }
    if (room === 'not_ready') throw new AppError(409, 'RIDER_NOT_AVAILABLE', `${rider.fullName} must be approved and online`);
    if (room === 'full') throw new AppError(409, 'AT_CAPACITY', `${rider.fullName} already has as many deliveries as they may carry`);
    if (live) {
      await takeBack(tx, request, live, { role: 'admin', id: admin.id }, input.reason);
      request = { ...request, status: 'paid' };
    }
    const round = (await assignments.findSearch(tx, id))!.round + 1;
    await assignments.saveSearch(tx, id, { step: 0, round, seconds: 0, alert: false });
    await assignTo(
      tx,
      request,
      { riderId: rider.id, distanceMeters: near.get(rider.id) ?? null, score: null },
      { strategy: 'manual', round, earning: await earningOf(tx, id), adminId: admin.id, actor: { role: 'admin', id: admin.id }, reason: input.reason },
    );
    await insertAudit(tx, {
      actorId: admin.id,
      action: 'request.assign_rider',
      entityType: 'request',
      entityId: id,
      ...(live ? { before: { riderId: live.riderPublicId } } : {}),
      after: { riderId: rider.publicId, reason: input.reason },
      ip: client.ip,
    });
  });
  await tellAssigned(dependencies, id);
  return adminAssignmentView((await assignments.findLiveAssignment(db, id))!);
}

/** The administrator's view of the work in hand: who waits for a rider, and who is on the way. */
export async function listForAdmin({ db }: Dependencies) {
  const waiting = await assignments.listWaitingOrders(db, 100);
  const active = await assignments.listAssignments(db, { group: 'active', limit: 100 });
  return { waiting: waiting.map((order) => ({ ...order, paidAt: order.paidAt.toISOString() })), active: active.map(adminAssignmentView) };
}
