import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { RowDataPacket } from 'mysql2/promise';
import { recordEvent } from '../../src/repositories/event.repository.js';
import { cleanUp } from '../../src/services/cleanup.service.js';
import { withTransaction } from '../../src/utils/transaction.js';
import { startApi } from '../helpers/api.js';
import { customerTools, homeAddress } from '../helpers/customer.js';
import { code, ok, orderTools, type Call, type Customer, type Rider, type Shop } from '../helpers/orders.js';

let api: Awaited<ReturnType<typeof startApi>>;
let tools: Awaited<ReturnType<typeof customerTools>>;
let orders: ReturnType<typeof orderTools>;
let asha: Customer;
let ravi: Customer;
let shop: Shop;
let rider: Rider;
let admin: Call & { userId: number };
let riderUserId: number;

beforeAll(async () => {
  api = await startApi();
  tools = await customerTools(api);
  orders = orderTools(api, tools);
  asha = await tools.newCustomer();
  ravi = await tools.newCustomer();
  shop = await orders.newShop();
  rider = await orders.newRider();
  riderUserId = (await api.one('SELECT user_id FROM riders WHERE id = ?', [rider.id]))!.user_id;
  const user = await api.addUser('admin');
  admin = { ...tools.as((await api.signIn(user)).token), userId: user.id };
}, 60_000);
beforeEach(async () => {
  await api.clearLimits();
  await api.tell();
  await api.sendWaiting();
  await api.db.query('DELETE FROM notifications');
  await api.db.query("UPDATE rider_assignments SET status = 'withdrawn' WHERE status = 'offered'");
  await api.db.query("UPDATE rider_assignments SET status = 'released' WHERE status = 'accepted'");
  api.spoken.length = 0;
  api.pushed.length = 0;
  api.inbox.length = 0;
  Object.assign(api.control, { failEmail: false, failPush: false });
});
afterAll(() => api.stop());

const inboxOf = async (call: Call) => ok(await call.get('/notifications?limit=50')) as { id: string; type: string; title: string; body: string; link?: string; readAt?: string }[];
const typesOf = async (call: Call) => (await inboxOf(call)).map(({ type }) => type).toReversed();
const toldTo = (userId: number, topic: string) => api.spoken.filter(({ to, name, message }) => name === 'changed' && message.topic === topic && to.users?.includes(userId));

