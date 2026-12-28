import { findAddress } from '../repositories/address.repository.js';
import { findEligiblePharmacies, type Pharmacy } from '../repositories/pharmacy.repository.js';
import { getPharmacySearchSettings } from '../repositories/settings.repository.js';
import type { User } from '../types/auth.js';
import type { Dependencies } from '../types/dependencies.js';
import { notFound } from '../utils/errors.js';
import { isOpenAt } from '../utils/openingHours.js';
import { requireArea } from './address.service.js';

const PAGE = 20;

const pharmacyView = (pharmacy: Pharmacy, countItems: boolean) => ({
  id: pharmacy.publicId,
  name: pharmacy.name,
  area: pharmacy.area,
  distanceMeters: pharmacy.distanceMeters,
  isOpen: isOpenAt(pharmacy.openingHours),
  ratingAverage: pharmacy.ratingAverage,
  ratingCount: pharmacy.ratingCount,
  ...(countItems ? { listedItems: pharmacy.listedItems } : {}),
});

/** Pharmacies that may serve this address, nearest first. */
export async function listForAddress(
  { db }: Dependencies,
  user: User,
  input: { addressId: string; q?: string | undefined; medicineIds: string[]; offset: number },
) {
  const address = await findAddress(db, user.id, input.addressId);
  if (!address) throw notFound('This address was not found');
  await requireArea(db, address);
  const found = await findEligiblePharmacies(db, address, {
    settings: await getPharmacySearchSettings(db),
    q: input.q,
    medicineIds: input.medicineIds,
    offset: input.offset,
    limit: PAGE + 1,
  });
  return {
    items: found.slice(0, PAGE).map((pharmacy) => pharmacyView(pharmacy, input.medicineIds.length > 0)),
    nextCursor: found.length > PAGE ? String(input.offset + PAGE) : null,
  };
}
