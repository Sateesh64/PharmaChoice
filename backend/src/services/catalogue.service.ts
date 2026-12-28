import { ulid } from 'ulid';
import { insertAudit } from '../repositories/audit.repository.js';
import { lockUnusedFiles } from '../repositories/file.repository.js';
import * as medicines from '../repositories/medicine.repository.js';
import type { Category, DrugSchedule, Medicine, MedicineDetails, MedicineStatus, PrescriptionRule } from '../repositories/medicine.repository.js';
import type { Client, User } from '../types/auth.js';
import type { Dependencies, Queryable } from '../types/dependencies.js';
import { AppError, notFound } from '../utils/errors.js';
import { withTransaction } from '../utils/transaction.js';
import { medicineView } from './medicine.service.js';

const catalogueView = (medicine: Medicine) => ({
  ...medicineView(medicine),
  status: medicine.status,
  ...(medicine.imageFileId ? { imageFileId: medicine.imageFileId } : {}),
});
const isDuplicate = (error: unknown) => (error as { code?: string }).code === 'ER_DUP_ENTRY';

// ---------------------------------------------------------------- Medicines

export async function listMedicines(
  { db }: Dependencies,
  filter: { q?: string | undefined; status?: MedicineStatus | undefined; cursor: number; limit: number },
) {
  const { cursor, limit, ...search } = filter;
  const found = await medicines.searchCatalogue(db, { ...search, offset: cursor, limit: limit + 1 });
  return { items: found.slice(0, limit).map(catalogueView), nextCursor: found.length > limit ? String(cursor + limit) : null };
}

const permittedRules: Record<DrugSchedule, PrescriptionRule[]> = {
  none: ['not_required', 'required', 'prohibited'],
  G: ['not_required', 'required', 'prohibited'],
  H: ['required', 'prohibited'],
  H1: ['required', 'prohibited'],
  X: ['prohibited'],
  narcotic: ['prohibited'],
};

/** The schedule limits which rule is possible, so a Schedule H medicine can never be sold without a prescription. */
function checkRule({ drugSchedule, prescriptionRule }: Pick<Medicine, 'drugSchedule' | 'prescriptionRule'>): void {
  if (permittedRules[drugSchedule].includes(prescriptionRule)) return;
  const message = 'This prescription rule is not allowed for this schedule';
  throw new AppError(422, 'RULE_CONFLICTS_WITH_SCHEDULE', message, [{ field: 'prescriptionRule', message }]);
}

export type MedicineInput = Omit<MedicineDetails, 'status'>;
interface Image {
  /** null removes the picture, and undefined leaves it. */
  imageFileId?: string | null | undefined;
}

async function requireCategory(tx: Queryable, id: number): Promise<void> {
  const message = 'Choose a category';
  if (!(await medicines.findCategory(tx, id))) throw new AppError(422, 'NO_CATEGORY', message, [{ field: 'categoryId', message }]);
}

async function saveImage(tx: Queryable, admin: User, medicineId: number, imageFileId: string | null | undefined): Promise<void> {
  if (imageFileId === undefined) return;
  const fileId = imageFileId === null ? null : (await lockUnusedFiles(tx, admin.id, 'medicine_image', [imageFileId])).get(imageFileId);
  if (fileId === undefined) throw new AppError(422, 'FILE_NOT_USABLE', 'The picture is missing or was already used. Please upload it again');
  await medicines.setMedicineImage(tx, medicineId, fileId);
}

const duplicate = (error: unknown): never => {
  if (isDuplicate(error)) throw new AppError(409, 'MEDICINE_EXISTS', 'The catalogue already has this medicine with the same strength, form, pack and manufacturer');
  throw error;
};

const facts = ({ brandName, strength, drugSchedule, prescriptionRule, status }: Medicine) => ({ brandName, strength, drugSchedule, prescriptionRule, status });
const read = async (tx: Queryable, publicId: string) => (await medicines.findMedicines(tx, [publicId], { anyStatus: true }))[0];