describe('news about an order', () => {
  it('reaches each side with what concerns it, and never names a medicine, a code or a typed reason', async () => {
    const job = await orders.delivered(asha, shop, rider);
    await api.tell();
    expect(await typesOf(asha)).toEqual([
      'order.pharmacy_reserved',
      'order.quotation_pending_approval',
      'order.paid',
      'order.rider_assigned',
      'order.collected',
      'order.delivered',
    ]);
    expect(await typesOf(shop)).toEqual(['request.sent', 'order.payment_pending', 'order.paid', 'order.rider_assigned', 'order.rider_at_pharmacy', 'order.delivered']);
    expect(await typesOf(rider)).toEqual(['offer.sent', 'order.handed_over']);
    expect((await inboxOf(rider)).find(({ type }) => type === 'offer.sent')!.readAt).toBeDefined(); // an offer that was taken is no longer new
    expect(await inboxOf(ravi)).toEqual([]);

    const [rows] = await api.db.query<RowDataPacket[]>('SELECT title, body, link FROM notifications');
    const words = JSON.stringify(rows);
    expect(words).not.toMatch(/Demofen/i);
    expect(words).not.toContain(homeAddress.line1);
    expect(words).not.toMatch(/\b\d{6}\b(?!-)/); // no delivery code. The date in an order number is followed by a dash
    expect(JSON.stringify(api.spoken)).not.toMatch(/Demofen/i);
    expect((await inboxOf(asha))[0]!.link).toBe(`/customer/requests/${job.id}`);
    expect((await inboxOf(rider))[0]!.link).toBe(`/rider/deliveries/${job.delivery}`);
  });

  it('is told to nobody when the change was not saved', async () => {
    await expect(
      withTransaction(api.db, async (tx) => {
        await recordEvent(tx, { type: 'session.closed', userId: asha.user.id });
        throw new Error('stop');
      }),
    ).rejects.toThrow('stop');
    expect(await api.tell()).toEqual({ events: 0 });
  });

  it('is handled once when several servers look at the same time', async () => {
    await orders.requested(asha, shop);
    await Promise.all([api.tell(), api.tell(), api.tell()]);
    expect(await typesOf(shop)).toEqual(['request.sent']);
  });

  it('does not stop at an event that cannot be handled, and gives it up after three tries', async () => {
    await recordEvent(api.db, { type: 'order.changed', requestId: 999_999_999 });
    await orders.requested(asha, shop);
    await api.tell();
    expect(await typesOf(shop)).toEqual(['request.sent']);
    for (let round = 0; round < 3; round += 1) {
      await api.db.query("UPDATE app_events SET next_try_at = NOW(3) WHERE handled_at IS NULL AND next_try_at IS NOT NULL AND JSON_EXTRACT(data, '$.requestId') = 999999999");
      await api.tell();
    }
    const left = await api.one("SELECT tries, next_try_at FROM app_events WHERE JSON_EXTRACT(data, '$.requestId') = 999999999");
    expect(left).toEqual({ tries: 3, next_try_at: null });
    await api.db.query("DELETE FROM app_events WHERE JSON_EXTRACT(data, '$.requestId') = 999999999");
  });

  it('tells a pharmacy that lost a request, and not one that gave it back itself', async () => {
    const first = await orders.quoted(asha, shop);
    ok(await asha.send('post', `/customer/quotations/${first.quotationId}/reject`, { reason: 'Demofen is too expensive' }));
    const second = await orders.requested(asha, shop);
    const reservation = ok(await shop.send('post', `/pharmacy/requests/${second}/reserve`)).id;
    ok(await shop.send('post', `/pharmacy/reservations/${reservation}/release`, { reason: 'Out of Demofen' }));
    await api.tell();
    expect((await typesOf(shop)).filter((type) => type === 'reservation.ended')).toHaveLength(1);
    expect(JSON.stringify(await inboxOf(asha))).not.toMatch(/Demofen/);
    expect(toldTo(shop.owner.id, 'order').some(({ message }) => message.id === second)).toBe(true);
  });

  it('asks the other pharmacies to forget a request that one of them took', async () => {
    const other = await orders.newShop('Second Chemists');
    const items = [{ medicineName: 'Something', quantity: 1 }];
    const id = ok(await asha.order({ selectionMode: 'nearby', addressId: asha.addressId, items })).id as string;
    ok(await shop.send('post', `/pharmacy/requests/${id}/reserve`));
    await api.tell();
    expect(await typesOf(other)).toEqual(['request.sent', 'request.closed']);
    expect(await typesOf(shop)).toEqual(['request.sent']);
    ok(await asha.send('post', `/customer/requests/${id}/cancel`, { reason: 'Not needed' }));
    await api.db.query('UPDATE pharmacies SET is_accepting_requests = 0 WHERE id = ?', [other.id]);
  });
});

describe('the position of a rider', () => {
  const near = (step: number) => ({ latitude: 17.4255 + step / 100_000, longitude: 78.4505 });
  const send = (step: number) => rider.send('post', '/rider/locations', { points: [{ ...near(step), accuracyMeters: 10, recordedAt: new Date().toISOString() }] });

  it('goes to the customer and the pharmacy before collection, then only to the customer, and to administrators', async () => {
    const job = await orders.atPharmacy(asha, shop, rider);
    expect((await send(1)).status).toBe(200);
    const before = api.spoken.filter(({ name }) => name === 'position');
    expect(before).toHaveLength(1);
    expect(before[0]).toMatchObject({ to: { role: 'admin', users: [asha.user.id, shop.owner.id] }, message: { requestId: job.id } });
    expect(Object.keys(before[0]!.message).toSorted()).toEqual(['etaMinutes', 'latitude', 'longitude', 'recordedAt', 'requestId']);

    ok(await rider.send('post', `/rider/deliveries/${job.delivery}/release`, { reason: 'Flat tyre' }));
    api.spoken.length = 0;
    ok(await send(2));
    expect(api.spoken.filter(({ name }) => name === 'position')).toEqual([]); // no order, so nobody sees it

    await api.db.query("UPDATE rider_assignments SET status = 'withdrawn' WHERE status = 'offered'");
    const next = await orders.onTheWay(asha, shop, rider);
    api.spoken.length = 0;
    ok(await send(3));
    expect(api.spoken.find(({ name }) => name === 'position')).toMatchObject({ to: { users: [asha.user.id] }, message: { requestId: next.id } });
  });
});

