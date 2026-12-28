import { z } from 'zod';
import { adminReports } from '../services/report.service.js';
import { orderGroups } from '../repositories/monitor.repository.js';
import { statusLabels, type RequestStatus } from '../types/request.js';
import { email, fullName, id, offsetCursor, optionalText, phone, requiredText } from './common.js';
import { newPassword } from './auth.validator.js';
import { isoDate, medicineName } from './pharmacy.validator.js';

const limit = z.coerce.number().int().min(1).max(50).default(20);
const q = z.string().trim().max(80).optional();
const range = { from: isoDate.optional(), to: isoDate.optional() };
const reason = requiredText(200, 'Enter a reason');
const names = <T extends object>(record: T) => Object.keys(record) as [keyof T & string, ...(keyof T & string)[]];

export const overviewQuery = z.strictObject(range);

// ---------------------------------------------------------------- People

export const peopleQuery = z.strictObject({ q, status: z.enum(['pending', 'active', 'suspended', 'deleted']).optional(), cursor: offsetCursor, limit });
export const userParams = z.strictObject({ userId: id });
export const userStatusBody = z.strictObject({ status: z.enum(['active', 'suspended']), reason });
export const inviteBody = z.strictObject({ fullName, email, phone, currentPassword: z.string().min(1, 'Enter your password').max(200) });
export const acceptInviteBody = z.strictObject({ token: z.string().min(1).max(1000), newPassword });
export const documentQuery = z.strictObject({ owner: z.enum(['pharmacy', 'rider']).optional(), cursor: offsetCursor, limit });

// ---------------------------------------------------------------- Orders

export const orderQuery = z.strictObject({
  q,
  group: z.enum(orderGroups).optional(),
  status: z.enum(names(statusLabels) as [RequestStatus, ...RequestStatus[]]).optional(),
  ...range,
  cursor: id.optional(),
  limit,
});
export const orderParams = z.strictObject({ requestId: id });
export const reasonBody = z.strictObject({ reason });

// ---------------------------------------------------------------- Catalogue

const rules = {
  description: optionalText(1000),
  drugSchedule: z.enum(['none', 'G', 'H', 'H1', 'X', 'narcotic']),
  prescriptionRule: z.enum(['not_required', 'required', 'prohibited']),
};
const categoryId = z.number().int().min(1);
const imageFileId = id.nullable().optional();
const medicine = z.strictObject({ categoryId, ...medicineName, ...rules, imageFileId });
export const medicineBody = medicine;
export const medicineEditBody = medicine.partial().extend({ status: z.enum(['active', 'archived']).optional() });

const categoryName = requiredText(80, 'Enter a name');
const sortOrder = z.number().int().min(0).max(9999);
export const categoryBody = z.strictObject({ name: categoryName, parentId: categoryId.nullable().default(null), sortOrder: sortOrder.default(100) });
export const categoryEditBody = z.strictObject({ name: categoryName.optional(), sortOrder: sortOrder.optional(), isActive: z.boolean().optional() });
export const categoryParams = z.strictObject({ categoryId: z.string().regex(/^[1-9]\d{0,8}$/, 'Is not valid') });

// ---------------------------------------------------------------- Reports, settings and the log

const reportQuery = { ...range, groupBy: z.enum(['day', 'week', 'month']).default('day'), format: z.enum(['json', 'csv']).default('json') };
export const adminReportParams = z.strictObject({ report: z.enum(names(adminReports)) });
export const pharmacyReportParams = z.strictObject({ report: z.enum(['orders', 'revenue', 'sales', 'rejections']) });
export const reportOptions = z.strictObject(reportQuery);

export const settingParams = z.strictObject({ key: z.string().regex(/^[a-z_]+\.[a-z_]+$/, 'Is not valid').max(100) });
/** settings.service.ts checks the value against the limits of that setting. */
export const settingBody = z.strictObject({
  value: z.union([z.number(), z.boolean(), z.string().max(100), z.array(z.number()).max(10)]),
  reason,
});

export const auditEntities = [
  'request', 'prescription', 'payment', 'refund', 'settlement', 'payout_account', 'commission_rule', 'delivery_fee_rule',
  'pharmacy', 'pharmacy_document', 'rider', 'rider_document', 'user', 'medicine', 'category', 'complaint', 'review', 'setting', 'file', 'announcement',
] as const;
export const auditQuery = z.strictObject({
  actorId: id.optional(),
  entity: z.enum(auditEntities).optional(),
  ...range,
  cursor: z.coerce.number().int().min(1).optional(),
  limit,
});
