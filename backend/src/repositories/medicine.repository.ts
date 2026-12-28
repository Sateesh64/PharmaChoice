import type { ResultSetHeader, RowDataPacket } from 'mysql2/promise';
import { ulid } from 'ulid';
import type { Queryable } from '../types/dependencies.js';

export type PrescriptionRule = 'not_required' | 'required' | 'prohibited';

export type MedicineStatus = 'pending_review' | 'active' | 'archived';
export type DrugSchedule = 'none' | 'G' | 'H' | 'H1' | 'X' | 'narcotic';

export interface Medicine {
  id: number;
  publicId: string;
  categorySlug: string;
  brandName: string;
  genericName: string;
  manufacturer: string;
  dosageForm: string;
  strength: string;
  packSize: string;
  description: string | null;
  drugSchedule: DrugSchedule;
  prescriptionRule: PrescriptionRule;
  status: MedicineStatus;
  imageFileId: string | null;
  /** At least one approved pharmacy lists it. This is not a promise of stock. */
  isListed: boolean;
}

const LISTED = `EXISTS (SELECT 1 FROM pharmacy_medicines pm JOIN pharmacies p ON p.id = pm.pharmacy_id
  WHERE pm.medicine_id = m.id AND pm.is_available = 1 AND pm.archived_at IS NULL
    AND p.verification_status = 'approved' AND p.is_accepting_requests = 1 AND p.licence_expires_on >= DATE(NOW() + INTERVAL 330 MINUTE))`;
const SELECT_MEDICINE = `SELECT m.*, c.slug AS category_slug, i.public_id AS image_public_id, ${LISTED} AS is_listed
  FROM medicines m JOIN medicine_categories c ON c.id = m.category_id LEFT JOIN files i ON i.id = m.image_file_id`;

const toMedicine = (row: RowDataPacket): Medicine => ({
  id: row.id,
  publicId: row.public_id,
  categorySlug: row.category_slug,
  brandName: row.brand_name,
  genericName: row.generic_name,
  manufacturer: row.manufacturer,
  dosageForm: row.dosage_form,
  strength: row.strength,
  packSize: row.pack_size,
  description: row.description,
  drugSchedule: row.drug_schedule,
  prescriptionRule: row.prescription_rule,
  status: row.status,
  imageFileId: row.image_public_id,
  isListed: row.is_listed === 1,
});

const escapeLike = (text: string) => text.replace(/[\\%_]/g, '\\$&');

/** Matches the start of a name, or the start of every word in it. */
function matchText(q: string): { where: string; values: string[]; order: string; orderValues: string[] } {
  const starts = `${escapeLike(q)}%`;
  const words = (q.match(/[\p{L}\p{N}]{3,}/gu) ?? []).map((word) => `+${word}*`).join(' ');
  return {
    where: `(m.brand_name LIKE ? OR m.generic_name LIKE ?${words ? ' OR MATCH (m.brand_name, m.generic_name) AGAINST (? IN BOOLEAN MODE)' : ''})`,
    values: words ? [starts, starts, words] : [starts, starts],
    order: 'm.brand_name LIKE ? DESC, m.generic_name LIKE ? DESC,',
    orderValues: [starts, starts],
  };
}

export interface MedicineSearch {
  q?: string | undefined;
  category?: string | undefined;
  form?: string | undefined;
}

/** Returns one more than the limit when there is another page. */
export async function searchMedicines(db: Queryable, search: MedicineSearch, offset: number, limit: number): Promise<Medicine[]> {
  const where = ["m.status = 'active'", 'c.is_active = 1'];
  const values: (string | number)[] = [];
  let order = '';
  let orderValues: string[] = [];
  if (search.q) {
    const match = matchText(search.q);
    where.push(match.where);
    values.push(...match.values);
    ({ order, orderValues } = match);
  }
  if (search.category) {
    where.push('c.slug = ?');
    values.push(search.category);
  }
  if (search.form) {
    where.push('m.dosage_form = ?');
    values.push(search.form);
  }
  const [rows] = await db.query<RowDataPacket[]>(
    `${SELECT_MEDICINE} WHERE ${where.join(' AND ')} ORDER BY ${order} m.brand_name, m.id LIMIT ? OFFSET ?`,
    [...values, ...orderValues, limit + 1, offset],
  );
  return rows.map(toMedicine);
}

