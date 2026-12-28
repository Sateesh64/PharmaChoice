import { constants } from 'node:fs';
import { copyFile, mkdir, open, rm, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express, { Router } from 'express';
import { env } from '../../../config/env.js';
import { filePolicy } from '../../../config/filePolicy.js';
import { AppError, notFound } from '../../../utils/errors.js';
import { readFileToken, signFileToken } from '../../../utils/tokens.js';
import type { StorageProvider } from './interface.js';

const backendFolder = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../..');
const root = path.join(backendFolder, env.NODE_ENV === 'test' ? 'storage-test' : 'storage');
const placeOf = (key: string) => path.join(root, ...key.split('/'));
const urlOf = (token: string) => `${env.PUBLIC_API_ORIGIN}/dev-storage/${token}`;
const isMissing = (error: unknown) => (error as { code?: string }).code === 'ENOENT';

/** SIMULATED S3. Files stay in backend/storage, and links go to this API. */
export const localFiles: StorageProvider = {
  isTest: true,
  createUploadUrl: async (upload) => urlOf(signFileToken({ action: 'upload', ...upload }, filePolicy.uploadLinkSeconds)),
  async move(from, to) {
    try {
      await mkdir(path.dirname(placeOf(to)), { recursive: true });
      await copyFile(placeOf(from), placeOf(to));
      await rm(placeOf(from), { force: true });
      return true;
    } catch (error) {
      if (isMissing(error)) return false;
      throw error;
    }
  },
  async inspect(key) {
    const file = await open(placeOf(key), constants.O_RDONLY);
    try {
      const { buffer, bytesRead } = await file.read(Buffer.alloc(16), 0, 16, 0);
      return { sizeBytes: (await file.stat()).size, firstBytes: buffer.subarray(0, bytesRead) };
    } finally {
      await file.close();
    }
  },
  async save(key, bytes) {
    await mkdir(path.dirname(placeOf(key)), { recursive: true });
    await writeFile(placeOf(key), bytes, { mode: 0o600 });
  },
  createViewUrl: async (key, mimeType) => urlOf(signFileToken({ action: 'view', key, mimeType, sizeBytes: 0 }, filePolicy.viewLinkSeconds)),
  remove: (key) => rm(placeOf(key), { force: true }),
};

/** Plays the part of S3 for the links above. It is mounted only while local storage is in use. */
export function localFileRoutes(): Router {
  const router = Router();
  const refused = () => new AppError(403, 'LINK_EXPIRED', 'This link has expired. Please try again');

  router.put('/:token', express.raw({ type: () => true, limit: filePolicy.maxBytes }), async (req, res) => {
    const link = readFileToken(req.params.token ?? '');
    if (link?.action !== 'upload') throw refused();
    const body: unknown = req.body;
    if (!Buffer.isBuffer(body) || body.length !== link.sizeBytes || req.get('content-type') !== link.mimeType) {
      throw new AppError(403, 'UPLOAD_MISMATCH', 'This is not the file the link was made for');
    }
    await mkdir(path.dirname(placeOf(link.key)), { recursive: true });
    await writeFile(placeOf(link.key), body, { mode: 0o600 });
    res.sendStatus(200);
  });

  router.get('/:token', async (req, res) => {
    const link = readFileToken(req.params.token ?? '');
    if (link?.action !== 'view') throw refused();
    const place = placeOf(link.key);
    if (!(await stat(place).catch(() => undefined))) throw notFound();
    // The sandbox stops anything inside an uploaded file from running as part of this website.
    res.set({
      'Content-Type': link.mimeType,
      'Content-Security-Policy': "default-src 'none'; sandbox",
      'Cache-Control': 'private, no-store',
      'Cross-Origin-Resource-Policy': 'cross-origin',
    });
    res.sendFile(place, { dotfiles: 'allow', cacheControl: false });
  });
  return router;
}
