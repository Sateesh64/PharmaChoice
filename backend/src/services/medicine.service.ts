import { env } from '../config/env.js';
import { findFile } from '../repositories/file.repository.js';
import * as medicines from '../repositories/medicine.repository.js';
import type { Medicine, MedicineSearch } from '../repositories/medicine.repository.js';
import type { Dependencies } from '../types/dependencies.js';
import { notFound } from '../utils/errors.js';

export const medicineView = ({ id: _id, publicId, isListed, description, status: _status, imageFileId, ...rest }: Medicine) => ({
  id: publicId,
  ...rest,
  ...(description ? { description } : {}),
  // The end of the address changes with the picture, so a browser never shows an old one.
  ...(imageFileId ? { imageUrl: `${env.PUBLIC_API_ORIGIN}/api/v1/medicines/${publicId}/image?v=${imageFileId}` } : {}),
  /** A pharmacy lists it. Stock is confirmed only by a pharmacist, in the quotation. */
  listedNearby: isListed,
});

export async function search({ db }: Dependencies, filter: MedicineSearch, offset: number, limit: number) {
  const found = await medicines.searchMedicines(db, filter, offset, limit);
  return { items: found.slice(0, limit).map(medicineView), nextCursor: found.length > limit ? String(offset + limit) : null };
}

export async function suggest({ db }: Dependencies, q: string) {
  const found = await medicines.searchMedicines(db, { q }, 0, 8);
  return found.slice(0, 8).map(({ publicId, brandName, strength, dosageForm, genericName }) => ({
    id: publicId,
    brandName,
    label: `${brandName} ${strength} ${dosageForm}`,
    genericName,
  }));
}

async function find({ db }: Dependencies, publicId: string): Promise<Medicine> {
  const [medicine] = await medicines.findMedicines(db, [publicId]);
  if (!medicine) throw notFound('This medicine was not found');
  return medicine;
}

export const get = async (dependencies: Dependencies, publicId: string) => medicineView(await find(dependencies, publicId));

/** The picture of a medicine is public, but the storage is not, so each view gets a short-lived link. */
export async function getImageLink(dependencies: Dependencies, publicId: string): Promise<string> {
  const [medicine] = await medicines.findMedicines(dependencies.db, [publicId], { anyStatus: true });
  const file = medicine?.imageFileId ? await findFile(dependencies.db, medicine.imageFileId) : undefined;
  if (!file) throw notFound('This medicine has no picture');
  return dependencies.storage.createViewUrl(file.storageKey, file.mimeType);
}

export async function getAlternatives(dependencies: Dependencies, publicId: string) {
  const found = await medicines.findAlternatives(dependencies.db, await find(dependencies, publicId));
  return found.map(medicineView);
}

export const getCategories = async ({ db }: Dependencies) =>
  (await medicines.listCategories(db)).map(({ parentId, ...rest }) => ({ ...rest, ...(parentId ? { parentId } : {}) }));
