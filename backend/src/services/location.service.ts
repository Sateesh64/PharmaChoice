import { riderPolicy } from '../config/riderPolicy.js';
import { findLiveAssignment, listAssignments, type Assignment } from '../repositories/assignment.repository.js';
import * as deliveries from '../repositories/delivery.repository.js';
import { findOrderPeople } from '../repositories/event.repository.js';
import * as requests from '../repositories/request.repository.js';
import { findIdleRiders } from '../repositories/rider.repository.js';
import { getRiderSettings } from '../repositories/settings.repository.js';
import type { User } from '../types/auth.js';
import type { Dependencies } from '../types/dependencies.js';
import { carryingStatuses, trackableStatuses } from '../types/request.js';
import { AppError, notFound } from '../utils/errors.js';
import { isPossibleMove, metersBetween, minutesFor, type Point } from '../utils/geo.js';
import { withTransaction } from '../utils/transaction.js';
import { getPositions, savePosition, type Position } from './position.service.js';
import { goOffline, requireRider } from './rider.service.js';

export interface SentPoint extends Point {
  accuracyMeters: number | null;
  recordedAt: Date;
}

/**
 * Takes positions from the rider's page. The newest one counts as "now", because the clock of a phone can be wrong.
 * Impossible jumps are left out. Without a delivery only the live position is kept, and an offline rider is refused.
 */
export async function savePoints({ db, redis, live }: Dependencies, user: User, sent: SentPoint[]): Promise<{ accepted: number }> {
  const rider = await requireRider(db, user);
  if (!rider.isOnline) throw new AppError(409, 'RIDER_OFFLINE', 'You are offline, so your position is not used');
  const points = sent.toSorted((a, b) => a.recordedAt.getTime() - b.recordedAt.getTime());
  const now = Date.now();
  const shift = now - points.at(-1)!.recordedAt.getTime();
  let last = (await getPositions(redis, [rider.id])).get(rider.id);
  const good: Position[] = [];
  for (const { recordedAt, latitude, longitude, accuracyMeters } of points) {
    const position = { latitude, longitude, accuracyMeters, at: recordedAt.getTime() + shift };
    if (position.at < now - riderPolicy.oldestPointSeconds * 1000 || (last && (position.at < last.at || !isPossibleMove(last, position)))) continue;
    good.push(position);
    last = position;
  }
  const newest = good.at(-1);
  if (!newest) return { accepted: 0 };
  await savePosition(redis, rider.id, newest);
  for (const assignment of await listAssignments(db, { group: 'active', riderId: rider.id, limit: 5 })) {
    for (const { at, ...point } of good) {
      await deliveries.insertTrailPoint(db, rider.id, assignment.id, { ...point, at: new Date(at) }, riderPolicy.historyEverySeconds);
    }
    await markNear({ db }, user, assignment, newest);
    await showPosition({ db, live }, user, assignment, newest);
  }
  return { accepted: good.length };
}

/** The pharmacy sees the rider only until the package is collected. Other people never do, except administrators. */
async function showPosition({ db, live }: Pick<Dependencies, 'db' | 'live'>, user: User, assignment: Assignment, { latitude, longitude, at }: Position): Promise<void> {
  const { orderStatus, requestId, requestPublicId } = assignment;
  if (!trackableStatuses.includes(orderStatus)) return;
  const isCarrying = carryingStatuses.includes(orderStatus);
  const target = isCarrying
    ? { latitude: assignment.dropLatitude, longitude: assignment.dropLongitude }
    : { latitude: assignment.pharmacyLatitude, longitude: assignment.pharmacyLongitude };
  const message = {
    requestId: requestPublicId,
    latitude,
    longitude,
    recordedAt: new Date(at).toISOString(),
    etaMinutes: minutesFor(metersBetween({ latitude, longitude }, target)),
  };
  // Asked each time, so somebody who lost the order gets nothing more.
  const people = await findOrderPeople(db, requestId);
  if (people.riderUserId !== user.id) return;
  const users = [people.customerId, ...(isCarrying || people.pharmacyUserId === null ? [] : [people.pharmacyUserId])];
  await live.send({ users, role: 'admin' }, 'position', message);
}