describe('the inbox', () => {
  it('shows, counts and marks only the own notifications', async () => {
    await orders.requested(asha, shop);
    await orders.requested(ravi, shop);
    await api.tell();
    const [newest, older] = await inboxOf(shop);
    expect(ok(await shop.get('/notifications/count'))).toEqual({ unread: 2 });
    const page = await shop.get('/notifications?limit=1');
    expect(page.body.meta.nextCursor).toBe(newest!.id);
    expect(ok(await shop.get(`/notifications?limit=1&cursor=${newest!.id}`))[0].id).toBe(older!.id);

    ok(await asha.send('post', '/notifications/read', { ids: [Number(newest!.id)].map(String) }));
    expect(ok(await shop.get('/notifications/count')).unread).toBe(2); // another person's mark changes nothing
    expect(ok(await shop.send('post', '/notifications/read', { ids: [newest!.id] }))).toEqual({ unread: 1 });
    expect((ok(await shop.get('/notifications?unread=true')) as { id: string }[]).map(({ id }) => id)).toEqual([older!.id]);
    expect(ok(await shop.send('post', '/notifications/read', { all: true }))).toEqual({ unread: 0 });
    expect(code(await shop.send('post', '/notifications/read', {}))[0]).toBe(400);
    expect(code(await api.get('/notifications'))).toEqual([401, 'NOT_SIGNED_IN']);
  });
});

describe('push and email', () => {
  it('go only to browsers that are signed in, and to confirmed addresses', async () => {
    const user = await api.addUser('customer');
    const phone = await api.signIn(user);
    const laptop = await api.signIn(user);
    const [onPhone, onLaptop] = [tools.as(phone.token), tools.as(laptop.token)];
    expect(ok(await onPhone.send('put', '/me/push-token', { token: 'phone-installation' }))).toEqual({ isTest: true });
    ok(await onLaptop.send('put', '/me/push-token', { token: 'laptop-installation' }));
    expect(code(await onPhone.send('put', '/me/push-token', { token: 'a b' }))[0]).toBe(400);
    const note = "INSERT INTO notifications (user_id, type, title, body, link, push_status, email_status, next_send_at) VALUES (?, 'x', 'Hello', 'Text', '/customer/requests', 'waiting', 'waiting', NOW(3))";
    await api.db.query(note, [user.id]);
    await api.sendWaiting();
    expect(api.pushed.map(({ token }) => token).toSorted()).toEqual(['laptop-installation', 'phone-installation']);
    expect(api.pushed[0]).toMatchObject({ link: 'http://localhost:5173/customer/requests', seconds: expect.any(Number) });
    expect(api.inbox.filter(({ to }) => to === user.email)).toHaveLength(1);
    expect(await api.one('SELECT push_status, email_status, next_send_at FROM notifications WHERE user_id = ?', [user.id])).toEqual({ push_status: 'sent', email_status: 'sent', next_send_at: null });

    ok(await api.withCookie('/auth/logout', laptop.cookie).set('Origin', 'http://localhost:5173'));
    ok(await onPhone.send('delete', '/me/push-token'));
    await api.db.query('UPDATE users SET email_verified_at = NULL WHERE id = ?', [user.id]);
    api.pushed.length = 0;
    await api.db.query(note, [user.id]);
    await api.sendWaiting();
    expect(api.pushed).toEqual([]);
    expect(api.inbox.filter(({ to }) => to === user.email)).toHaveLength(1);
    expect(await api.one('SELECT push_status, email_status FROM notifications WHERE user_id = ? ORDER BY id DESC', [user.id])).toEqual({ push_status: 'not_sent', email_status: 'not_sent' });
  });

  it('moves a browser to the person who used it last', async () => {
    ok(await asha.send('put', '/me/push-token', { token: 'shared-browser' }));
    ok(await ravi.send('put', '/me/push-token', { token: 'shared-browser' }));
    expect((await api.one("SELECT user_id FROM push_devices WHERE token = 'shared-browser'"))!.user_id).toBe(ravi.user.id);
  });

  it('tries again after a failure, gives up after three times, and forgets a browser that is gone', async () => {
    ok(await ravi.send('put', '/me/push-token', { token: 'gone-browser' }));
    ok(await asha.send('put', '/me/push-token', { token: 'asha-browser' }));
    Object.assign(api.control, { failEmail: true, failPush: true });
    const note = "INSERT INTO notifications (user_id, type, title, body, push_status, email_status, next_send_at) VALUES (?, 'x', 'Hello', 'Text', 'waiting', ?, NOW(3))";
    await api.db.query(note, [asha.user.id, 'waiting']);
    const state = () => api.one('SELECT push_status AS push, email_status AS email, send_tries AS tries FROM notifications WHERE user_id = ?', [asha.user.id]);
    await api.sendWaiting();
    expect(await state()).toEqual({ push: 'waiting', email: 'waiting', tries: 1 });
    await api.sendWaiting(); // not due yet
    expect((await state())!.tries).toBe(1);
    api.control.failEmail = false;
    for (let round = 0; round < 2; round += 1) {
      await api.db.query('UPDATE notifications SET next_send_at = NOW(3) WHERE next_send_at IS NOT NULL');
      await api.sendWaiting();
    }
    expect(await state()).toEqual({ push: 'failed', email: 'sent', tries: 3 });
    expect(api.inbox.filter(({ to }) => to === asha.user.email)).toHaveLength(1);

    api.control.failPush = false;
    await api.db.query(note, [ravi.user.id, 'not_sent']);
    await api.sendWaiting();
    expect(await api.one("SELECT COUNT(*) AS n FROM push_devices WHERE token = 'gone-browser'")).toEqual({ n: 0 });
  });

  it('drops an offer that is too old to be useful', async () => {
    ok(await rider.send('put', '/me/push-token', { token: 'rider-browser' }));
    await api.db.query("INSERT INTO notifications (user_id, type, title, body, push_status, next_send_at, created_at) VALUES (?, 'offer.sent', 'New', 'Text', 'waiting', NOW(3), NOW(3) - INTERVAL 1 MINUTE)", [riderUserId]);
    await api.sendWaiting();
    expect(api.pushed).toEqual([]);
  });

  it('confirms a payment by email, without the medicines', async () => {
    const { id } = await orders.paid(asha, shop);
    await api.tell();
    await api.sendWaiting();
    const mail = api.inbox.find(({ to, text }) => to === asha.user.email && text?.includes('is paid'));
    expect(mail?.text).toContain(`http://localhost:5173/customer/requests/${id}`);
    expect(mail?.text).not.toMatch(/Demofen/i);
  });
});

