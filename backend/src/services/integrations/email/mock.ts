import { logger } from '../../../config/logger.js';
import type { EmailProvider } from './interface.js';

/** SIMULATED. Sends nothing and writes the message in the API log.. */
export const mockEmail: EmailProvider = {
  isTest: true,
  async send({ to, subject, text }) {
    logger.warn(`TEST MODE, no email was sent. To ${to}: ${subject}. ${text}`);
  },
};