/** The customer sees "out for delivery" once the rider is close. */
async function markNear({ db }: Pick<Dependencies, 'db'>, user: User, assignment: Assignment, position: Point): Promise<void> {
  if (assignment.orderStatus !== 'rider_to_customer') return;
  const customer = { latitude: assignment.dropLatitude, longitude: assignment.dropLongitude };
  if (metersBetween(position, customer) > (await getRiderSettings(db)).nearCustomerMeters) return;
  await withTransaction(db, async (tx) => {
    const request = await requests.lockRequest(tx, assignment.requestId);
    if (request.status !== 'rider_to_customer') return;
    await requests.changeStatus(tx, { requestId: request.id, from: request.status, to: 'out_for_delivery', actorRole: 'rider', actorId: user.id });
  });
}

/** Closing the page does not tell the server. A rider without a delivery who sends nothing for a while goes offline. */
export async function switchOffIdle({ db, redis }: Pick<Dependencies, 'db' | 'redis'>): Promise<{ switchedOff: number }> {
  const idle = await findIdleRiders(db, riderPolicy.offlineAfterSeconds);
  const positions = await getPositions(redis, idle);
  const oldest = Date.now() - riderPolicy.offlineAfterSeconds * 1000;
  let switchedOff = 0;
  for (const riderId of idle) {
    if ((positions.get(riderId)?.at ?? 0) < oldest && (await goOffline({ db, redis }, riderId, { refuseIfActive: false }))) switchedOff += 1;
  }
  return { switchedOff };
}

// ---------------------------------------------------------------- Showing where a rider is

/** The live position, or the last one in the history if Redis lost it. "Stale" means: show the time, not a live marker. */
async function whereIs({ db, redis }: Pick<Dependencies, 'db' | 'redis'>, assignment: Assignment, maxAgeSeconds: number) {
  const live = (await getPositions(redis, [assignment.riderId])).get(assignment.riderId);
  const last = live ? { ...live, at: new Date(live.at) } : await deliveries.findLastTrailPoint(db, assignment.id);
  if (!last) return undefined;
  return {
    latitude: last.latitude,
    longitude: last.longitude,
    recordedAt: last.at.toISOString(),
    isStale: Date.now() - last.at.getTime() > maxAgeSeconds * 1000,
  };
}

/** For the customer of the order, from the moment a rider has it until the delivery. */
export async function trackForCustomer(dependencies: Dependencies, user: User, requestPublicId: string) {
  const { db } = dependencies;
  const request = await requests.findCustomerRequest(db, user.id, requestPublicId);
  if (!request) throw notFound('This request was not found');
  const live = trackableStatuses.includes(request.status) ? await findLiveAssignment(db, request.id) : undefined;
  if (!live) throw new AppError(409, 'NOT_TRACKABLE', 'There is no rider to follow at the moment');
  const settings = await getRiderSettings(db);
  const position = await whereIs(dependencies, live, settings.locationMaxAgeSeconds);
  const isCarrying = carryingStatuses.includes(request.status);
  const pharmacy = { latitude: live.pharmacyLatitude, longitude: live.pharmacyLongitude };
  const home = { latitude: live.dropLatitude, longitude: live.dropLongitude };
  const target = isCarrying ? home : pharmacy;
  return {
    requestId: request.publicId,
    status: request.status,
    // The first name is enough to recognise someone at the door. The number helps while the package is on its way.
    rider: {
      name: live.riderName.split(' ')[0],
      vehicleType: live.vehicleType,
      ...(live.vehicleNumber ? { vehicleNumber: live.vehicleNumber } : {}),
      ...(isCarrying && live.riderPhone ? { phone: live.riderPhone } : {}),
    },
    pharmacy: { name: live.pharmacyName, ...pharmacy },
    destination: home,
    headingTo: isCarrying ? 'customer' : 'pharmacy',
    ...(position ? { position } : {}),
    ...(position && !position.isStale ? { etaMinutes: minutesFor(metersBetween(position, target)) } : {}),
  };
}

/** Only riders with a delivery. An administrator has no reason to watch the others. */
export async function trackForAdmin(dependencies: Dependencies) {
  const active = await listAssignments(dependencies.db, { group: 'active', limit: 200 });
  const { locationMaxAgeSeconds } = await getRiderSettings(dependencies.db);
  const found = await Promise.all(
    active.map(async (assignment) => ({
      requestId: assignment.requestPublicId,
      requestNumber: assignment.requestNumber,
      status: assignment.orderStatus,
      riderName: assignment.riderName,
      position: await whereIs(dependencies, assignment, locationMaxAgeSeconds),
    })),
  );
  return found.map(({ position, ...rest }) => ({ ...rest, ...(position ? { position } : {}) }));
}
