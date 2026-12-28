import { ulid } from 'ulid';
import { filePolicy, type AllowedMimeType, type FilePurpose } from '../config/filePolicy.js';
import { insertAudit } from '../repositories/audit.repository.js';
import { findFile, finishFile, insertFile, isBillOfCustomer, isFileForComplainer, isFileOfHeldRequest, type StoredFile } from '../repositories/file.repository.js';
import type { Client, User } from '../types/auth.js';
import type { Dependencies } from '../types/dependencies.js';
import { AppError, notFound } from '../utils/errors.js';
import { detectMimeType } from '../utils/fileType.js';
import { mayOpenPhoto } from './chat.service.js';
import { limitUse } from './limit.service.js';

const noFile = () => notFound('This file was not found');
const fileView = ({ publicId, mimeType, sizeBytes }: StoredFile, status: StoredFile['status']) => ({ id: publicId, mimeType, sizeBytes, status });

/** Step 1 of 3: gives the browser a link that accepts exactly this file. The browser then uploads to storage directly. */
export async function startUpload(
  { db, redis, storage }: Dependencies,
  user: User,
  input: { purpose: FilePurpose; mimeType: AllowedMimeType; sizeBytes: number },
) {
  if (input.purpose === 'pharmacy_document' && !user.roles.includes('pharmacy')) {
    throw new AppError(403, 'WRONG_ROLE', 'Only a pharmacy can upload this kind of file');
  }
  if (input.purpose === 'rider_document' && !user.roles.includes('rider')) throw new AppError(403, 'WRONG_ROLE', 'Only a rider can upload this kind of file');
  if ((input.purpose === 'proof' || input.purpose === 'medicine_image') && !user.roles.includes('admin')) throw new AppError(403, 'WRONG_ROLE', 'Only an administrator can upload this kind of file');
  if (['medicine_image', 'chat'].includes(input.purpose) && input.mimeType === 'application/pdf') throw new AppError(422, 'FILE_REJECTED', 'Use a JPG or PNG picture');
  await limitUse(redis, { name: 'upload', subject: user.publicId, max: filePolicy.uploadsPerHour, seconds: 3600 });
  const publicId = ulid();
  const storageKey = `uploads/${publicId}`; // says nothing about the person or the content
  const uploadUrl = await storage.createUploadUrl({ key: storageKey, mimeType: input.mimeType, sizeBytes: input.sizeBytes });
  await insertFile(db, { publicId, uploadedBy: user.id, storageKey, ...input });
  return { fileId: publicId, uploadUrl, expiresInSeconds: filePolicy.uploadLinkSeconds };
}

/** Step 3 of 3: moves the file out of reach of the upload link, then checks its real type and size. */
export async function finishUpload({ db, storage }: Dependencies, user: User, publicId: string) {
  const file = await findFile(db, publicId);
  if (file?.uploadedBy !== user.id) throw noFile();
  if (file.status === 'ready') return fileView(file, 'ready');
  const rejected = () => new AppError(422, 'FILE_REJECTED', 'This file could not be read. Use a JPG, PNG or PDF of up to 10 MB');
  if (file.status === 'rejected') throw rejected();

  const finalKey = `files/${publicId}`;
  if (!(await storage.move(file.storageKey, finalKey))) {
    throw new AppError(409, 'NOT_UPLOADED', 'The file has not arrived yet. Please upload it again');
  }
  const { sizeBytes, firstBytes } = await storage.inspect(finalKey);
  const isGood = sizeBytes === file.sizeBytes && detectMimeType(firstBytes) === file.mimeType;
  if (!isGood) await storage.remove(finalKey);
  await finishFile(db, file.id, isGood ? 'ready' : 'rejected', finalKey);
  if (!isGood) throw rejected();
  return fileView(file, 'ready');
}

/** The uploader, the person a chat photo was sent to, the pharmacy that holds the order now, and an administrator, except for prescriptions and photos of an order. */
async function mayOpen({ db }: Dependencies, user: User, file: StoredFile): Promise<boolean> {
  if (file.uploadedBy === user.id) return true;
  if (['pharmacy_document', 'rider_document', 'proof', 'medicine_image'].includes(file.purpose)) return user.roles.includes('admin');
  if (file.purpose === 'complaint') return user.roles.includes('admin') || isFileForComplainer(db, file.id, user.id);
  if (file.purpose === 'chat') return mayOpenPhoto(db, user, file.id);
  if (file.purpose === 'bill') return user.roles.includes('admin') || isBillOfCustomer(db, file.id, user.id);
  return user.roles.includes('pharmacy') && isFileOfHeldRequest(db, file.id, user.id);
}

/** A viewing link that works for two minutes. Every opening of a prescription or a business document is recorded. */
export async function createLink(dependencies: Dependencies, user: User, publicId: string, client: Client) {
  const file = await findFile(dependencies.db, publicId);
  if (!file || file.status !== 'ready' || !(await mayOpen(dependencies, user, file))) throw noFile();
  const { db, storage } = dependencies;
  if (file.purpose !== 'reference' && file.purpose !== 'chat') {
    await insertAudit(db, { actorId: user.id, action: `${file.purpose}.view`, entityType: 'file', entityId: file.id, ip: client.ip });
  }
  return { url: await storage.createViewUrl(file.storageKey, file.mimeType), expiresInSeconds: filePolicy.viewLinkSeconds };
}
