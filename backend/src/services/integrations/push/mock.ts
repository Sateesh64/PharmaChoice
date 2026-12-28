import { logger } from '../../../config/logger.js';
import type { PushProvider } from './interface.js';

/** SIMULATED. Sends nothing and writes the message in the API log. */
export const mockPush: PushProvider = {
  isTest: true,
  async send({ title, body, link }) {
    logger.warn(`TEST MODE, no push message was sent. ${title}: ${body} (${link})`);
    return 'sent';
  },
};
