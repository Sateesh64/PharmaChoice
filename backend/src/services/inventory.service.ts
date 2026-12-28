import { pharmacyPolicy } from '../config/pharmacyPolicy.js';
import * as inventory from '../repositories/inventory.repository.js';
import type { Batch, Prices, StockFilter, StockItem } from '../repositories/inventory.repository.js';
import { findMedicines, insertProposal } from '../repositories/medicine.repository.js';
import type { User } from '../types/auth.js';
import type { Dependencies, Queryable } from '../types/dependencies.js';
import { AppError, notFound } from '../utils/errors.js';
import { toPaise } from '../utils/money.js';
import { indianDate } from '../utils/openingHours.js';
import { withTransaction } from '../utils/transaction.js';
import { requireBusiness } from './business.service.js';
import { limitUse } from './limit.service.js';
import { medicineView } from './medicine.service.js';

const noItem = () => notFound('This medicine is not in your stock list');

async function viewItems(db: Queryable, items: StockItem[]) {
  const medicines = await findMedicines(
    db,
    items.map(({ medicinePublicId }) => medicinePublicId),
    { anyStatus: true },
  );
  const batches = await inventory.listBatches(
    db,
    items.map(({ id }) => id),
  );
  return items.map((item) => ({
    id: item.publicId,
    medicine: medicineView(medicines.find(({ id }) => id === item.medicineId)!),
    mrp: item.mrp,
    price: item.price,
    taxPercent: Number(item.taxPercent),
    stock: item.stock,
    lowStockAt: item.lowStockAt,
    isAvailable: item.isAvailable,
    batches: batches.filter(({ itemId }) => itemId === item.id).map(({ itemId: _item, ...batch }) => batch),
  }));
}

const viewOne = async (db: Queryable, pharmacyId: number, publicId: string) =>
  (await viewItems(db, [(await inventory.findStockItem(db, pharmacyId, publicId))!]))[0];

export async function search(
  { db }: Dependencies,
  user: User,
  filter: { q?: string | undefined; category?: string | undefined; filter?: StockFilter | undefined; cursor: number; limit: number },
) {
  const business = await requireBusiness(db, user);
  const { cursor, limit, ...rest } = filter;
  const found = await inventory.searchStock(db, business.id, {
    ...rest,
    expiringDays: pharmacyPolicy.expiringSoonDays,
    offset: cursor,
    limit: limit + 1,
  });
  return { items: await viewItems(db, found.slice(0, limit)), nextCursor: found.length > limit ? String(cursor + limit) : null };
}

function checkPrices(prices: Pick<Prices, 'mrp' | 'price'>): void {
  if (toPaise(prices.price) <= toPaise(prices.mrp)) return;
  const message = 'The price cannot be above the MRP printed on the pack';
  throw new AppError(422, 'PRICE_ABOVE_MRP', message, [{ field: 'price', message }]);
}

function checkBatch(batch: Batch): void {
  if (batch.quantity === 0 || batch.expiresOn > indianDate()) return;
  const message = 'This batch has expired and cannot be sold';
  throw new AppError(422, 'BATCH_EXPIRED', message, [{ field: 'expiresOn', message }]);
}

export async function add({ db }: Dependencies, user: User, input: Prices & { medicineId: string; batches: Batch[] }) {
  checkPrices(input);
  input.batches.forEach(checkBatch);
  return withTransaction(db, async (tx) => {
    const business = await requireBusiness(tx, user, { lock: true });
    const [medicine] = await findMedicines(tx, [input.medicineId]);
    if (!medicine) throw notFound('This medicine was not found');
    if (medicine.prescriptionRule === 'prohibited') throw new AppError(422, 'MEDICINE_NOT_ORDERABLE', `${medicine.brandName} cannot be sold online`);
    const item = await inventory.listMedicine(tx, business.id, medicine.id, input);
    if (!item) throw new AppError(409, 'ALREADY_LISTED', `${medicine.brandName} is already in your stock list`);
    for (const batch of input.batches) await inventory.saveBatch(tx, item.id, batch);
    return viewOne(tx, business.id, item.publicId);
  });
}

/** Runs a change on one stock item of this pharmacy. The business row is locked, so changes wait for each other. */
async function change({ db }: Dependencies, user: User, publicId: string, work: (tx: Queryable, item: StockItem) => Promise<void>) {
  return withTransaction(db, async (tx) => {
    const business = await requireBusiness(tx, user, { lock: true });
    const item = await inventory.findStockItem(tx, business.id, publicId);
    if (!item) throw noItem();
    await work(tx, item);
    return { pharmacyId: business.id };
  });
}

export async function edit(dependencies: Dependencies, user: User, publicId: string, changes: Partial<Prices>) {
  const { pharmacyId } = await change(dependencies, user, publicId, async (tx, item) => {
    const next = { ...item, ...changes };
    checkPrices(next);
    await inventory.updatePrices(tx, item.id, next);
  });
  return viewOne(dependencies.db, pharmacyId, publicId);
}

export async function setBatch(dependencies: Dependencies, user: User, publicId: string, batch: Batch) {
  checkBatch(batch);
  const { pharmacyId } = await change(dependencies, user, publicId, (tx, item) => inventory.saveBatch(tx, item.id, batch));
  return viewOne(dependencies.db, pharmacyId, publicId);
}

export async function archive(dependencies: Dependencies, user: User, publicId: string): Promise<void> {
  await change(dependencies, user, publicId, (tx, item) => inventory.archiveStockItem(tx, item.id));
}

export interface Proposal {
  category: string;
  brandName: string;
  genericName: string;
  manufacturer: string;
  dosageForm: string;
  strength: string;
  packSize: string;
}

/** Asks for a medicine that is missing. Nobody can see or order it until an administrator has set its rules. */
export async function propose({ db, redis }: Dependencies, user: User, proposal: Proposal) {
  await requireBusiness(db, user);
  await limitUse(redis, { name: 'propose-medicine', subject: user.publicId, max: pharmacyPolicy.proposalsPerDay, seconds: 86_400 });
  const publicId = await insertProposal(db, proposal, user.id);
  if (publicId === 'NO_CATEGORY') throw new AppError(400, 'VALIDATION_FAILED', 'Choose a category', [{ field: 'category', message: 'Choose a category' }]);
  if (publicId === 'EXISTS') throw new AppError(409, 'MEDICINE_EXISTS', 'This medicine is already in the catalogue, or waiting to be checked');
  const [medicine] = await findMedicines(db, [publicId], { anyStatus: true });
  return { ...medicineView(medicine!), status: medicine!.status };
}
