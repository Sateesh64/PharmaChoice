import { ulid } from 'ulid';
import type { DocumentType } from '../config/pharmacyPolicy.js';
import { insertAudit } from '../repositories/audit.repository.js';
import * as businesses from '../repositories/business.repository.js';
import type { Business, BusinessDetails, BusinessDocument } from '../repositories/business.repository.js';
import { lockUnusedFiles } from '../repositories/file.repository.js';
import { lockUser } from '../repositories/user.repository.js';
import type { Client, User } from '../types/auth.js';
import type { Dependencies, Queryable } from '../types/dependencies.js';
import { AppError, type FieldProblem } from '../utils/errors.js';
import { withTransaction } from '../utils/transaction.js';
import { protectDemoAccount } from './showcase.service.js';
import { requireArea } from './address.service.js';

/** An administrator checked these, so changing one needs a new check. */
const checkedFields = [
  'name', 'ownerName', 'gstin', 'licenceNumber20', 'licenceNumber21', 'licenceExpiresOn', 'pharmacistName', 'pharmacistRegistration',
  'line1', 'line2', 'city', 'district', 'state', 'pincode', 'latitude', 'longitude',
] as const satisfies (keyof BusinessDetails)[];

/** The proof each business must show, which depends on the licences it holds. */
export function requiredDocuments(business: Pick<Business, 'licenceNumber20' | 'licenceNumber21' | 'gstin'>): DocumentType[] {
  return [
    ...(business.licenceNumber20 ? (['drug_licence_20'] as const) : []),
    ...(business.licenceNumber21 ? (['drug_licence_21'] as const) : []),
    'pharmacist_registration',
    ...(business.gstin ? (['gst_certificate'] as const) : []),
  ];
}

export const documentView = ({ fileId, pharmacyId: _pharmacy, id: _id, documentNumber, expiresOn, rejectionReason, ...rest }: BusinessDocument) => ({
  id: fileId,
  ...rest,
  ...(documentNumber ? { documentNumber } : {}),
  ...(expiresOn ? { expiresOn } : {}),
  ...(rejectionReason ? { rejectionReason } : {}),
});

/** For the owner and administrators only. Customers see the short version in pharmacy.service. */
export function businessView(business: Business) {
  const { id: _id, ownerUserId: _owner, serviceAreaId: _area, publicId, ...rest } = business;
  const filled = Object.entries(rest).filter(([, value]) => value !== null);
  return { id: publicId, ...Object.fromEntries(filled), requiredDocuments: requiredDocuments(business) };
}

export async function requireBusiness(db: Queryable, user: User, options = { lock: false }): Promise<Business> {
  const business = await businesses.findBusinessOf(db, user.id, options);
  if (!business) throw new AppError(404, 'NO_PROFILE', 'Fill in your business details first');
  return business;
}

/** For everything that deals with customers. The database is read each time, so a suspension works at once. */
export async function requireApproved(db: Queryable, user: User): Promise<Business> {
  const business = await requireBusiness(db, user);
  if (business.verificationStatus !== 'approved') throw new AppError(403, 'NOT_APPROVED', 'An administrator must approve your pharmacy first');
  if (!business.isLicenceCurrent) throw new AppError(403, 'NOT_APPROVED', 'Your drug licence has expired. Add the renewed licence to continue');
  return business;
}

const notWhileSuspended = (business: Business) => {
  if (business.verificationStatus === 'suspended') throw new AppError(403, 'PHARMACY_SUSPENDED', 'Your pharmacy is suspended. Please contact support');
};

export const getProfile = async ({ db }: Dependencies, user: User) => businessView(await requireBusiness(db, user));

