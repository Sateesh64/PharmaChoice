import { randomInt } from 'node:crypto';
import { ulid } from 'ulid';
import { requestPolicy } from '../config/requestPolicy.js';
import { findAddress, type Address } from '../repositories/address.repository.js';
import { recordEvent } from '../repositories/event.repository.js';
import { lockUnusedFiles } from '../repositories/file.repository.js';
import { findMedicines, findRuleForText, type Medicine } from '../repositories/medicine.repository.js';
import { findEligiblePharmacies, type DeliveryPoint, type Pharmacy } from '../repositories/pharmacy.repository.js';
import { findBill } from '../repositories/order.repository.js';
import { findLatestPayment } from '../repositories/payment.repository.js';
import { searchRefunds } from '../repositories/refund.repository.js';
import * as requests from '../repositories/request.repository.js';
import type { NewItem, StoredItem, StoredRequest } from '../repositories/request.repository.js';
import { findLiveReservation } from '../repositories/reservation.repository.js';
import { countOpen } from '../repositories/search.repository.js';
import { getPharmacySearchSettings } from '../repositories/settings.repository.js';
import { lockUser } from '../repositories/user.repository.js';
import type { User } from '../types/auth.js';
import type { Dependencies, Queryable } from '../types/dependencies.js';
import {
  activeStatuses,
  finishedStatuses,
  prescriptionStatuses,
  rechoosableStatuses,
  refundableStatuses,
  statusLabels,
  type RequestStatus,
} from '../types/request.js';
import { AppError, notFound, type FieldProblem } from '../utils/errors.js';
import { indianDate } from '../utils/openingHours.js';
import { withTransaction } from '../utils/transaction.js';
import type { ItemInput, PharmacyChoice, PrescriptionInput, RequestBody } from '../validators/request.validator.js';
import { requireArea } from './address.service.js';
import { limitUse } from './limit.service.js';
import { cancelOrder, customerCanCancel } from './order.service.js';
import { paymentView } from './payment.service.js';
import { currentView } from './quotation.service.js';
import { settleOverdue } from './reservation.service.js';
import { refundView } from './refund.service.js';
import { reviewsOfRequest } from './review.service.js';
import { startSearch } from './search.service.js';

const noRequest = () => notFound('This request was not found');
const LETTERS = '23456789ABCDEFGHJKMNPQRSTVWXYZ'; // without characters that look alike

/** A number people can read out, such as PC-261222-7K3QF. It is random, so it does not reveal how many orders we have. */
const newRequestNumber = () =>
  `PC-${indianDate().slice(2).replaceAll('-', '')}-${Array.from({ length: 5 }, () => LETTERS[randomInt(LETTERS.length)]).join('')}`;

// ---------------------------------------------------------------- Views

const itemView = (item: StoredItem) => ({
  id: String(item.position),
  ...(item.medicinePublicId ? { medicineId: item.medicinePublicId } : {}),
  medicineName: item.medicineName,
  ...(item.strength ? { strength: item.strength } : {}),
  ...(item.dosageForm ? { dosageForm: item.dosageForm } : {}),
  quantity: item.quantity,
  unit: item.unit,
  ...(item.notes ? { notes: item.notes } : {}),
  allowSubstitute: item.allowSubstitute,
  ...(item.referenceFileId ? { referenceFileId: item.referenceFileId } : {}),
});

const summaryView = (request: StoredRequest, items: StoredItem[]) => ({
  id: request.publicId,
  requestNumber: request.requestNumber,
  selectionMode: request.selectionMode,
  status: request.status,
  statusLabel: statusLabels[request.status],
  preparationStatus: request.preparationStatus,
  items: items.filter((item) => item.requestId === request.id).map(itemView),
  createdAt: request.createdAt.toISOString(),
});

/** Statuses with a time limit that the customer should see. */
const timedStatuses: readonly RequestStatus[] = ['pharmacy_reserved', 'pharmacy_reviewing', 'quotation_pending_approval', 'payment_pending'];

/** Statuses whose reason tells the customer what happened. */
const notedStatuses: readonly RequestStatus[] = ['finding_pharmacy', 'no_pharmacy_found', 'pharmacy_declined', 'delivery_failed'];

