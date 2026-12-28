import { z } from 'zod';
import { allowedMimeTypes, filePolicy } from '../config/filePolicy.js';
import { fullName, id, offsetCursor, optionalText, phone, requiredText } from './common.js';

const addressFields = z.strictObject({
  label: z.enum(['home', 'office', 'other']),
  contactName: fullName,
  contactPhone: phone,
  line1: requiredText(200, 'Enter the house number and street'),
  line2: optionalText(200),
  landmark: optionalText(120),
  city: requiredText(80, 'Enter the city'),
  district: requiredText(80, 'Choose the district'),
  state: requiredText(80, 'Enter the state'),
  pincode: z.string().trim().regex(/^[1-9]\d{5}$/, 'Enter a 6-digit PIN code'),
  latitude: z.number().min(6, 'Choose a place in India').max(38, 'Choose a place in India'),
  longitude: z.number().min(68, 'Choose a place in India').max(98, 'Choose a place in India'),
});

export const addressBody = addressFields.extend({ isDefault: z.boolean().default(false) });
/** Empty text clears the field. A field that was not sent stays as it is. */
const clearable = (max: number) =>
  z
    .string()
    .trim()
    .max(max, `Use at most ${max} characters`)
    .transform((value) => value || null)
    .optional();
export const addressEditBody = addressFields
  .partial()
  .extend({ line2: clearable(200), landmark: clearable(120), isDefault: z.boolean().optional() })
  .refine((value) => (value.latitude === undefined) === (value.longitude === undefined), 'Send latitude and longitude together');
export const addressParams = z.strictObject({ addressId: id });

export const uploadBody = z.strictObject({
  purpose: z.enum(filePolicy.purposes),
  mimeType: z.enum(allowedMimeTypes, 'Use a JPG, PNG or PDF'),
  sizeBytes: z.number().int().min(1).max(filePolicy.maxBytes, 'The file is larger than 10 MB'),
});
export const fileParams = z.strictObject({ fileId: id });

const searchText = z.string().trim().max(80);
export const medicineQuery = z.strictObject({
  q: searchText.optional(),
  category: z.string().max(80).optional(),
  form: z.string().max(60).optional(),
  cursor: offsetCursor,
  limit: z.coerce.number().int().min(1).max(50).default(20),
});
export const suggestionQuery = z.strictObject({ q: searchText.min(2, 'Type at least 2 letters') });
export const medicineParams = z.strictObject({ medicineId: id });

export const pharmacyQuery = z.strictObject({
  addressId: id,
  q: searchText.optional(),
  medicineIds: z
    .string()
    .max(600)
    .optional()
    .transform((value) => (value ? value.split(',') : []))
    .pipe(z.array(id).max(20)),
  cursor: offsetCursor,
});

export type AddressBody = z.infer<typeof addressBody>;
export type AddressEditBody = z.infer<typeof addressEditBody>;
export type UploadBody = z.infer<typeof uploadBody>;
export type MedicineQuery = z.infer<typeof medicineQuery>;
export type PharmacyQuery = z.infer<typeof pharmacyQuery>;
