import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { liveServer, socket } from './testing/liveServer';
import { calls, failure, handlers, ok, open, press, session, type } from './testing/network';
import type { Role } from './types/auth';

const page = (data: unknown, nextCursor: string | null = null) => ({ status: 200, data: { ...ok(data), meta: { requestId: 'req_1', nextCursor } } });
const order = {
  id: 'ORDER', requestNumber: 'PC-261222-ABCDE', selectionMode: 'pharmacy', status: 'rider_to_customer', statusLabel: 'On the way', createdAt: '2026-12-22T10:00:00Z', items: [],
  delivery: { address: 'Road 12, Hyderabad', contactName: 'Asha', contactPhone: '+919000000001' }, pharmacy: { name: 'Demo Pharmacy' },
  prescriptions: [], timeline: [], canCancel: false, canAddPrescription: false, canChangePharmacy: false, reviews: [], canReview: [],
};
const at = { latitude: 17.4, longitude: 78.4 };
const tracking = { rider: { name: 'Ravi', vehicleType: 'motorcycle' }, pharmacy: { name: 'Demo Pharmacy', ...at }, destination: at, headingTo: 'customer' };
const note = (id: string, title: string, more: object = {}) => ({ id, type: 'order.paid', title, body: 'Words', createdAt: '2026-12-22T10:00:00Z', ...more });
const message = (id: string, body: string, more: object = {}) => ({ id, isMine: false, senderRole: 'pharmacy', body, createdAt: '2026-12-22T10:00:00Z', ...more });
const chat = (messages: object[], more: object = {}) => ({ partner: { name: 'Demo Pharmacy', role: 'pharmacy' }, canWrite: true, unread: 0, messages, ...more });
const count = (key: string) => calls.filter((call) => call === key).length;
const signInAs = (role: Role) => {
  handlers['POST /auth/refresh'] = () => ({ status: 200, data: ok(session(role)) });
};
const PHARMACY_CHAT = '/requests/ORDER/messages/customer_pharmacy';

beforeEach(() => {
  signInAs('customer');
  handlers['GET /notifications/count'] = () => ({ status: 200, data: ok({ unread: 0 }) });
  handlers['GET /notifications'] = () => page([]);
  handlers['GET /customer/requests'] = () => page([]);
  handlers['GET /customer/requests/ORDER'] = () => ({ status: 200, data: ok(order) });
  handlers['GET /customer/requests/ORDER/tracking'] = () => ({ status: 200, data: ok(tracking) });
  handlers[`GET ${PHARMACY_CHAT}`] = () => page(chat([]));
  handlers['GET /requests/ORDER/messages/customer_rider'] = () => page({ canWrite: false, unread: 0, messages: [] });
});

describe('the live connection', () => {
  it('opens after sign-in with the token, and loads the order again when it changed', async () => {
    open('/customer/requests/ORDER', true);
    await screen.findByText('On the way');
    expect(socket().token).toBe('token-1');
    await liveServer.accept();
    handlers['GET /customer/requests/ORDER'] = () => ({ status: 200, data: ok({ ...order, status: 'delivered', statusLabel: 'Delivered' }) });
    await liveServer.send('changed', { topic: 'order', id: 'OTHER' });
    expect(count('GET /customer/requests/ORDER')).toBe(1); // another order is no reason to ask
    await liveServer.send('changed', { topic: 'order', id: 'ORDER' });
    expect(await screen.findByText('Delivered')).toBeInTheDocument();
  });

  it('gets a new token when the server ends the connection, and catches up', async () => {
    open('/customer/requests/ORDER', true);
    await screen.findByText('On the way');
    await liveServer.accept();
    handlers['POST /auth/refresh'] = () => ({ status: 200, data: ok(session('customer', 'token-2')) });
    await liveServer.hangUp();
    await waitFor(() => expect(socket().token).toBe('token-2'), { timeout: 3000 });
    const before = count('GET /customer/requests/ORDER');
    await liveServer.accept();
    await waitFor(() => expect(count('GET /customer/requests/ORDER')).toBe(before + 1));
  });

  it('signs out at once when the sign-in was closed elsewhere', async () => {
    open('/customer/requests/ORDER', true);
    await screen.findByText('On the way');
    await liveServer.accept();
    handlers['POST /auth/refresh'] = () => failure(401, 'SESSION_REVOKED');
    await liveServer.hangUp();
    expect(await screen.findByRole('heading', { name: 'Sign in' }, { timeout: 3000 })).toBeInTheDocument();
    expect(socket().isClosedByPage).toBe(true);
  });

  it('moves the rider without asking the API again', async () => {
    open('/customer/requests/ORDER', true);
    expect(await screen.findByText('We have no position of Ravi yet.')).toBeInTheDocument();
    await liveServer.accept();
    const asked = count('GET /customer/requests/ORDER/tracking');
    await liveServer.send('position', { requestId: 'ORDER', latitude: 17.41, longitude: 78.4, recordedAt: '2026-12-22T10:05:00Z', etaMinutes: 4 });
    expect(await screen.findByText(/About 1\.1 km from you, roughly 4 min/)).toBeInTheDocument();
    expect(count('GET /customer/requests/ORDER/tracking')).toBe(asked);
  });
});