export async function detailView(db: Queryable, request: StoredRequest) {
  const items = await requests.listItems(db, [request.id]);
  const pharmacy = await requests.findChosenPharmacy(db, request.id);
  const history = await requests.listHistory(db, request.id);
  const addressId = await requests.findAddressId(db, request.id);
  const quotation = await currentView(db, request.id);
  const reservation = timedStatuses.includes(request.status) ? await findLiveReservation(db, request.id) : undefined;
  const payment = await findLatestPayment(db, request.id);
  const refunds = payment ? await searchRefunds(db, { requestId: request.id, limit: 20 }) : [];
  const bill = payment?.status === 'captured' ? await findBill(db, request.id) : undefined;
  // While a payment is open, its own time limit counts. The order itself waits a little longer.
  const isPaying = payment?.status === 'created' || payment?.status === 'pending';
  const deadline = isPaying ? payment.expiresAt : reservation?.expiresAt;
  const lastReason = history.at(-1)?.reason;
  return {
    ...summaryView(request, items),
    ...(request.instructions ? { instructions: request.instructions } : {}),
    delivery: {
      address: request.deliveryAddress,
      contactName: request.contactName,
      contactPhone: request.contactPhone,
      ...(addressId ? { addressId } : {}),
    },
    ...(pharmacy ? { pharmacy: { id: pharmacy.publicId, name: pharmacy.name, area: pharmacy.area } } : {}),
    ...(quotation ? { quotation } : {}),
    ...(reservation && deadline ? { answerBefore: deadline.toISOString() } : {}),
    ...(payment ? { payment: paymentView(payment) } : {}),
    ...(refunds.length ? { refunds: refunds.map(refundView) } : {}),
    ...(bill ? { billNumber: bill.billNumber } : {}),
    ...(notedStatuses.includes(request.status) && lastReason ? { statusNote: lastReason } : {}),
    ...(request.status === 'finding_pharmacy' && request.searchRadiusKm
      ? { search: { radiusKm: request.searchRadiusKm, pharmaciesAsked: await countOpen(db, request.id) } }
      : {}),
    prescriptions: await requests.listPrescriptions(db, request.id),
    timeline: history.map(({ status, at }) => ({ status, label: statusLabels[status], at: at.toISOString() })),
    ...(request.cancellationReason ? { cancellationReason: request.cancellationReason } : {}),
    canCancel: await customerCanCancel(db, request),
    canRequestRefund:
      payment?.status === 'captured' &&
      refundableStatuses.includes(request.status) &&
      !refunds.some(({ status }) => status === 'requested' || status === 'approved' || status === 'processing'),
    ...(await reviewsOfRequest(db, request)),
    canAddPrescription: prescriptionStatuses.includes(request.status),
    canChangePharmacy: rechoosableStatuses.includes(request.status),
  };
}

export async function get(dependencies: Dependencies, user: User, publicId: string) {
  const { db } = dependencies;
  await settleOverdue(dependencies, { customerId: user.id });
  const request = await requests.findCustomerRequest(db, user.id, publicId);
  if (!request) throw noRequest();
  return detailView(db, request);
}

export async function list(
  dependencies: Dependencies,
  user: User,
  filter: { status?: 'active' | 'finished' | undefined; cursor?: string | undefined; limit: number },
) {
  const { db } = dependencies;
  await settleOverdue(dependencies, { customerId: user.id });
  const statuses = filter.status === 'active' ? activeStatuses : filter.status === 'finished' ? finishedStatuses : undefined;
  const found = await requests.listCustomerRequests(db, user.id, { statuses, before: filter.cursor, limit: filter.limit + 1 });
  const page = found.slice(0, filter.limit);
  const items = await requests.listItems(
    db,
    page.map((request) => request.id),
  );
  return {
    items: page.map((request) => summaryView(request, items)),
    nextCursor: found.length > filter.limit ? (page.at(-1)?.publicId ?? null) : null,
  };
}

// ---------------------------------------------------------------- Submitting

/**
 * Looks up every medicine again. The name, strength and rules come from the catalogue, never from the browser.
 * A typed name that contains a known medicine follows that medicine's rule, so typing cannot get around it.
 */
async function resolveItems(db: Queryable, items: ItemInput[]) {
  const ids = items.flatMap((item) => (item.medicineId ? [item.medicineId] : []));
  const known = new Map((await findMedicines(db, ids)).map((medicine) => [medicine.publicId, medicine]));
  const problems: FieldProblem[] = [];
  const resolved: { item: ItemInput; medicine: Medicine | undefined; rule: Medicine['prescriptionRule'] }[] = [];
  for (const [index, item] of items.entries()) {
    const medicine = item.medicineId ? known.get(item.medicineId) : undefined;
    const rule = medicine ? medicine.prescriptionRule : await findRuleForText(db, item.medicineName);
    const field = `items.${index}`;
    if (item.medicineId && !medicine) problems.push({ field, message: `${item.medicineName} is no longer in our list. Please remove it` });
    if (rule === 'prohibited') problems.push({ field, message: `${item.medicineName} cannot be ordered online` });
    resolved.push({ item, medicine, rule });
  }
  if (problems.length) throw new AppError(422, 'MEDICINE_NOT_ORDERABLE', problems[0]?.message ?? 'A medicine cannot be ordered', problems);
  return resolved;
}

