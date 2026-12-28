import { ApiError } from './apiClient';
import { removePushToken, savePushToken } from './live.service';

/** Remembers that this person wants push messages in this browser. Removed at sign-out, so the next person is asked again. */
const WANTED = 'pharmachoice.push';
const TEST_BROWSER = 'pharmachoice.testBrowser';
const REGISTER_SECONDS = 20;

const { VITE_FIREBASE_API_KEY, VITE_FIREBASE_PROJECT_ID, VITE_FIREBASE_SENDER_ID, VITE_FIREBASE_APP_ID, VITE_FIREBASE_VAPID_KEY } = import.meta.env;
const isConfigured = Boolean(VITE_FIREBASE_API_KEY && VITE_FIREBASE_PROJECT_ID && VITE_FIREBASE_SENDER_ID && VITE_FIREBASE_APP_ID && VITE_FIREBASE_VAPID_KEY);

export type PushSupport = 'yes' | 'install_first' | 'no';

/** An iPhone shows push messages only for a website on its Home Screen. */
export function pushSupport(): PushSupport {
  if ('Notification' in window && 'serviceWorker' in navigator && 'PushManager' in window) return 'yes';
  return /iPhone|iPad/.test(navigator.userAgent) ? 'install_first' : 'no';
}
export const isPushOn = () => pushSupport() === 'yes' && Notification.permission === 'granted' && localStorage.getItem(WANTED) !== null;
export const isPushBlocked = () => pushSupport() === 'yes' && Notification.permission === 'denied';
export const isPushTest = () => localStorage.getItem(WANTED) === 'test';
export const forgetPush = () => localStorage.removeItem(WANTED);

const getWorker = async () => {
  await navigator.serviceWorker.register('/notifications-sw.js');
  return navigator.serviceWorker.ready;
};

/** Asks Firebase for the ID of this browser. The library is downloaded only here. */
async function getFirebaseId(): Promise<string> {
  const [{ initializeApp, getApps }, messaging] = await Promise.all([import('firebase/app'), import('firebase/messaging')]);
  const app =
    getApps()[0] ??
    initializeApp({ apiKey: VITE_FIREBASE_API_KEY, projectId: VITE_FIREBASE_PROJECT_ID, messagingSenderId: VITE_FIREBASE_SENDER_ID, appId: VITE_FIREBASE_APP_ID });
  const client = messaging.getMessaging(app);
  const worker = await getWorker();
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('Firebase did not answer')), REGISTER_SECONDS * 1000);
    const stop = messaging.onRegistered(client, (id) => {
      clearTimeout(timer);
      stop();
      resolve(id);
    });
    messaging.register(client, { vapidKey: VITE_FIREBASE_VAPID_KEY, serviceWorkerRegistration: worker }).catch(reject);
  });
}

/** Without a Firebase project there is no real ID. The API then works in test mode and sends nothing. */
async function getTestId(): Promise<string> {
  await getWorker();
  const id = localStorage.getItem(TEST_BROWSER) ?? `test-${crypto.randomUUID()}`;
  localStorage.setItem(TEST_BROWSER, id);
  return id;
}

/** Tells the API about this browser. Needed after every sign-in, because push messages stop when a sign-in ends. */
export async function registerPush(): Promise<void> {
  const { isTest } = await savePushToken(await (isConfigured ? getFirebaseId() : getTestId()));
  if (!isTest && !isConfigured) {
    await removePushToken();
    throw new ApiError('Push messages are not set up on this website yet', { code: 'PUSH_NOT_SET_UP' });
  }
  localStorage.setItem(WANTED, isTest ? 'test' : 'on');
}

/** Must follow a press of a button, or browsers refuse to ask. */
export async function turnPushOn(): Promise<void> {
  if ((await Notification.requestPermission()) !== 'granted') {
    throw new ApiError('Your browser blocks notifications from this website. Allow them in the settings of your browser, then try again', { code: 'PUSH_BLOCKED' });
  }
  await registerPush().catch((error: unknown) => {
    if (error instanceof Error && !('code' in error)) throw new ApiError('Push messages could not be turned on. Please try again', { code: 'PUSH_FAILED' });
    throw error;
  });
}

export async function turnPushOff(): Promise<void> {
  await removePushToken();
  forgetPush();
}

/** SIMULATED push: only while a page of the website is open. It shows how a message looks on this device, and says that it is a test. */
export async function showTestPush({ title, body, link }: { title: string; body: string; link: string | null }): Promise<void> {
  const worker = await getWorker();
  worker.active?.postMessage({ testPush: { notification: { title: `[Test] ${title}`, body }, data: { link: link ?? '/' } } });
}
