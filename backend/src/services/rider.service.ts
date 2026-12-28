import { ulid } from 'ulid';
import type { RiderDocumentType } from '../config/riderPolicy.js';
import { listServiceAreas } from '../repositories/area.repository.js';
import { countActive, expireOffersOf, listAssignments, sumWork } from '../repositories/assignment.repository.js';
import { insertAudit } from '../repositories/audit.repository.js';
import { lockUnusedFiles } from '../repositories/file.repository.js';
import * as riders from '../repositories/rider.repository.js';
import type { Rider, RiderDetails, RiderDocument } from '../repositories/rider.repository.js';
import { sumSettlements } from '../repositories/settlement.repository.js';
import { lockUser } from '../repositories/user.repository.js';
import type { Client, User } from '../types/auth.js';
import type { Dependencies, Queryable } from '../types/dependencies.js';
import { AppError, type FieldProblem } from '../utils/errors.js';
import type { Point } from '../utils/geo.js';
import { withTransaction } from '../utils/transaction.js';
import { protectDemoAccount } from './showcase.service.js';
import { assignmentView } from './assignment.view.js';
import { forgetPosition, savePosition } from './position.service.js';

/** An administrator checked these, so changing one needs a new check. The address and the area do not. */
const checkedFields = ['vehicleType', 'vehicleNumber', 'licenceLast4', 'licenceExpiresOn'] as const satisfies (keyof RiderDetails)[];

/** A vehicle with a number plate needs a licence, a registration and insurance. A bicycle needs none of them. */
export function requiredDocuments(rider: Pick<Rider, 'vehicleNumber'>): RiderDocumentType[] {
  return ['identity_proof', 'photo', ...(rider.vehicleNumber ? (['driving_licence', 'vehicle_registration', 'vehicle_insurance'] as const) : [])];
}

export const documentView = ({ fileId, documentType, numberLast4, expiresOn, status, rejectionReason, isExpired }: RiderDocument) => ({
  id: fileId,
  documentType,
  status,
  isExpired,
  ...(numberLast4 ? { numberLast4 } : {}),
  ...(expiresOn ? { expiresOn } : {}),
  ...(rejectionReason ? { rejectionReason } : {}),
});

/** For the rider and administrators only. Customers and pharmacies see much less. */
export function riderView(rider: Rider) {
  const { id: _id, userId: _user, serviceAreaId: _area, publicId, ...rest } = rider;
  const filled = Object.entries(rest).filter(([, value]) => value !== null);
  return { id: publicId, ...Object.fromEntries(filled), requiredDocuments: requiredDocuments(rider) };
}

export async function requireRider(db: Queryable, user: User, options = { lock: false }): Promise<Rider> {
  const rider = await riders.findRiderOf(db, user.id, options);
  if (!rider) throw new AppError(404, 'NO_PROFILE', 'Fill in your details first');
  return rider;
}

/** For taking new deliveries. The database is read each time, so a suspension works at once. */
export async function requireApprovedRider(db: Queryable, user: User): Promise<Rider> {
  const rider = await requireRider(db, user);
  if (rider.verificationStatus !== 'approved') throw new AppError(403, 'NOT_APPROVED', 'An administrator must approve you first');
  if (!rider.isLicenceCurrent) throw new AppError(403, 'NOT_APPROVED', 'Your driving licence has expired. Add the renewed licence to continue');
  return rider;
}

const activeDelivery = (message: string) => new AppError(409, 'ACTIVE_DELIVERY', message);
const notWhileSuspended = (rider: Rider) => {
  if (rider.verificationStatus === 'suspended') throw new AppError(403, 'RIDER_SUSPENDED', 'You are suspended. Please contact support');
};

export const getProfile = async ({ db }: Dependencies, user: User) => riderView(await requireRider(db, user));

export async function saveProfile({ db, redis }: Dependencies, user: User, { areaName, ...details }: RiderDetails & { areaName: string }, client: Client) {
  protectDemoAccount(user.email); // it would need a new approval, and nobody could try the role meanwhile
  const area = (await listServiceAreas(db)).find(({ name }) => name === areaName);
  if (!area) throw new AppError(422, 'OUTSIDE_SERVICE_AREA', 'Choose an area from the list', [{ field: 'areaName', message: 'Choose an area from the list' }]);
  await withTransaction(db, async (tx) => {
    await lockUser(tx, user.id); // so a double press cannot make two profiles
    const current = await riders.findRiderOf(tx, user.id, { lock: true });
    if (!current) {
      await riders.insertRider(tx, { publicId: ulid(), userId: user.id, serviceAreaId: area.id }, details);
      return;
    }
    notWhileSuspended(current);
    const changed = checkedFields.filter((field) => current[field] !== details[field]);
    if (changed.length && (await countActive(tx, current.id))) throw activeDelivery('Finish your delivery before you change your vehicle or licence');
    await riders.updateRider(tx, current.id, area.id, details);
    if (!changed.length) return;
    await insertAudit(tx, { actorId: user.id, action: 'rider.edit', entityType: 'rider', entityId: current.id, after: { changed }, ip: client.ip });
    await needNewCheck(tx, current);
  }).catch((error: { code?: string }) => {
    if (error.code !== 'ER_DUP_ENTRY') throw error;
    throw new AppError(409, 'VEHICLE_IN_USE', 'This vehicle number is already registered. Check it, or contact support');
  });
  return afterChange({ db, redis }, user);
}