describe('notifications', () => {
  it('shows a new one at once with a link, and counts it', async () => {
    open('/customer/account', true);
    await screen.findByRole('link', { name: 'Notifications' });
    await liveServer.accept();
    handlers['GET /notifications/count'] = () => ({ status: 200, data: ok({ unread: 1 }) });
    await liveServer.send('notification', { type: 'order.paid', title: 'Payment received', body: 'Words', link: '/customer/requests/ORDER' });
    expect(await screen.findByRole('link', { name: 'Notifications, 1 new' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('link', { name: 'Payment received' }));
    expect(await screen.findByRole('heading', { name: 'PC-261222-ABCDE' })).toBeInTheDocument();
  });

  it('opens what a notification is about and marks it as read', async () => {
    let read: unknown;
    handlers['GET /notifications'] = () => page([note('N1', 'Your quotation is ready', { link: '/customer/requests/ORDER' }), note('N2', 'Older', { readAt: '2026-12-22T11:00:00Z' })]);
    handlers['POST /notifications/read'] = (config) => {
      read = JSON.parse(config.data as string);
      return { status: 200, data: ok({ unread: 0 }) };
    };
    open('/customer/notifications', true);
    expect(await screen.findAllByText('New')).toHaveLength(1);
    press('Mark all as read');
    await waitFor(() => expect(read).toEqual({ all: true }));
    press('Open: Your quotation is ready');
    expect(await screen.findByRole('heading', { name: 'PC-261222-ABCDE' })).toBeInTheDocument();
    expect(read).toEqual({ ids: ['N1'] });
  });
});

describe('chat', () => {
  it('shows older messages, sends once after a lost answer, and shows when it was read', async () => {
    const ids: unknown[] = [];
    let messages = [message('M3', 'We have it')];
    handlers[`GET ${PHARMACY_CHAT}`] = (config) =>
      (config.params as { cursor?: string }).cursor === 'M3' ? page(chat([message('M1', 'Do you have it?', { isMine: true, senderRole: 'customer' })])) : page(chat(messages), 'M3');
    handlers[`POST ${PHARMACY_CHAT}`] = (config) => {
      const body = JSON.parse(config.data as string) as { clientMessageId: string; body: string };
      ids.push(body.clientMessageId);
      if (ids.length === 1) return failure(500, 'INTERNAL_ERROR', 'Something went wrong');
      messages = [...messages, message('M4', body.body, { isMine: true, senderRole: 'customer' })];
      return { status: 201, data: ok(messages.at(-1)) };
    };
    open('/customer/requests/ORDER?chat=customer_pharmacy', true);
    const list = await screen.findByRole('list', { name: 'Messages' });
    press('Older messages');
    expect(await within(list).findByText('Do you have it?')).toBeInTheDocument();
    expect(within(list).getAllByRole('listitem').map((item) => item.textContent)[0]).toContain('Do you have it?');
    type('Your message', 'Great, thank you');
    press('Send');
    expect(await screen.findByText('Something went wrong')).toBeInTheDocument();
    press('Send');
    expect(await within(list).findByText('Great, thank you')).toBeInTheDocument();
    expect(ids[1]).toBe(ids[0]);
    expect(screen.getByLabelText('Your message')).toHaveValue('');
    messages = messages.map((sent) => (sent.id === 'M4' ? { ...sent, readAt: '2026-12-22T10:01:00Z' } : sent));
    await liveServer.send('chat_read', { requestId: 'ORDER', channel: 'customer_pharmacy' });
    expect(await within(list).findByText(/, read$/)).toBeInTheDocument();
  });

  it('says how much is new, and marks it as read only when the chat opens', async () => {
    let unread = 1;
    handlers[`GET ${PHARMACY_CHAT}`] = () => page(chat([message('M1', 'We have it')], { unread }));
    handlers[`POST ${PHARMACY_CHAT}/read`] = () => {
      unread = 0;
      return { status: 200, data: ok({ read: true }) };
    };
    open('/customer/requests/ORDER', true);
    const button = await screen.findByRole('button', { name: /Message the pharmacy/ });
    expect(button).toHaveTextContent('1 new');
    expect(calls).not.toContain(`POST ${PHARMACY_CHAT}/read`);
    expect(screen.queryByRole('button', { name: /your rider/ })).not.toBeInTheDocument(); // no rider holds the order
    fireEvent.click(button);
    expect(await screen.findByText('We have it')).toBeInTheDocument();
    await waitFor(() => expect(button).not.toHaveTextContent('new'));
    // The open chat already shows the message, so there is no second notice.
    await liveServer.send('notification', { type: 'chat.customer_pharmacy', title: 'Demo Pharmacy wrote to you', body: 'Words', link: '/customer/requests/ORDER?chat=customer_pharmacy' });
    expect(screen.queryByText('Demo Pharmacy wrote to you')).not.toBeInTheDocument();
  });

  it('can be read but not used after the order ended', async () => {
    handlers[`GET ${PHARMACY_CHAT}`] = () => page(chat([message('M1', 'We have it')], { canWrite: false }));
    open('/customer/requests/ORDER?chat=customer_pharmacy', true);
    expect(await screen.findByText(/You cannot write here any more/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Send' })).not.toBeInTheDocument();
  });
});

describe('messages on this device', () => {
  const postMessage = vi.fn<(message: unknown) => void>();
  beforeEach(() => {
    postMessage.mockReset();
    const worker = { active: { postMessage } };
    vi.stubGlobal('PushManager', class {});
    vi.stubGlobal('Notification', { permission: 'default', requestPermission: vi.fn(async () => Object.assign(Notification, { permission: 'granted' }).permission) });
    Object.defineProperty(navigator, 'serviceWorker', {
      configurable: true,
      value: { register: async () => worker, ready: Promise.resolve(worker), addEventListener: () => undefined, removeEventListener: () => undefined },
    });
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    Reflect.deleteProperty(navigator, 'serviceWorker');
  });

  it('asks only after a press, says that it is a test, and shows test messages in a hidden tab', async () => {
    let token = '';
    handlers['PUT /me/push-token'] = (config) => {
      ({ token } = JSON.parse(config.data as string) as { token: string });
      return { status: 200, data: ok({ isTest: true }) };
    };
    open('/customer/notifications', true);
    fireEvent.click(await screen.findByRole('button', { name: 'Turn on' }));
    expect(await screen.findByText(/Test mode: no real push service is connected/)).toBeInTheDocument();
    expect(token).toMatch(/^test-[\w-]{36}$/);
    await liveServer.accept();
    vi.spyOn(document, 'hidden', 'get').mockReturnValue(true);
    await liveServer.send('notification', { type: 'order.paid', title: 'Payment received', body: 'Words', link: '/customer/requests/ORDER' });
    await waitFor(() =>
      expect(postMessage).toHaveBeenCalledWith({ testPush: { notification: { title: '[Test] Payment received', body: 'Words' }, data: { link: '/customer/requests/ORDER' } } }),
    );
  });

  it('explains a refusal and stores nothing', async () => {
    vi.mocked(Notification.requestPermission).mockResolvedValue('denied');
    open('/customer/notifications', true);
    fireEvent.click(await screen.findByRole('button', { name: 'Turn on' }));
    expect(await screen.findByText(/Your browser blocks notifications from this website/)).toBeInTheDocument();
    expect(calls).not.toContain('PUT /me/push-token');
  });
});

it('sends an announcement only after a second look', async () => {
  signInAs('admin');
  let body: unknown;
  handlers['GET /admin/notifications'] = () => page([]);
  handlers['POST /admin/notifications'] = (config) => {
    body = JSON.parse(config.data as string);
    return { status: 201, data: ok({ id: 'A1', ...(body as object), createdBy: 'Asha Rao', createdAt: '2026-12-22T10:00:00Z' }) };
  };
  open('/admin/announcements', true);
  await screen.findByText('No announcement was sent yet.');
  press('Check and send');
  expect(await screen.findByText('Enter a title')).toBeInTheDocument();
  type('Who gets it', 'riders');
  type('Title', 'Rain tonight');
  type('Message', 'Please ride carefully.');
  press('Check and send');
  expect(await screen.findByRole('heading', { name: 'Send this to all riders?' })).toBeInTheDocument();
  expect(body).toBeUndefined();
  await act(async () => press('Send now'));
  expect(await screen.findByText('The announcement is on its way')).toBeInTheDocument();
  expect(body).toEqual({ audience: 'riders', title: 'Rain tonight', body: 'Please ride carefully.' });
});
