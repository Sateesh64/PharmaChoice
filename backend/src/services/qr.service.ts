import QRCode from 'qrcode';
import { riderPolicy } from '../config/riderPolicy.js';
import { findAssignment } from '../repositories/assignment.repository.js';
import { insertAudit } from '../repositories/audit.repository.js';
import * as businesses from '../repositories/business.repository.js';
import type { Business } from '../repositories/business.repository.js';
import * as deliveries from '../repositories/delivery.repository.js';
import { findLivePayment } from '../repositories/payment.repository.js';
import * as codes from '../repositories/qr.repository.js';
import type { QrCode, ScanResult } from '../repositories/qr.repository.js';
import * as requests from '../repositories/request.repository.js';
import { getRiderSettings } from '../repositories/settings.repository.js';
import type { Client, User } from '../types/auth.js';
import type { Dependencies, Queryable } from '../types/dependencies.js';
import { AppError, notFound } from '../utils/errors.js';
import { metersBetween, type Point } from '../utils/geo.js';
import { newQrIdentity, qrTextOf, readQrText } from '../utils/qrToken.js';
import { withTransaction } from '../utils/transaction.js';
import { requireApproved } from './business.service.js';
import { limitUse } from './limit.service.js';
import { requireRider } from './rider.service.js';

// ---------------------------------------------------------------- The code of a pharmacy

/** The pharmacy must be locked. */
export async function issueCode(tx: Queryable, pharmacyId: number, issuedBy: number, reason: string): Promise<void> {
  const { qrValidDays } = await getRiderSettings(tx);
  await codes.replaceCode(tx, { ...newQrIdentity(), pharmacyId, issuedBy, validDays: qrValidDays, reason });
}

const codeView = async (code: QrCode) => ({
  imageUrl: await QRCode.toDataURL(qrTextOf(code), { errorCorrectionLevel: 'M', margin: 4, width: 720 }),
  issuedAt: code.issuedAt.toISOString(),
  expiresAt: code.expiresAt.toISOString(),
  isExpired: code.isExpired,
});

/** Approving a pharmacy makes its code. One that was approved before codes existed gets it when it first looks. */
export async function getOwnCode({ db }: Dependencies, user: User) {
  const business = await requireApproved(db, user);
  const existing = await codes.findActiveCode(db, business.id);
  if (existing) return codeView(existing);
  await withTransaction(db, async (tx) => {
    await businesses.findBusiness(tx, business.publicId, { lock: true });
    if (!(await codes.findActiveCode(tx, business.id))) await issueCode(tx, business.id, user.id, 'First code');
  });
  return codeView((await codes.findActiveCode(db, business.id))!);
}

async function replace({ db }: Dependencies, business: Business, actor: User, reason: string, client: Client) {
  await withTransaction(db, async (tx) => {
    const locked = (await businesses.findBusiness(tx, business.publicId, { lock: true }))!;
    if (locked.verificationStatus !== 'approved') throw new AppError(403, 'NOT_APPROVED', 'Only an approved pharmacy can have a code');
    await issueCode(tx, business.id, actor.id, reason);
    await insertAudit(tx, { actorId: actor.id, action: 'pharmacy_qr.reissue', entityType: 'pharmacy', entityId: business.id, after: { reason }, ip: client.ip });
  });
  return (await codes.findActiveCode(db, business.id))!;
}

export async function reissueOwnCode(dependencies: Dependencies, user: User, reason: string, client: Client) {
  const business = await requireApproved(dependencies.db, user);
  await limitUse(dependencies.redis, { name: 'qr-issue', subject: business.publicId, max: riderPolicy.qrIssuesPerDay, seconds: 86_400 });
  return codeView(await replace(dependencies, business, user, reason, client));
}

async function requirePharmacy(db: Queryable, publicId: string): Promise<Business> {
  const business = await businesses.findBusiness(db, publicId);
  if (!business) throw notFound('This pharmacy was not found');
  return business;
}

/** Administrators manage codes without seeing them. Only the pharmacy can open and print its own. */
export async function listCodesForAdmin({ db }: Dependencies, pharmacyId: string) {
  const business = await requirePharmacy(db, pharmacyId);
  return (await codes.listCodes(db, business.id)).map((code) => ({
    status: code.status === 'revoked' ? 'revoked' : code.isExpired ? 'expired' : 'active',
    issuedAt: code.issuedAt.toISOString(),
    expiresAt: code.expiresAt.toISOString(),
    ...(code.revokedAt ? { revokedAt: code.revokedAt.toISOString(), revokedReason: code.revokedReason } : {}),
  }));
}

export async function reissueByAdmin(dependencies: Dependencies, admin: User, pharmacyId: string, reason: string, client: Client) {
  await replace(dependencies, await requirePharmacy(dependencies.db, pharmacyId), admin, reason, client);
  return listCodesForAdmin(dependencies, pharmacyId);
}