/** What was sent or approved is no longer what is on file. The rider sends it again when everything is ready. */
async function needNewCheck(tx: Queryable, rider: Rider): Promise<void> {
  if (rider.verificationStatus !== 'submitted' && rider.verificationStatus !== 'approved') return;
  await expireOffersOf(tx, rider.id);
  await riders.setVerification(tx, rider.id, { status: 'draft', reason: 'You changed details that need a new check' });
}

/** A new check also means offline, and then nobody may see the rider's position. */
async function afterChange({ db, redis }: Pick<Dependencies, 'db' | 'redis'>, user: User) {
  const rider = await requireRider(db, user);
  if (!rider.isOnline) await forgetPosition(redis, rider.id);
  return riderView(rider);
}

export const listDocuments = async ({ db }: Dependencies, user: User) => (await riders.listDocuments(db, (await requireRider(db, user)).id)).map(documentView);

/** A new document of the same type replaces the old one, which is kept as history. */
export async function addDocument(
  { db, redis }: Dependencies,
  user: User,
  input: { documentType: RiderDocumentType; fileId: string; numberLast4: string | null; expiresOn: string | null },
) {
  protectDemoAccount(user.email); // it would need a new approval, and nobody could try the role meanwhile
  const view = await withTransaction(db, async (tx) => {
    const rider = await requireRider(tx, user, { lock: true });
    notWhileSuspended(rider);
    if (rider.verificationStatus === 'approved' && (await countActive(tx, rider.id))) throw activeDelivery('Finish your delivery before you replace a document');
    const file = (await lockUnusedFiles(tx, user.id, 'rider_document', [input.fileId])).get(input.fileId);
    if (!file) throw new AppError(422, 'FILE_NOT_USABLE', 'This file is missing or was already used. Please upload it again');
    await riders.insertDocument(tx, { ...input, riderId: rider.id, fileId: file });
    await needNewCheck(tx, rider);
    const document = (await riders.findDocument(tx, input.fileId))!;
    if (document.documentType === 'photo' && !document.mimeType.startsWith('image/')) {
      throw new AppError(422, 'FILE_NOT_USABLE', 'Your own photo must be a JPG or PNG picture');
    }
    return documentView(document);
  });
  await afterChange({ db, redis }, user);
  return view;
}

export async function submitForApproval({ db }: Dependencies, user: User) {
  await withTransaction(db, async (tx) => {
    const rider = await requireRider(tx, user, { lock: true });
    if (rider.verificationStatus === 'submitted') return; // pressed twice
    if (!['draft', 'rejected'].includes(rider.verificationStatus)) {
      throw new AppError(409, 'WRONG_STATUS', 'Your registration is not waiting to be sent for approval');
    }
    if (!rider.isLicenceCurrent) throw new AppError(409, 'LICENCE_EXPIRED', 'Your driving licence has expired. Enter the renewed licence');
    const documents = await riders.listDocuments(tx, rider.id);
    const usable = new Set(documents.filter(({ status, isExpired }) => status !== 'rejected' && !isExpired).map(({ documentType }) => documentType));
    const missing: FieldProblem[] = requiredDocuments(rider)
      .filter((type) => !usable.has(type))
      .map((field) => ({ field, message: 'Add this document' }));
    if (missing.length) throw new AppError(409, 'DOCUMENTS_MISSING', 'Add every required document. Replace any that was rejected or has expired', missing);
    await riders.setVerification(tx, rider.id, { status: 'submitted' });
  });
  return riderView(await requireRider(db, user));
}

/** Going online needs a position. Going offline deletes it, and is not possible with an order in hand. */
export async function setAvailability({ db, redis }: Dependencies, user: User, input: { online: false } | ({ online: true } & Point)) {
  if (input.online) {
    const rider = await requireApprovedRider(db, user);
    await savePosition(redis, rider.id, { latitude: input.latitude, longitude: input.longitude, accuracyMeters: null, at: Date.now() });
    await riders.setOnline(db, rider.id, true);
    return riderView(await requireRider(db, user));
  }
  const rider = await requireRider(db, user);
  await goOffline({ db, redis }, rider.id, { refuseIfActive: true });
  return riderView(await requireRider(db, user));
}

export async function goOffline({ db, redis }: Pick<Dependencies, 'db' | 'redis'>, riderId: number, options: { refuseIfActive: boolean }): Promise<boolean> {
  const isOffline = await withTransaction(db, async (tx) => {
    await riders.findRiderById(tx, riderId, { lock: true });
    if (await countActive(tx, riderId)) {
      if (options.refuseIfActive) throw activeDelivery('Finish your delivery first, or give it up');
      return false;
    }
    await riders.setOnline(tx, riderId, false);
    await expireOffersOf(tx, riderId);
    return true;
  });
  if (isOffline) await forgetPosition(redis, riderId);
  return isOffline;
}

export async function getDashboard({ db }: Dependencies, user: User) {
  const rider = await requireRider(db, user);
  const offers = await listAssignments(db, { group: 'offers', riderId: rider.id, limit: 20 });
  const active = await listAssignments(db, { group: 'active', riderId: rider.id, limit: 5 });
  const { onHold, eligible } = await sumSettlements(db, { kind: 'rider', id: rider.id });
  return {
    isOnline: rider.isOnline,
    verificationStatus: rider.verificationStatus,
    offers: offers.map(assignmentView),
    active: active.map(assignmentView),
    ...(await sumWork(db, rider.id)),
    pendingSettlement: { onHold, eligible },
  };
}