describe('announcements', () => {
  it('reach every active account of the chosen role and nobody else, once', async () => {
    const text = { audience: 'customers', title: 'Closed on Sunday', body: 'No deliveries this Sunday.' };
    expect(code(await asha.send('post', '/admin/notifications', text))).toEqual([403, 'WRONG_ROLE']);
    expect(code(await admin.send('post', '/admin/notifications', { ...text, audience: 'everyone' }))[0]).toBe(400);
    expect((await admin.send('post', '/admin/notifications', text)).status).toBe(201);
    await api.tell();
    expect(await typesOf(asha)).toEqual(['announcement']);
    expect(await typesOf(ravi)).toEqual(['announcement']);
    expect(await inboxOf(shop)).toEqual([]);
    const customers = (await api.one("SELECT COUNT(*) AS n FROM users u JOIN user_roles x ON x.user_id = u.id JOIN roles r ON r.id = x.role_id WHERE r.code = 'customer' AND u.status = 'active'"))!.n;
    expect(ok(await admin.get('/admin/notifications'))[0]).toMatchObject({ ...text, recipients: customers });
    expect(api.spoken.filter(({ name }) => name === 'notification')).toEqual([{ to: { role: 'customer' }, name: 'notification', message: { type: 'announcement', title: text.title, body: text.body, link: null } }]);
    expect(await api.one("SELECT COUNT(*) AS n FROM audit_logs WHERE action = 'announcement.send' AND actor_id = ?", [admin.userId])).toEqual({ n: 1 });
  });
});

describe('messages to administrators and partners', () => {
  it('announce a new complaint, and tell its owner about the answer', async () => {
    const complaint = ok(await asha.send('post', '/complaints', { category: 'other', subject: 'A question', message: 'About Demofen' }));
    await api.tell();
    expect(await inboxOf(admin)).toMatchObject([{ type: 'complaint.raised', link: `/admin/complaints/${complaint.id}` }]);
    ok(await admin.send('post', `/complaints/${complaint.id}/messages`, { body: 'A note', isInternal: true }));
    await api.tell();
    expect(await inboxOf(asha)).toEqual([]); // a note for colleagues is a secret
    ok(await admin.send('post', `/complaints/${complaint.id}/messages`, { body: 'An answer' }));
    await api.tell();
    expect(await inboxOf(asha)).toMatchObject([{ type: 'complaint.answer', link: `/customer/help/${complaint.id}` }]);
  });

  it('tell a pharmacy that it was suspended', async () => {
    const other = await orders.newShop('Third Chemists');
    ok(await admin.send('post', `/admin/pharmacies/${other.publicId}/decision`, { decision: 'suspend', reason: 'Licence problem' }));
    await api.tell();
    expect(await inboxOf(other)).toMatchObject([{ type: 'pharmacy.suspended', link: '/pharmacy/business' }]);
  });
});