export async function findMedicines(db: Queryable, publicIds: string[], options = { anyStatus: false }): Promise<Medicine[]> {
  if (!publicIds.length) return [];
  const status = options.anyStatus ? '' : "AND m.status = 'active'";
  const [rows] = await db.query<RowDataPacket[]>(`${SELECT_MEDICINE} WHERE m.public_id IN (?) ${status}`, [publicIds]);
  return rows.map(toMedicine);
}

/** For administrators: also proposals and archived medicines. Proposals come first. */
export async function searchCatalogue(
  db: Queryable,
  search: { q?: string | undefined; status?: MedicineStatus | undefined; offset: number; limit: number },
): Promise<Medicine[]> {
  const where = ['TRUE'];
  const values: (string | number)[] = [];
  if (search.status) {
    where.push('m.status = ?');
    values.push(search.status);
  }
  if (search.q) {
    where.push('(LOCATE(?, m.brand_name) > 0 OR LOCATE(?, m.generic_name) > 0)');
    values.push(search.q, search.q);
  }
  const [rows] = await db.query<RowDataPacket[]>(
    `${SELECT_MEDICINE} WHERE ${where.join(' AND ')} ORDER BY m.status = 'pending_review' DESC, m.brand_name, m.id LIMIT ? OFFSET ?`,
    [...values, search.limit, search.offset],
  );
  return rows.map(toMedicine);
}

export interface MedicineDetails {
  categoryId: number;
  brandName: string;
  genericName: string;
  manufacturer: string;
  dosageForm: string;
  strength: string;
  packSize: string;
  description: string | null;
  drugSchedule: DrugSchedule;
  prescriptionRule: PrescriptionRule;
  status: MedicineStatus;
}

const detailColumns: Record<keyof MedicineDetails, string> = {
  categoryId: 'category_id',
  brandName: 'brand_name',
  genericName: 'generic_name',
  manufacturer: 'manufacturer',
  dosageForm: 'dosage_form',
  strength: 'strength',
  packSize: 'pack_size',
  description: 'description',
  drugSchedule: 'drug_schedule',
  prescriptionRule: 'prescription_rule',
  status: 'status',
};
const detailFields = Object.keys(detailColumns) as (keyof MedicineDetails)[];

/** Adds a medicine that an administrator typed. The unique index refuses a second one with the same name, strength and pack. */
export async function insertMedicine(db: Queryable, publicId: string, details: MedicineDetails): Promise<number> {
  const [result] = await db.query<ResultSetHeader>(`INSERT INTO medicines (public_id, ${detailFields.map((field) => detailColumns[field]).join(', ')}) VALUES (?)`, [
    [publicId, ...detailFields.map((field) => details[field])],
  ]);
  return result.insertId;
}

export async function updateMedicine(db: Queryable, id: number, changes: Partial<MedicineDetails>): Promise<void> {
  const changed = detailFields.filter((field) => changes[field] !== undefined);
  if (!changed.length) return;
  await db.query(`UPDATE medicines SET ${changed.map((field) => `${detailColumns[field]} = ?`).join(', ')} WHERE id = ?`, [...changed.map((field) => changes[field]), id]);
}

export async function setMedicineImage(db: Queryable, id: number, fileId: number | null): Promise<void> {
  await db.execute('UPDATE medicines SET image_file_id = ? WHERE id = ?', [fileId, id]);
}

export interface NewProposal {
  category: string;
  brandName: string;
  genericName: string;
  manufacturer: string;
  dosageForm: string;
  strength: string;
  packSize: string;
}

