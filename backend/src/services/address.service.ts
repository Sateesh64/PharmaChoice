import { ulid } from 'ulid';
import { requestPolicy } from '../config/requestPolicy.js';
import * as addresses from '../repositories/address.repository.js';
import type { Address, AddressDetails } from '../repositories/address.repository.js';
import { findAreaAt, type ServiceArea } from '../repositories/area.repository.js';
import { lockUser } from '../repositories/user.repository.js';
import type { User } from '../types/auth.js';
import type { Dependencies, Queryable } from '../types/dependencies.js';
import { AppError, notFound } from '../utils/errors.js';
import { withTransaction } from '../utils/transaction.js';

export const addressView = ({ id: _id, publicId, line2, landmark, ...rest }: Address) => ({
  id: publicId,
  ...rest,
  ...(line2 ? { line2 } : {}),
  ...(landmark ? { landmark } : {}),
});

/** The service area for a place, or a clear refusal. */
export async function requireArea(db: Queryable, place: { latitude: number; longitude: number; district: string }): Promise<ServiceArea> {
  const area = await findAreaAt(db, place.latitude, place.longitude);
  if (!area) throw new AppError(422, 'OUTSIDE_SERVICE_AREA', 'We do not deliver to this place yet');
  if (!area.districts.includes(place.district)) {
    const message = `Choose one of these districts: ${area.districts.join(', ')}`;
    throw new AppError(422, 'OUTSIDE_SERVICE_AREA', message, [{ field: 'district', message }]);
  }
  return area;
}

const noAddress = () => notFound('This address was not found');

export const list = async ({ db }: Dependencies, user: User) => (await addresses.listAddresses(db, user.id)).map(addressView);

export async function add({ db }: Dependencies, user: User, details: AddressDetails, isDefault: boolean) {
  await requireArea(db, details);
  return withTransaction(db, async (tx) => {
    await lockUser(tx, user.id); // one change at a time for each customer
    const existing = await addresses.listAddresses(tx, user.id);
    if (existing.length >= requestPolicy.maxAddresses) {
      throw new AppError(409, 'TOO_MANY_ADDRESSES', `You can save up to ${requestPolicy.maxAddresses} addresses`);
    }
    const publicId = ulid();
    const id = await addresses.insertAddress(tx, user.id, publicId, details);
    if (isDefault || !existing.length) await addresses.setDefaultAddress(tx, user.id, id);
    return addressView((await addresses.findAddress(tx, user.id, publicId))!);
  });
}

export async function edit({ db }: Dependencies, user: User, publicId: string, changes: Partial<AddressDetails>, isDefault: boolean | undefined) {
  return withTransaction(db, async (tx) => {
    await lockUser(tx, user.id);
    const current = await addresses.findAddress(tx, user.id, publicId);
    if (!current) throw noAddress();
    const next = { ...current, ...changes };
    await requireArea(tx, next);
    await addresses.updateAddress(tx, current.id, next);
    if (isDefault) await addresses.setDefaultAddress(tx, user.id, current.id);
    return addressView((await addresses.findAddress(tx, user.id, publicId))!);
  });
}

export async function remove({ db }: Dependencies, user: User, publicId: string): Promise<void> {
  await withTransaction(db, async (tx) => {
    await lockUser(tx, user.id);
    const current = await addresses.findAddress(tx, user.id, publicId);
    if (!current) throw noAddress();
    await addresses.archiveAddress(tx, current.id);
    const [next] = await addresses.listAddresses(tx, user.id);
    if (current.isDefault && next) await addresses.setDefaultAddress(tx, user.id, next.id);
  });
}
