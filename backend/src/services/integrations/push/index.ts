import { env } from '../../../config/env.js';
import { createFcm } from './fcm.js';
import type { PushProvider } from './interface.js';
import { mockPush } from './mock.js';

export const createPush = (): PushProvider =>
  env.PUSH_PROVIDER === 'mock' ? mockPush : createFcm({ projectId: env.FCM_PROJECT_ID, clientEmail: env.FCM_CLIENT_EMAIL, privateKey: env.FCM_PRIVATE_KEY });