/** Takes checked, unused files. A prescription serves one request, so an old one cannot be sent again and again. */
async function takeFiles(tx: Queryable, user: User, purpose: 'prescription' | 'reference', ids: string[]): Promise<Map<string, number>> {
  const files = await lockUnusedFiles(tx, user.id, purpose, ids);
  if (files.size !== new Set(ids).size) {
    const what = purpose === 'prescription' ? 'prescription' : 'photo';
    throw new AppError(422, 'FILE_NOT_USABLE', `A ${what} is missing or was already used. Please upload it again`);
  }
  return files;
}

async function requirePharmacy(db: Queryable, point: DeliveryPoint, pharmacyId: string): Promise<Pharmacy> {
  const [pharmacy] = await findEligiblePharmacies(db, point, { settings: await getPharmacySearchSettings(db), pharmacyId, limit: 1 });
  if (!pharmacy) throw new AppError(409, 'PHARMACY_NOT_ACCEPTING', 'This pharmacy is not taking requests for your address now. Please choose another');
  return pharmacy;
}

const oneLine = (address: Address) =>
  [
    address.line1,
    address.line2,
    address.landmark && `Near ${address.landmark}`,
    address.city,
    address.district === address.city ? null : address.district,
    `${address.state} ${address.pincode}`,
  ]
    .filter(Boolean)
    .join(', ');

/** Saves the whole request or nothing. Sending the same key again returns the request that was already made. */
export async function submit(dependencies: Dependencies, user: User, key: string, input: RequestBody): Promise<{ isNew: boolean; request: object }> {
  const { db, redis } = dependencies;
  const existing = await requests.findRequestByKey(db, user.id, key);
  if (existing) return { isNew: false, request: await get(dependencies, user, existing) };
  await limitUse(redis, { name: 'submit-request', subject: user.publicId, max: requestPolicy.submitsPerHour, seconds: 3600 });

  const publicId = ulid();
  let winner: string | undefined;
  await withTransaction(db, async (tx) => {
    if ((await lockUser(tx, user.id)) !== 'active') throw new AppError(403, 'ACCOUNT_SUSPENDED', 'This account cannot send requests');
    // The button was pressed twice, and the other call finished while this one waited.
    winner = await requests.findRequestByKey(tx, user.id, key);
    if (winner) return;
    const address = await findAddress(tx, user.id, input.addressId);
    if (!address) throw notFound('This address was not found');
    const area = await requireArea(tx, address);
    const resolved = await resolveItems(tx, input.items);
    if (resolved.some(({ rule }) => rule === 'required') && !input.prescriptions.length) {
      const names = resolved.filter(({ rule }) => rule === 'required').map(({ item }) => item.medicineName);
      throw new AppError(422, 'PRESCRIPTION_REQUIRED', `Add a prescription for ${names.join(', ')}`);
    }
    const pharmacy = input.selectionMode === 'selected' ? await requirePharmacy(tx, address, input.pharmacyId) : undefined;
    const prescriptionFiles = await takeFiles(tx, user, 'prescription', input.prescriptions.map((item) => item.fileId));
    const photos = await takeFiles(tx, user, 'reference', input.items.flatMap((item) => item.referenceFileId ?? []));

    const requestId = await requests.insertRequest(tx, {
      publicId,
      requestNumber: newRequestNumber(),
      idempotencyKey: key,
      customerId: user.id,
      serviceAreaId: area.id,
      selectionMode: input.selectionMode,
      selectedPharmacyId: pharmacy?.id ?? null,
      instructions: input.instructions,
      addressId: address.id,
      deliveryAddress: oneLine(address),
      deliveryDistrict: address.district,
      latitude: address.latitude,
      longitude: address.longitude,
      contactName: address.contactName,
      contactPhone: address.contactPhone,
    });
    await requests.insertItems(
      tx,
      requestId,
      resolved.map(
        ({ item, medicine }): NewItem => ({
          medicineId: medicine?.id ?? null,
          medicineName: medicine?.brandName ?? item.medicineName,
          strength: medicine?.strength ?? item.strength,
          dosageForm: medicine?.dosageForm ?? item.dosageForm,
          quantity: item.quantity,
          unit: medicine?.packSize ?? item.unit,
          notes: item.notes,
          allowSubstitute: item.allowSubstitute,
          referenceFileId: item.referenceFileId ? photos.get(item.referenceFileId)! : null,
        }),
      ),
    );
    await requests.insertPrescriptions(
      tx,
      requestId,
      input.prescriptions.map((item) => ({ ...item, fileId: prescriptionFiles.get(item.fileId)! })),
    );
    await requests.insertHistory(tx, { requestId, from: null, to: 'submitted', actorRole: 'customer', actorId: user.id });
    if (pharmacy) await requests.sendToPharmacy(tx, requestId, pharmacy.id, pharmacy.distanceMeters);
    else await startSearch(tx, requestId);
  });
  if (winner) return { isNew: false, request: await get(dependencies, user, winner) };
  return { isNew: true, request: await get(dependencies, user, publicId) };
}

