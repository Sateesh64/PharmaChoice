import jwt from 'jsonwebtoken';
import type { PushMessage, PushProvider } from './interface.js';

export interface FcmSettings {
  projectId: string;
  /** From the service account file of the Firebase project. */
  clientEmail: string;
  privateKey: string;
  /** Tests answer instead of Google. */
  request?: typeof fetch;
}

const TOKEN_URL = 'https://oauth2.googleapis.com/token';
const SCOPE = 'https://www.googleapis.com/auth/firebase.messaging';
const TIMEOUT_MS = 10_000;

/** Firebase Cloud Messaging, HTTP v1. It needs a short-lived access token, which the service account signs for. */
export function createFcm({ projectId, clientEmail, privateKey, request = fetch }: FcmSettings): PushProvider {
  let access: { token: string; until: number } | undefined;

  const getAccess = async (): Promise<string> => {
    if (access && access.until > Date.now()) return access.token;
    const assertion = jwt.sign({ scope: SCOPE }, privateKey, { algorithm: 'RS256', issuer: clientEmail, audience: TOKEN_URL, expiresIn: 3600 });
    const response = await request(TOKEN_URL, {
      method: 'POST',
      body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion }),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if (!response.ok) throw new Error(`Google refused the service account (${response.status}). Check FCM_CLIENT_EMAIL and FCM_PRIVATE_KEY`);
    const { access_token: token, expires_in: seconds } = (await response.json()) as { access_token: string; expires_in: number };
    access = { token, until: Date.now() + (seconds - 60) * 1000 };
    return token;
  };

  const post = async ({ token, title, body, link, seconds }: PushMessage) =>
    request(`https://fcm.googleapis.com/v1/projects/${projectId}/messages:send`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${await getAccess()}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        message: {
          fid: token,
          notification: { title, body },
          webpush: {
            headers: { TTL: String(seconds), Urgency: 'high' },
            // Firebase accepts only https here. The page's own service worker reads the address from "data".
            ...(link.startsWith('https://') ? { fcm_options: { link } } : {}),
          },
          data: { link },
        },
      }),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });

  return {
    isTest: false,
    async send(message) {
      const response = await post(message);
      if (response.ok) return 'sent';
      const text = await response.text();
      if (response.status === 404 && text.includes('UNREGISTERED')) return 'gone';
      if (response.status === 401) access = undefined;
      throw new Error(`Firebase answered ${response.status}`); // its text can hold the token, so it is not logged
    },
  };
}
