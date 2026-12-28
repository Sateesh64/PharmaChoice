import { env } from '../config/env.js';
import { isDemoEmail } from '../config/showcase.js';
import { AppError } from '../utils/errors.js';

/** On the public showcase, everybody shares the demo accounts. A change that would lock out the next visitor is refused. */
export function protectDemoAccount(email: string | null | undefined): void {
  if (env.SHOWCASE_MODE && isDemoEmail(email)) {
    throw new AppError(403, 'SHOWCASE_ONLY', 'This is switched off for the shared demo accounts of the showcase. Create your own account to try it');
  }
}

/** Visitors share accounts, so one must not see the network address of another. */
export const visibleIp = (ip: string | null): string | null => (env.SHOWCASE_MODE ? null : ip);
