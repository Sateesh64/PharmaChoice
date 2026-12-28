import { z } from 'zod';
import { authPolicy } from '../config/authPolicy.js';
import { contact, email, fullName, id, phone } from './common.js';

const { minLength, maxBytes } = authPolicy.password;
export const newPassword = z
  .string()
  .min(minLength, `Use at least ${minLength} characters`)
  .refine((value) => Buffer.byteLength(value) <= maxBytes, `Use at most ${maxBytes} characters`) // bcrypt ignores the rest
  .refine((value) => new Set(value).size >= 5 && !/password|qwerty|12345|pharmachoice/i.test(value), 'This is too easy to guess');

export const registerBody = z
  .strictObject({
    fullName,
    phone,
    email,
    password: newPassword.optional(),
    role: z.enum(['customer', 'pharmacy', 'rider']), // an administrator can never be created here
    acceptedPrivacyVersion: z.literal(authPolicy.privacyVersion, 'Reload the page and accept the current privacy notice'),
  })
  .refine((value) => !value.password || !value.password.toLowerCase().includes(value.email), {
    path: ['password'],
    message: 'Do not use your email as your password',
  });

export const codeRequestBody = z.strictObject({ destination: contact, purpose: z.enum(['login', 'reset_password']) });
export const codeVerifyBody = z.strictObject({ challengeId: id, code: z.string().regex(/^\d{6}$/, 'Enter the 6 digits') });
export const loginBody = z.strictObject({ identifier: contact, password: z.string().min(1, 'Enter your password').max(200) });
export const passwordResetBody = z.strictObject({ resetToken: z.string().min(1).max(1000), newPassword });
export const passwordChangeBody = z.strictObject({ currentPassword: z.string().max(200).optional(), newPassword });
export const sessionParams = z.strictObject({ sessionId: id });

export type RegisterBody = z.infer<typeof registerBody>;
export type CodeRequestBody = z.infer<typeof codeRequestBody>;
export type CodeVerifyBody = z.infer<typeof codeVerifyBody>;
export type LoginBody = z.infer<typeof loginBody>;
export type PasswordResetBody = z.infer<typeof passwordResetBody>;
export type PasswordChangeBody = z.infer<typeof passwordChangeBody>;
