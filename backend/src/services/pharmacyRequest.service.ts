import { findStockOf, type StockItem } from '../repositories/inventory.repository.js';
import type { Medicine } from '../repositories/medicine.repository.js';
import * as requests from '../repositories/request.repository.js';
import * as reservations from '../repositories/reservation.repository.js';
import type { InboxEntry, InboxTab } from '../repositories/reservation.repository.js';
import type { User } from '../types/auth.js';
import type { Dependencies } from '../types/dependencies.js';
import { statusLabels, type RequestStatus } from '../types/request.js';
import { notFound } from '../utils/errors.js';
import { requireBusiness } from './business.service.js';
import { packingView } from './order.service.js';
import { permittedSubstitutes, viewsOfReservation, withRules } from './quotation.service.js';
import { reservationView, reviewView, settleOverdue } from './reservation.service.js';

/** The customer's words, except where they would read wrongly to the pharmacy. */
const pharmacyLabels: Partial<Record<RequestStatus, string>> = {
  pharmacy_reserved: 'Accepted by you',
  pharmacy_reviewing: 'Needs your quotation',
  quotation_pending_approval: 'Waiting for the customer',
  qr_verified: 'Rider checked, hand the order over',
  rider_to_customer: 'Rider is on the way',
  delivery_failed: 'Rider brings it back',
  returned: 'Returned to you',
};

const entryView = (entry: InboxEntry) => ({
  id: entry.publicId,
  requestNumber: entry.requestNumber,
  tab: entry.tab,
  status: entry.status,
  // Once a request has left this pharmacy, what happens to it elsewhere is not its business.
  statusLabel: entry.tab === 'closed' ? 'Closed' : entry.tab === 'new' ? 'New request' : (pharmacyLabels[entry.status] ?? statusLabels[entry.status]),
  ...(entry.tab === 'paid' ? { preparationStatus: entry.preparationStatus } : {}),
  distanceMeters: entry.distanceMeters,
  area: `${entry.district} ${entry.pincode}`,
  createdAt: entry.createdAt.toISOString(),
  ...(entry.tab === 'closed' && entry.closedReason ? { closedReason: entry.closedReason } : {}),
});
const hideStatus = ({ status, ...view }: ReturnType<typeof entryView>) => (view.tab === 'closed' ? view : { ...view, status });

export async function list(dependencies: Dependencies, user: User, filter: { tab: InboxTab; cursor?: string | undefined; limit: number }) {
  const { db } = dependencies;
  const business = await requireBusiness(db, user);
  await settleOverdue(dependencies, { pharmacyId: business.id });
  const found = await reservations.listInbox(db, business.id, { tab: filter.tab, before: filter.cursor, limit: filter.limit + 1 });
  const page = found.slice(0, filter.limit);
  const items = await requests.listItems(
    db,
    page.map(({ requestId }) => requestId),
  );
  return {
    items: page.map((entry) => ({
      ...hideStatus(entryView(entry)),
      medicines: items.filter((item) => item.requestId === entry.requestId).map(({ medicineName, quantity }) => ({ medicineName, quantity })),
    })),
    nextCursor: found.length > filter.limit ? (page.at(-1)?.publicId ?? null) : null,
  };
}

export async function getDashboard(dependencies: Dependencies, user: User) {
  const business = await requireBusiness(dependencies.db, user);
  await settleOverdue(dependencies, { pharmacyId: business.id });
  return reservations.countInbox(dependencies.db, business.id);
}

const stockView = (stock: StockItem | undefined) =>
  stock ? { mrp: stock.mrp, price: stock.price, taxPercent: Number(stock.taxPercent), stock: stock.stock, isAvailable: stock.isAvailable } : undefined;

/**
 * A pharmacy that was asked sees the medicines, the distance and the area. The customer's name, their own words, photos
 * and prescriptions appear only while it holds the request, and disappear when the reservation ends.
 */
export async function get(dependencies: Dependencies, user: User, publicId: string) {
  const { db } = dependencies;
  const business = await requireBusiness(db, user);
  await settleOverdue(dependencies, { pharmacyId: business.id });
  const entry = await reservations.findInboxEntry(db, business.id, publicId);
  if (!entry) throw notFound('This request was not found');
  if (entry.tab === 'new') await reservations.markViewed(db, entry.requestId, business.id);

  const reservation = entry.reservationId ? await reservations.findReservation(db, business.id, entry.reservationId) : undefined;
  const isHeld = reservation?.status === 'active' || (reservation?.status === 'converted' && entry.tab !== 'closed');
  const items = await withRules(db, await requests.listItems(db, [entry.requestId]));
  const substitutes = new Map<number, Medicine[]>();
  if (isHeld) for (const item of items) substitutes.set(item.id, await permittedSubstitutes(db, item));
  const offered = [...items.map(({ medicine }) => medicine), ...[...substitutes.values()].flat()].flatMap((medicine) => medicine?.id ?? []);
  const stock = await findStockOf(db, business.id, offered);

  const held = isHeld ? await requests.findCustomerDetails(db, entry.requestId) : undefined;
  const reviews = isHeld ? await reservations.listReviews(db, reservation) : [];
  const packing = isHeld ? await packingView(db, entry.requestId, entry.preparationStatus) : undefined;
  const prescriptions = await requests.listPrescriptions(db, entry.requestId);
  return {
    ...hideStatus(entryView(entry)),
    hasPrescription: prescriptions.length > 0,
    items: items.map((item) => ({
      id: String(item.position),
      medicineName: item.medicineName,
      ...(item.strength ? { strength: item.strength } : {}),
      ...(item.dosageForm ? { dosageForm: item.dosageForm } : {}),
      ...(item.medicine ? { genericName: item.medicine.genericName, manufacturer: item.medicine.manufacturer } : {}),
      quantity: item.quantity,
      unit: item.unit,
      allowSubstitute: item.allowSubstitute,
      prescriptionRule: item.rule,
      ...(item.medicine && stock.has(item.medicine.id) ? { listing: stockView(stock.get(item.medicine.id)) } : {}),
      ...(isHeld && item.notes ? { notes: item.notes } : {}),
      ...(isHeld && item.referenceFileId ? { referenceFileId: item.referenceFileId } : {}),
      ...(isHeld
        ? {
            substitutes: (substitutes.get(item.id) ?? []).map((medicine) => ({
              medicineId: medicine.publicId,
              medicineName: `${medicine.brandName} ${medicine.strength}`,
              manufacturer: medicine.manufacturer,
              unit: medicine.packSize,
              ...(stock.has(medicine.id) ? { listing: stockView(stock.get(medicine.id)) } : {}),
            })),
          }
        : {}),
    })),
    ...(reservation ? { reservation: reservationView(reservation), quotations: await viewsOfReservation(db, reservation.id) } : {}),
    ...(packing ? { order: packing } : {}),
    ...(held
      ? {
          customerName: held.contactName,
          ...(held.instructions ? { instructions: held.instructions } : {}),
          prescriptions: prescriptions.map((prescription) => {
            const review = reviews.find(({ fileId }) => fileId === prescription.fileId)?.review;
            return { ...prescription, ...(review ? { review: reviewView(review) } : {}) };
          }),
        }
      : {}),
  };
}