export async function addMedicine({ db }: Dependencies, admin: User, { imageFileId, ...input }: MedicineInput & Image, client: Client) {
  checkRule(input);
  return withTransaction(db, async (tx) => {
    await requireCategory(tx, input.categoryId);
    const publicId = ulid();
    const id = await medicines.insertMedicine(tx, publicId, { ...input, status: 'active' });
    await saveImage(tx, admin, id, imageFileId);
    const added = (await read(tx, publicId))!;
    await insertAudit(tx, { actorId: admin.id, action: 'medicine.add', entityType: 'medicine', entityId: id, after: facts(added), ip: client.ip });
    return catalogueView(added);
  }).catch(duplicate);
}

/** Orders keep the name they were made with, so a correction here changes no past order. */
export async function editMedicine(
  { db }: Dependencies,
  admin: User,
  publicId: string,
  { imageFileId, ...changes }: Partial<MedicineInput> & Image & { status?: 'active' | 'archived' },
  client: Client,
) {
  return withTransaction(db, async (tx) => {
    const current = await read(tx, publicId);
    if (!current) throw notFound('This medicine was not found');
    checkRule({ ...current, ...changes });
    if (changes.categoryId !== undefined) await requireCategory(tx, changes.categoryId);
    await medicines.updateMedicine(tx, current.id, changes);
    await saveImage(tx, admin, current.id, imageFileId);
    const changed = (await read(tx, publicId))!;
    await insertAudit(tx, {
      actorId: admin.id,
      action: 'medicine.edit',
      entityType: 'medicine',
      entityId: current.id,
      before: facts(current),
      after: facts(changed),
      ip: client.ip,
    });
    return catalogueView(changed);
  }).catch(duplicate);
}

// ---------------------------------------------------------------- Categories

const categoryView = ({ parentId, ...category }: Category, medicineCount = 0) => ({ ...category, ...(parentId ? { parentId } : {}), medicineCount });

export async function listCategories({ db }: Dependencies) {
  const counts = await medicines.countMedicines(db);
  return (await medicines.listCategories(db, { withHidden: true })).map((category) => categoryView(category, counts.get(category.id)));
}

const slugOf = (name: string) =>
  name
    .normalize('NFKD')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 80);

const categoryExists = (error: unknown): never => {
  if (!isDuplicate(error)) throw error;
  const message = 'There is already a category with this name';
  throw new AppError(409, 'CATEGORY_EXISTS', message, [{ field: 'name', message }]);
};

export async function addCategory({ db }: Dependencies, admin: User, input: { name: string; parentId: number | null; sortOrder: number }, client: Client) {
  const slug = slugOf(input.name);
  if (!slug) throw new AppError(400, 'VALIDATION_FAILED', 'Use letters from A to Z in the name', [{ field: 'name', message: 'Use letters from A to Z' }]);
  return withTransaction(db, async (tx) => {
    if (input.parentId !== null) {
      const parent = await medicines.findCategory(tx, input.parentId);
      if (!parent || parent.parentId !== null) {
        const message = 'Choose a main category';
        throw new AppError(422, 'NO_CATEGORY', message, [{ field: 'parentId', message }]);
      }
    }
    const id = await medicines.insertCategory(tx, { ...input, slug });
    await insertAudit(tx, { actorId: admin.id, action: 'category.add', entityType: 'category', entityId: id, after: { ...input }, ip: client.ip });
    return categoryView((await medicines.findCategory(tx, id))!);
  }).catch(categoryExists);
}

/** Hiding a category also hides its medicines from customers. Nothing is deleted. */
export async function editCategory({ db }: Dependencies, admin: User, id: number, changes: { name?: string; sortOrder?: number; isActive?: boolean }, client: Client) {
  return withTransaction(db, async (tx) => {
    const current = await medicines.findCategory(tx, id);
    if (!current) throw notFound('This category was not found');
    const next = { ...current, ...changes };
    await medicines.updateCategory(tx, next);
    const known = ({ name, sortOrder, isActive }: Category) => ({ name, sortOrder, isActive });
    await insertAudit(tx, { actorId: admin.id, action: 'category.edit', entityType: 'category', entityId: id, before: known(current), after: known(next), ip: client.ip });
    return categoryView(next, (await medicines.countMedicines(tx)).get(id));
  });
}