export async function saveProfile({ db }: Dependencies, user: User, details: BusinessDetails, client: Client) {
  protectDemoAccount(user.email); // it would need a new approval, and nobody could try the role meanwhile
  await withTransaction(db, async (tx) => {
    await lockUser(tx, user.id); // so a double press cannot make two businesses
    const area = await requireArea(tx, details);
    const current = await businesses.findBusinessOf(tx, user.id, { lock: true });
    if (!current) {
      await businesses.insertBusiness(tx, { publicId: ulid(), ownerUserId: user.id, serviceAreaId: area.id }, details);
      return;
    }
    notWhileSuspended(current);
    const changed = checkedFields.filter((field) => current[field] !== details[field]);
    await businesses.updateBusiness(tx, current.id, area.id, details);
    if (!changed.length) return;
    await insertAudit(tx, { actorId: user.id, action: 'pharmacy.edit', entityType: 'pharmacy', entityId: current.id, after: { changed }, ip: client.ip });
    await needNewCheck(tx, current);
  }).catch((error: { code?: string }) => {
    if (error.code !== 'ER_DUP_ENTRY') throw error;
    throw new AppError(409, 'LICENCE_IN_USE', 'This licence number is already registered. Check it, or contact support');
  });
  return businessView(await requireBusiness(db, user));
}

/** What was sent or approved is no longer what is on file. The owner sends it again when everything is ready. */
async function needNewCheck(tx: Queryable, business: Business): Promise<void> {
  if (business.verificationStatus !== 'submitted' && business.verificationStatus !== 'approved') return;
  await businesses.setVerification(tx, business.id, { status: 'draft', reason: 'You changed details that need a new check' });
}

export const listDocuments = async ({ db }: Dependencies, user: User) =>
  (await businesses.listDocuments(db, (await requireBusiness(db, user)).id)).map(documentView);

/** A new document of the same type replaces the old one, which is kept as history. */
export async function addDocument(
  { db }: Dependencies,
  user: User,
  input: { documentType: DocumentType; fileId: string; documentNumber: string | null; expiresOn: string | null },
) {
  protectDemoAccount(user.email); // it would need a new approval, and nobody could try the role meanwhile
  return withTransaction(db, async (tx) => {
    const business = await requireBusiness(tx, user, { lock: true });
    notWhileSuspended(business);
    const file = (await lockUnusedFiles(tx, user.id, 'pharmacy_document', [input.fileId])).get(input.fileId);
    if (!file) throw new AppError(422, 'FILE_NOT_USABLE', 'This file is missing or was already used. Please upload it again');
    await businesses.insertDocument(tx, { ...input, pharmacyId: business.id, fileId: file });
    await needNewCheck(tx, business);
    return documentView((await businesses.findDocument(tx, input.fileId))!);
  });
}

export async function submitForApproval({ db }: Dependencies, user: User) {
  await withTransaction(db, async (tx) => {
    const business = await requireBusiness(tx, user, { lock: true });
    if (business.verificationStatus === 'submitted') return; // pressed twice
    if (!['draft', 'rejected'].includes(business.verificationStatus)) {
      throw new AppError(409, 'WRONG_STATUS', 'Your pharmacy is not waiting to be sent for approval');
    }
    if (!business.isLicenceCurrent) throw new AppError(409, 'LICENCE_EXPIRED', 'Your drug licence has expired. Enter the renewed licence');
    const documents = await businesses.listDocuments(tx, business.id);
    const usable = new Set(documents.filter(({ status, isExpired }) => status !== 'rejected' && !isExpired).map(({ documentType }) => documentType));
    const missing: FieldProblem[] = requiredDocuments(business)
      .filter((type) => !usable.has(type))
      .map((field) => ({ field, message: 'Add this document' }));
    if (missing.length) throw new AppError(409, 'DOCUMENTS_MISSING', 'Add every required document. Replace any that was rejected or has expired', missing);
    await businesses.setVerification(tx, business.id, { status: 'submitted' });
  });
  return businessView(await requireBusiness(db, user));
}

export async function setAccepting({ db }: Dependencies, user: User, accepting: boolean) {
  const business = accepting ? await requireApproved(db, user) : await requireBusiness(db, user);
  await businesses.setAccepting(db, business.id, accepting);
  return businessView(await requireBusiness(db, user));
}