describe('chat', () => {
  const say = (call: Call, id: string, channel: string, body: string, clientMessageId: string = crypto.randomUUID()) =>
    call.send('post', `/requests/${id}/messages/${channel}`, { clientMessageId, body });
  const readChat = async (call: Call, id: string, channel: string) => ok(await call.get(`/requests/${id}/messages/${channel}`));

  it('connects the customer with the pharmacy that holds the order, and nobody else', async () => {
    const id = await orders.requested(asha, shop);
    expect(await readChat(asha, id, 'customer_pharmacy')).toEqual({ canWrite: false, unread: 0, messages: [] });
    expect(code(await say(asha, id, 'customer_pharmacy', 'Hello?'))).toEqual([409, 'CHAT_CLOSED']);
    expect(code(await shop.get(`/requests/${id}/messages/customer_pharmacy`))).toEqual([404, 'NOT_FOUND']); // only asked, not chosen

    ok(await shop.send('post', `/pharmacy/requests/${id}/reserve`));
    const first = ok(await say(asha, id, 'customer_pharmacy', 'Do you have Demofen?', 'client-id-1'));
    expect(ok(await say(asha, id, 'customer_pharmacy', 'Do you have Demofen?', 'client-id-1')).id).toBe(first.id);
    ok(await say(asha, id, 'customer_pharmacy', 'Please answer'));
    const seen = await readChat(shop, id, 'customer_pharmacy');
    expect(seen).toMatchObject({ partner: { name: 'Asha Rao', role: 'customer' }, canWrite: true, unread: 2, messages: [{ body: 'Do you have Demofen?', isMine: false, senderRole: 'customer' }, { body: 'Please answer' }] });
    expect(await readChat(asha, id, 'customer_pharmacy')).toMatchObject({ partner: { name: 'Near Chemists' }, unread: 0, messages: [{ isMine: true }, { isMine: true }] });

    for (const stranger of [ravi, rider, admin]) {
      expect(code(await stranger.get(`/requests/${id}/messages/customer_pharmacy`))).toEqual([404, 'NOT_FOUND']);
      expect(code(await say(stranger, id, 'customer_pharmacy', 'Hi'))).toEqual([404, 'NOT_FOUND']);
    }
    expect(code(await say(asha, id, 'customer_pharmacy', ' '))[0]).toBe(400);

    await api.tell();
    const notes = (await inboxOf(shop)).filter(({ type }) => type.startsWith('chat'));
    expect(notes).toHaveLength(1); // two unread messages, one notification
    expect(JSON.stringify(notes)).not.toMatch(/Demofen/);
    api.spoken.length = 0;
    ok(await shop.send('post', `/requests/${id}/messages/customer_pharmacy/read`));
    expect(api.spoken.find(({ name }) => name === 'chat_read')).toMatchObject({ to: { users: [asha.user.id, shop.owner.id] } });
    expect((await readChat(asha, id, 'customer_pharmacy')).messages[0].readAt).toBeTruthy();
    expect((await inboxOf(shop)).find(({ type }) => type.startsWith('chat'))!.readAt).toBeTruthy();
  });

  it('hides the messages of one pharmacy from the next one', async () => {
    const id = await orders.requested(asha, shop);
    const reservation = ok(await shop.send('post', `/pharmacy/requests/${id}/reserve`)).id;
    ok(await say(asha, id, 'customer_pharmacy', 'A secret'));
    ok(await shop.send('post', `/pharmacy/reservations/${reservation}/release`, { reason: 'No stock' }));
    expect(code(await shop.get(`/requests/${id}/messages/customer_pharmacy`))).toEqual([404, 'NOT_FOUND']);
    const next = await orders.newShop('Fourth Chemists');
    ok(await asha.send('post', `/customer/requests/${id}/change-pharmacy`, { selectionMode: 'selected', pharmacyId: next.publicId }));
    ok(await next.send('post', `/pharmacy/requests/${id}/reserve`));
    expect((await readChat(next, id, 'customer_pharmacy')).messages).toEqual([]);
    expect((await readChat(asha, id, 'customer_pharmacy')).messages).toEqual([]);
  });

  it('is open with the rider only during the delivery, and shows first names', async () => {
    const job = await orders.atPharmacy(asha, shop, rider);
    ok(await say(rider, job.id, 'customer_rider', 'I am on my way'));
    expect(await readChat(rider, job.id, 'customer_rider')).toMatchObject({ partner: { name: 'Asha' }, canWrite: true });
    expect((await readChat(asha, job.id, 'customer_rider')).partner.name).toBe('Test');
    expect(code(await shop.get(`/requests/${job.id}/messages/customer_rider`))).toEqual([404, 'NOT_FOUND']);
    expect(code(await rider.get(`/requests/${job.id}/messages/customer_pharmacy`))).toEqual([404, 'NOT_FOUND']);
    const photo = await asha.upload('chat');
    ok(await asha.send('post', `/requests/${job.id}/messages/customer_rider`, { clientMessageId: 'with-a-photo', fileId: photo.id }));
    ok(await rider.get(`/files/${photo.id}/link`));
    expect(code(await shop.get(`/files/${photo.id}/link`))).toEqual([404, 'NOT_FOUND']);
    expect(code(await admin.get(`/files/${photo.id}/link`))).toEqual([404, 'NOT_FOUND']);

    ok(await rider.send('post', `/rider/deliveries/${job.delivery}/release`, { reason: 'Flat tyre' }));
    expect(code(await rider.get(`/requests/${job.id}/messages/customer_rider`))).toEqual([404, 'NOT_FOUND']);
    expect(code(await say(rider, job.id, 'customer_rider', 'Still there?'))).toEqual([404, 'NOT_FOUND']);
    expect(code(await rider.get(`/files/${photo.id}/link`))).toEqual([404, 'NOT_FOUND']);
  });

  it('refuses a file of somebody else, and too many messages', async () => {
    const id = await orders.requested(asha, shop);
    ok(await shop.send('post', `/pharmacy/requests/${id}/reserve`));
    const photo = await ravi.upload('chat');
    expect(code(await asha.send('post', `/requests/${id}/messages/customer_pharmacy`, { clientMessageId: 'other-file', fileId: photo.id }))).toEqual([422, 'FILE_NOT_USABLE']);
    for (let count = 0; count < 19; count += 1) ok(await say(asha, id, 'customer_pharmacy', `Message ${count}`));
    expect(code(await say(asha, id, 'customer_pharmacy', 'One more'))).toEqual([429, 'RATE_LIMITED']);
    const page = await asha.get(`/requests/${id}/messages/customer_pharmacy?limit=5`);
    expect(page.body.data.messages.map(({ body }: { body: string }) => body)).toEqual(['Message 14', 'Message 15', 'Message 16', 'Message 17', 'Message 18']);
    const older = ok(await asha.get(`/requests/${id}/messages/customer_pharmacy?limit=5&cursor=${page.body.meta.nextCursor}`));
    expect(older.messages.at(-1).body).toBe('Message 13');
  });
});

it('removes old events, notifications and browsers that signed out', async () => {
  await api.db.query("INSERT INTO notifications (user_id, type, title, body, created_at) VALUES (?, 'x', 'Old', 'Text', NOW(3) - INTERVAL 91 DAY)", [asha.user.id]);
  await api.db.query("INSERT INTO app_events (type, data, created_at, next_try_at) VALUES ('order.changed', '{}', NOW(3) - INTERVAL 8 DAY, NULL)");
  await api.db.query("INSERT INTO push_devices (user_id, session_id, token) VALUES (?, 'x', 'signed-out-browser')", [asha.user.id]);
  await cleanUp({ db: api.db, storage: api.storage });
  expect(await api.one("SELECT (SELECT COUNT(*) FROM notifications WHERE title = 'Old') AS notes, (SELECT COUNT(*) FROM app_events WHERE created_at < NOW(3) - INTERVAL 7 DAY) AS events, (SELECT COUNT(*) FROM push_devices WHERE session_id = 'x') AS browsers")).toEqual({ notes: 0, events: 0, browsers: 0 });
});
