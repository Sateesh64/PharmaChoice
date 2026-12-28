import { z } from 'zod';
import { riderPolicy } from '../config/riderPolicy.js';
import { scanResults } from '../repositories/qr.repository.js';
import { indianDate } from '../utils/openingHours.js';
import { id, optionalText, requiredText } from './common.js';
import { isoDate } from './pharmacy.validator.js';

const reason = requiredText(200, 'Enter a reason');
const limit = z.coerce.number().int().min(1).max(50).default(20);
const last4 = z
  .string()
  .trim()
  .toUpperCase()
  .regex(/^[A-Z0-9]{4}$/, 'Enter only the last 4 characters')
  .nullish()
  .transform((value) => value || null);
const futureDate = (message: string) =>
  isoDate
    .refine((value) => value >= indianDate(), message)
    .nullish()
    .transform((value) => value ?? null);
const place = {
  latitude: z.number().min(-90).max(90),
  longitude: z.number().min(-180).max(180),
};

// ---------------------------------------------------------------- Registration

const needsPlate = (type: string) => type === 'motorcycle' || type === 'scooter';

/** Bicycles have no number and no licence. Electric vehicles have them only if they are fast enough to be registered. */
export const profileBody = z
  .strictObject({
    areaName: requiredText(80, 'Choose the area where you will deliver'),
    address: requiredText(500, 'Enter your address'),
    vehicleType: z.enum(riderPolicy.vehicleTypes),
    vehicleNumber: optionalText(20)
      .transform((value) => value?.toUpperCase().replace(/[\s-]/g, '') || null)
      .refine((value) => !value || /^([A-Z]{2}\d{1,2}[A-Z]{0,3}\d{4}|\d{2}BH\d{4}[A-Z]{1,2})$/.test(value), 'Enter a number such as TS09AB1234'),
    licenceLast4: last4,
    licenceExpiresOn: futureDate('This licence has expired'),
  })
  .superRefine((value, context) => {
    const problem = (path: string, message: string) => context.addIssue({ code: 'custom', path: [path], message });
    if (needsPlate(value.vehicleType) && !value.vehicleNumber) problem('vehicleNumber', 'Enter the number of your vehicle');
    if (!value.vehicleNumber) return;
    if (!value.licenceLast4) problem('licenceLast4', 'Enter the last 4 characters of your driving licence');
    if (!value.licenceExpiresOn) problem('licenceExpiresOn', 'Enter the date on which your licence expires');
  })
  // Details of a vehicle that the rider no longer uses are not kept.
  .transform((value) => (value.vehicleType === 'bicycle' || !value.vehicleNumber ? { ...value, vehicleNumber: null, licenceLast4: null, licenceExpiresOn: null } : value));

/** Only the last characters of an identity number are accepted, so the full one is never stored outside the document itself. */
export const documentBody = z.strictObject({
  documentType: z.enum(riderPolicy.documentTypes),
  fileId: id,
  numberLast4: last4,
  expiresOn: futureDate('This document has expired'),
});

// ---------------------------------------------------------------- Work

export const availabilityBody = z.discriminatedUnion('online', [z.strictObject({ online: z.literal(true), ...place }), z.strictObject({ online: z.literal(false) })]);
const point = z.strictObject({
  ...place,
  accuracyMeters: z
    .number()
    .min(0)
    .nullish()
    .transform((value) => (value === null || value === undefined ? null : Math.min(65_535, Math.round(value)))),
  recordedAt: z.iso.datetime({ offset: true, message: 'Enter a valid time' }).transform((value) => new Date(value)),
});
export const locationsBody = z.strictObject({ points: z.array(point).min(1).max(50) });
export const assignmentParams = z.strictObject({ assignmentId: id });
export const rejectBody = z.strictObject({ reason: optionalText(200) });
export const deliveriesQuery = z.strictObject({ status: z.enum(['active', 'completed', 'cancelled']).default('active'), cursor: id.optional(), limit });
export const placeBody = z.strictObject(place);
export const scanBody = z.strictObject({ qrToken: z.string().trim().min(1).max(500), ...place });
export const deliverBody = z
  .strictObject({ code: z.string().trim().regex(/^\d{6}$/, 'Enter the 6 digits'), latitude: place.latitude.optional(), longitude: place.longitude.optional() })
  .transform(({ code, latitude, longitude }) => ({ code, place: latitude === undefined || longitude === undefined ? null : { latitude, longitude } }));

// ---------------------------------------------------------------- Administrators

export const riderParams = z.strictObject({ riderId: id });
export const riderListQuery = z.strictObject({
  q: z.string().trim().max(80).optional(),
  status: z.enum(['draft', 'submitted', 'approved', 'rejected', 'suspended']).optional(),
  cursor: z.coerce.number().int().min(0).max(1000).default(0),
  limit,
});
export const capacityBody = z.strictObject({ maxActiveDeliveries: z.number().int().min(1).max(5) });
export const assignBody = z.strictObject({ riderId: id, reason });
export const completeBody = z.strictObject({ reason, proofFileId: id });
export const scanQuery = z.strictObject({
  result: z.enum(scanResults).optional(),
  pharmacyId: id.optional(),
  cursor: z.coerce.number().int().min(1).optional(),
  limit,
});