/** Saves a proposal with the strictest rule that still allows a sale. An administrator sets the real one. */
export async function insertProposal(db: Queryable, proposal: NewProposal, userId: number): Promise<string> {
  const publicId = ulid();
  const [category] = await db.execute<RowDataPacket[]>('SELECT id FROM medicine_categories WHERE slug = ? AND is_active = 1', [proposal.category]);
  if (!category[0]) return 'NO_CATEGORY';
  try {
    await db.execute(
      `INSERT INTO medicines (public_id, category_id, brand_name, generic_name, manufacturer, dosage_form, strength, pack_size, prescription_rule, proposed_by)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'required', ?)`,
      [
        publicId,
        category[0].id,
        proposal.brandName,
        proposal.genericName,
        proposal.manufacturer,
        proposal.dosageForm,
        proposal.strength,
        proposal.packSize,
        userId,
      ],
    );
    return publicId;
  } catch (error) {
    if ((error as { code?: string }).code === 'ER_DUP_ENTRY') return 'EXISTS';
    throw error;
  }
}

/** The same generic, strength and form from other makers. Only a pharmacist decides whether one may be supplied instead. */
export async function findAlternatives(db: Queryable, medicine: Medicine): Promise<Medicine[]> {
  const [rows] = await db.query<RowDataPacket[]>(
    `${SELECT_MEDICINE} WHERE m.generic_name = ? AND m.strength = ? AND m.dosage_form = ? AND m.id <> ? AND m.status = 'active'
      ORDER BY m.brand_name LIMIT 10`,
    [medicine.genericName, medicine.strength, medicine.dosageForm, medicine.id],
  );
  return rows.map(toMedicine);
}

/** The strictest rule of any known medicine named inside text that a customer typed. */
export async function findRuleForText(db: Queryable, text: string): Promise<PrescriptionRule> {
  const [rows] = await db.execute<RowDataPacket[]>(
    `SELECT prescription_rule FROM medicines
      WHERE status <> 'pending_review' AND (LOCATE(brand_name, ?) > 0 OR LOCATE(generic_name, ?) > 0)
      ORDER BY FIELD(prescription_rule, 'prohibited', 'required', 'not_required') LIMIT 1`,
    [text, text],
  );
  return (rows[0]?.prescription_rule as PrescriptionRule | undefined) ?? 'not_required';
}

export interface Category {
  id: number;
  parentId: number | null;
  slug: string;
  name: string;
  sortOrder: number;
  isActive: boolean;
}

const toCategory = (row: RowDataPacket): Category => ({
  id: row.id,
  parentId: row.parent_id,
  slug: row.slug,
  name: row.name,
  sortOrder: row.sort_order,
  isActive: row.is_active === 1,
});
const CATEGORIES = 'SELECT id, parent_id, slug, name, sort_order, is_active FROM medicine_categories';

export async function listCategories(db: Queryable, options = { withHidden: false }): Promise<Category[]> {
  const [rows] = await db.query<RowDataPacket[]>(`${CATEGORIES} ${options.withHidden ? '' : 'WHERE is_active = 1'} ORDER BY sort_order, name`);
  return rows.map(toCategory);
}

export async function findCategory(db: Queryable, id: number): Promise<Category | undefined> {
  const [rows] = await db.execute<RowDataPacket[]>(`${CATEGORIES} WHERE id = ?`, [id]);
  return rows[0] ? toCategory(rows[0]) : undefined;
}

export async function insertCategory(db: Queryable, category: Pick<Category, 'parentId' | 'slug' | 'name' | 'sortOrder'>): Promise<number> {
  const [result] = await db.execute<ResultSetHeader>('INSERT INTO medicine_categories (parent_id, slug, name, sort_order) VALUES (?, ?, ?, ?)', [
    category.parentId,
    category.slug,
    category.name,
    category.sortOrder,
  ]);
  return result.insertId;
}

/** The slug never changes, because links and saved filters use it. */
export async function updateCategory(db: Queryable, { id, name, sortOrder, isActive }: Category): Promise<void> {
  await db.execute('UPDATE medicine_categories SET name = ?, sort_order = ?, is_active = ? WHERE id = ?', [name, sortOrder, isActive ? 1 : 0, id]);
}

/** Medicines in each category that customers could find. */
export async function countMedicines(db: Queryable): Promise<Map<number, number>> {
  const [rows] = await db.query<RowDataPacket[]>("SELECT category_id, COUNT(*) AS n FROM medicines WHERE status = 'active' GROUP BY category_id");
  return new Map(rows.map((row) => [row.category_id as number, row.n as number]));
}