// ---------------------------------------------------------------- After submitting

/** Runs a change on one locked request of this customer, then returns the new details. */
async function change(
  dependencies: Dependencies,
  user: User,
  publicId: string,
  work: (tx: Queryable, request: StoredRequest) => Promise<void>,
) {
  await settleOverdue(dependencies, { customerId: user.id });
  await withTransaction(dependencies.db, async (tx) => {
    const request = await requests.findCustomerRequest(tx, user.id, publicId, { lock: true });
    if (!request) throw noRequest();
    await work(tx, request);
  });
  return get(dependencies, user, publicId);
}

const wrongStatus = (status: RequestStatus) =>
  new AppError(409, 'WRONG_STATUS', `This cannot be done now. The status is: ${statusLabels[status]}`);

export const cancel = (dependencies: Dependencies, user: User, publicId: string, reason: string) =>
  change(dependencies, user, publicId, (tx, request) => cancelOrder(tx, request, { actor: { role: 'customer', id: user.id }, reason }));

export const addPrescription = (dependencies: Dependencies, user: User, publicId: string, input: PrescriptionInput) =>
  change(dependencies, user, publicId, async (tx, request) => {
    if (!prescriptionStatuses.includes(request.status)) throw wrongStatus(request.status);
    if ((await requests.listPrescriptions(tx, request.id)).length >= requestPolicy.maxPrescriptions) {
      throw new AppError(409, 'TOO_MANY_PRESCRIPTIONS', `One request can have up to ${requestPolicy.maxPrescriptions} prescriptions`);
    }
    const files = await takeFiles(tx, user, 'prescription', [input.fileId]);
    await requests.insertPrescriptions(tx, request.id, [{ ...input, fileId: files.get(input.fileId)! }]);
    await recordEvent(tx, { type: 'order.changed', requestId: request.id });
  });

export const changePharmacy = (dependencies: Dependencies, user: User, publicId: string, choice: PharmacyChoice) =>
  change(dependencies, user, publicId, async (tx, request) => {
    if (!rechoosableStatuses.includes(request.status)) throw wrongStatus(request.status);
    const point = { latitude: request.latitude, longitude: request.longitude, district: request.deliveryDistrict };
    const pharmacy = choice.selectionMode === 'selected' ? await requirePharmacy(tx, point, choice.pharmacyId) : undefined;
    await requests.closeBroadcasts(tx, request.id, 'The customer chose again');
    await requests.setPharmacyChoice(tx, request.id, choice.selectionMode, pharmacy?.id ?? null);
    await requests.changeStatus(tx, {
      requestId: request.id,
      from: request.status,
      to: 'submitted',
      actorRole: 'customer',
      actorId: user.id,
      reason: 'The customer chose again',
    });
    if (pharmacy) await requests.sendToPharmacy(tx, request.id, pharmacy.id, pharmacy.distanceMeters);
    else await startSearch(tx, request.id, { startFresh: request.status === 'no_pharmacy_found' });
  });

/** The same items for a new request. Prescriptions are never copied: each order needs its own. */
export async function getReorderDraft({ db }: Dependencies, user: User, publicId: string) {
  const request = await requests.findCustomerRequest(db, user.id, publicId);
  if (!request) throw noRequest();
  const items = await requests.listItems(db, [request.id]);
  const current = await findMedicines(
    db,
    items.flatMap((item) => item.medicinePublicId ?? []),
  );
  const known = new Map(current.map((medicine) => [medicine.publicId, medicine]));
  // Skip what has left the catalogue or can no longer be ordered.
  const usable = items.filter((item) => {
    if (!item.medicinePublicId) return true;
    const medicine = known.get(item.medicinePublicId);
    return medicine && medicine.prescriptionRule !== 'prohibited';
  });
  const isRestricted = (item: StoredItem) => known.get(item.medicinePublicId ?? '')?.prescriptionRule === 'required';
  return {
    items: usable.map((item) => {
      const { id: _id, referenceFileId: _file, ...rest } = itemView(item);
      return { ...rest, prescriptionRule: isRestricted(item) ? 'required' : 'not_required' };
    }),
    skippedNames: items.filter((item) => !usable.includes(item)).map((item) => item.medicineName),
    prescriptionNeeded: usable.some(isRestricted),
  };
}
