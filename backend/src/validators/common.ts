import { z } from 'zod';
import { normalizeEmail, normalizePhone, parseContact } from '../utils/contact.js';

/** Turns text into its standard form, or reports the message. */
const converted = <T>(convert: (value: string) => T | undefined, message: string) =>
  z.string().max(200).transform((value, context) => {
    const result = convert(value);
    if (result === undefined) {
      context.addIssue({ code: 'custom', message });
      return z.NEVER;
    }
    return result;
  });

export const phone = converted(normalizePhone, 'Enter a 10-digit Indian mobile number');
export const email = converted(normalizeEmail, 'Enter a valid email address');
export const contact = converted(parseContact, 'Enter a mobile number or an email address');
export const id = z.string().regex(/^[0-9A-HJKMNP-TV-Z]{26}$/, 'Is not valid');
export const fullName = z.string().trim().min(2, 'Enter your full name').max(120);

/** Text a person may leave empty. Empty text is saved as "nothing". */
export const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max, `Use at most ${max} characters`)
    .nullish()
    .transform((value) => value || null);
export const requiredText = (max: number, message: string) => z.string().trim().min(1, message).max(max, `Use at most ${max} characters`);
/** Position of the next page in a sorted list. */
export const offsetCursor = z.coerce.number().int().min(0).max(1000).default(0);