// ---------------------------------------------------------------- The scan

const refusals: Record<Exclude<ScanResult, 'success'>, () => AppError> = {
  invalid: () => new AppError(400, 'QR_INVALID', 'This is not a PharmaChoice pharmacy code'),
  revoked: () => new AppError(400, 'QR_INVALID', 'This code was replaced. Ask the pharmacy for its new one'),
  expired: () => new AppError(410, 'QR_EXPIRED', 'This code has expired. Ask the pharmacy to print a new one'),
  pharmacy_inactive: () => new AppError(400, 'QR_INVALID', 'This pharmacy is not active at the moment. Please contact support'),
  not_assigned: () => new AppError(403, 'NOT_ASSIGNED', 'This delivery is not yours'),
  wrong_pharmacy: () => new AppError(409, 'WRONG_PHARMACY', 'This code belongs to another pharmacy. Check the name on your order'),
  not_paid: () => new AppError(409, 'NOT_PAID', 'This order is not paid, so it cannot be collected'),
  wrong_status: () => new AppError(409, 'WRONG_STATUS', 'Mark that you have reached the pharmacy first'),
  too_far: () => new AppError(422, 'TOO_FAR', 'You are too far from the pharmacy. Go inside, wait for your position and scan again'),
};

/**
 * Decides if this rider may collect this order here. The browser only sends the text of the code and where the phone is.
 * Every check is made on the server, in the order below, and every try is saved, also the refused ones.
 */
export async function scan({ db, redis }: Dependencies, user: User, assignmentId: string, input: Point & { qrToken: string }) {
  const rider = await requireRider(db, user);
  await limitUse(redis, { name: 'qr-scan', subject: user.publicId, max: riderPolicy.scansPerMinute, seconds: 60 });
  const { pharmacyMeters } = await getRiderSettings(db);
  const identity = readQrText(input.qrToken);
  const found = await findAssignment(db, rider.id, assignmentId);

  const outcome = await withTransaction(db, async (tx) => {
    const request = found ? await requests.lockRequest(tx, found.requestId) : undefined;
    const code = identity ? await codes.findCodeByToken(tx, identity) : undefined;
    const assignment = found ? await findAssignment(tx, rider.id, assignmentId) : undefined;
    const pharmacy = assignment ? { latitude: assignment.pharmacyLatitude, longitude: assignment.pharmacyLongitude } : undefined;
    const distanceMeters = pharmacy ? metersBetween(input, pharmacy) : null;

    const judge = async (): Promise<ScanResult> => {
      if (!code) return 'invalid';
      if (code.status === 'revoked') return 'revoked';
      if (code.isExpired) return 'expired';
      if (!code.isPharmacyApproved) return 'pharmacy_inactive';
      if (!request || assignment?.status !== 'accepted') return 'not_assigned';
      if (code.pharmacyId !== assignment.pharmacyId) return 'wrong_pharmacy';
      if ((await findLivePayment(tx, request.id))?.status !== 'captured') return 'not_paid';
      if (request.status !== 'rider_at_pharmacy' && request.status !== 'qr_verified') return 'wrong_status';
      return distanceMeters! <= pharmacyMeters ? 'success' : 'too_far';
    };
    const result = await judge();
    await codes.insertScan(tx, {
      riderId: rider.id,
      requestId: request?.id ?? null,
      qrCodeId: code?.id ?? null,
      result,
      latitude: input.latitude,
      longitude: input.longitude,
      distanceMeters,
    });
    // Scanned twice: the first scan already counts.
    if (result === 'success' && request!.status === 'rider_at_pharmacy') {
      await deliveries.verifyVisit(tx, assignment!.id, { qrCodeId: code!.id, distanceMeters: distanceMeters! });
      await requests.changeStatus(tx, { requestId: request!.id, from: request!.status, to: 'qr_verified', actorRole: 'rider', actorId: user.id });
    }
    return { result, distanceMeters };
  });
  if (outcome.result !== 'success') throw refusals[outcome.result]();
}

export async function listScans(
  { db }: Dependencies,
  { result, pharmacyId, cursor, limit }: { result?: ScanResult | undefined; pharmacyId?: string | undefined; cursor?: number | undefined; limit: number },
) {
  const found = await codes.listScans(db, { result, pharmacyId, before: cursor, limit: limit + 1 });
  const page = found.slice(0, limit);
  return {
    items: page.map(({ id: _id, at, ...entry }) => ({
      ...Object.fromEntries(Object.entries(entry).filter(([, value]) => value !== null)),
      at: at.toISOString(),
    })),
    nextCursor: found.length > limit ? String(page.at(-1)!.id) : null,
  };
}
