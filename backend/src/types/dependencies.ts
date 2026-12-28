import type { Redis } from 'ioredis';
import type { Pool, PoolConnection } from 'mysql2/promise';
import type { EmailProvider } from '../services/integrations/email/interface.js';
import type { PaymentGateway } from '../services/integrations/payment/interface.js';
import type { PushProvider } from '../services/integrations/push/interface.js';
import type { SmsProvider } from '../services/integrations/sms/interface.js';
import type { StorageProvider } from '../services/integrations/storage/interface.js';
import type { LiveGateway } from '../sockets/interface.js';

/** Long-lived connections, created once in server.ts and passed down, so tests can supply their own. */
export interface Dependencies {
  db: Pool;
  redis: Redis;
  sms: SmsProvider;
  email: EmailProvider;
  push: PushProvider;
  storage: StorageProvider;
  payments: PaymentGateway;
  /** Speaks to open pages. */
  live: LiveGateway;
}

/** Repositories accept either, so the same query can run alone or inside a transaction. */
export type Queryable = Pool | PoolConnection;
