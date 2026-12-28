import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { settingDefinitions } from '../../src/config/settingsPolicy.js';
import { sendDueRefunds } from '../../src/services/refund.service.js';
import { indianDate } from '../../src/utils/openingHours.js';
import { PASSWORD, startApi } from '../helpers/api.js';
import { customerTools } from '../helpers/customer.js';
import { code, ok, orderTools, type Call, type Customer, type Rider, type Shop } from '../helpers/orders.js';

let api: Awaited<ReturnType<typeof startApi>>;
let tools: Awaited<ReturnType<typeof customerTools>>;
let orders: ReturnType<typeof orderTools>;
let asha: Customer;
let ravi: Customer;
let shop: Shop;
let rider: Rider;
let admin: Call & { publicId: string };
let chief: Call & { publicId: string };
let delivered: { id: string; total: string };
let returned: { id: string; total: string };

const newAdmin = async () => {
  const user = await api.addUser('admin');
  return { ...tools.as((await api.signIn(user)).token), publicId: await orders.publicIdOf(user.id) };
};
const setting = async (key: string, value: unknown) => ok(await admin.send('patch', `/admin/settings/${key}`, { value, reason: 'For a test' }));
const lastAudit = async (action: string) => (await api.one('SELECT * FROM audit_logs WHERE action = ? ORDER BY id DESC LIMIT 1', [action]))!;

beforeAll(async () => {
  api = await startApi();
  tools = await customerTools(api);
  orders = orderTools(api, tools);
  asha = await tools.newCustomer();
  ravi = await tools.newCustomer();
  shop = await orders.newShop();
  rider = await orders.newRider();
  admin = await newAdmin();
  chief = await newAdmin();
  delivered = await orders.delivered(asha, shop, rider);
  returned = await orders.returned(asha, shop, rider);
}, 90_000);
beforeEach(() => api.clearLimits());
afterAll(() => api.stop());

describe('who may enter', () => {
  const reads = ['dashboard', 'customers', 'admins', 'documents', 'requests', 'reports/orders', 'settings', 'audit-logs', 'complaints', 'reviews', 'medicine-categories'];
  it.each(reads)('keeps /admin/%s for administrators', async (path) => {
    expect(code(await api.get(`/admin/${path}`))).toEqual([401, 'NOT_SIGNED_IN']);
    for (const person of [asha, shop, rider]) expect((await person.get(`/admin/${path}`)).status).toBe(403);
    expect((await admin.get(`/admin/${path}`)).status).toBe(200);
  });
});

describe('order monitoring', () => {
  it('finds orders by number, customer, phone, pharmacy, group and day', async () => {
    const { requestNumber } = ok(await asha.get(`/customer/requests/${delivered.id}`));
    const idsFor = async (query: string) => ok(await admin.get(`/admin/requests?${query}`)).map(({ id }: { id: string }) => id);
    expect(await idsFor(`q=${requestNumber.toLowerCase()}`)).toEqual([delivered.id]);
    expect(await idsFor(`q=${asha.user.phone.slice(-10)}`)).toEqual([returned.id, delivered.id]);
    expect(await idsFor('q=near%20chem&status=returned')).toEqual([returned.id]);
    expect(await idsFor('q=%25')).toEqual([]); // no wildcard
    expect(await idsFor(`from=${indianDate()}&to=${indianDate()}&group=finished`)).toEqual([returned.id, delivered.id]);
    expect(await idsFor('to=2020-01-01')).toEqual([]);
    const first = await admin.get('/admin/requests?limit=1');
    expect(first.body.meta.nextCursor).toBe(returned.id);
    expect(await idsFor(`limit=1&cursor=${returned.id}`)).toEqual([delivered.id]);
  });

  it('shows the whole story of one order and records who looked', async () => {
    const order = ok(await admin.get(`/admin/requests/${delivered.id}`));
    expect(order).toMatchObject({
      request: { id: delivered.id, status: 'delivered' },
      customer: { name: asha.user.fullName },
      prescriptionCount: 0,
      reservations: [{ attemptNumber: 1, pharmacyName: 'Near Chemists' }],
      quotations: [{ status: 'accepted' }],
      payments: [{ status: 'captured', amount: delivered.total }],
      assignments: [{ status: 'completed' }],
      canCancel: false,
      canRelease: false,
      needsAttention: false,
    });
    expect(order.settlements.map(({ payeeRole }: { payeeRole: string }) => payeeRole).toSorted()).toEqual(['pharmacy', 'rider']);
    expect(order.timeline.at(0)).toMatchObject({ status: 'submitted', actorRole: 'customer' });
    expect(order.timeline.at(-1)).toMatchObject({ status: 'delivered' });
    expect(JSON.stringify(order)).not.toMatch(/passwordHash|providerSignature|tokenId|deliveryCode/);
    expect((await lastAudit('request.view')).entity_id).toBe((await api.one('SELECT id FROM medicine_requests WHERE public_id = ?', [delivered.id]))!.id);
    expect(code(await admin.get(`/admin/requests/${'0'.repeat(26)}`))).toEqual([404, 'NOT_FOUND']);
  });

  it('takes a request away from a pharmacy that does not answer, but not after payment', async () => {
    const { id } = await orders.quoted(asha, shop);
    expect(ok(await admin.get(`/admin/requests/${id}`)).canRelease).toBe(true);
    expect((await admin.send('post', `/admin/requests/${id}/release-reservation`, {})).status).toBe(400);
    ok(await admin.send('post', `/admin/requests/${id}/release-reservation`, { reason: 'Does not answer the phone' }));
    expect(await ok(await asha.get(`/customer/requests/${id}`))).toMatchObject({ status: 'pharmacy_declined' });
    expect(ok(await admin.get(`/admin/requests/${id}`)).reservations).toMatchObject([{ status: 'released', closeReason: 'Does not answer the phone' }]);
    expect(code(await admin.send('post', `/admin/requests/${id}/release-reservation`, { reason: 'Again' }))).toEqual([409, 'WRONG_STATUS']);
    expect(code(await admin.send('post', `/admin/requests/${delivered.id}/release-reservation`, { reason: 'Late' }))).toEqual([409, 'WRONG_STATUS']);
  });

  it('points out paid orders without a rider', async () => {
    ok(await rider.send('put', '/rider/availability', { online: false }));
    const { id } = await orders.paid(asha, shop);
    await api.db.query('UPDATE medicine_requests SET rider_alerted_at = NOW(3) WHERE public_id = ?', [id]);
    expect(ok(await admin.get('/admin/requests?group=attention'))).toMatchObject([{ id, needsAttention: true }]);
    expect(ok(await admin.get('/admin/dashboard'))).toMatchObject({ ordersNeedingAttention: 1 });
    ok(await admin.send('post', `/admin/requests/${id}/cancel`, { reason: 'No rider today' }));
    expect(ok(await admin.get('/admin/requests?group=attention'))).toEqual([]);
  });
});

describe('the two choices about riders', () => {
  it('lets the administrator move the last moment to cancel', async () => {
    const early = await orders.atPharmacy(asha, shop, rider);
    expect(ok(await asha.get(`/customer/requests/${early.id}`)).canCancel).toBe(false);
    expect(code(await asha.send('post', `/customer/requests/${early.id}/cancel`, { reason: 'Changed my mind' }))).toEqual([409, 'TOO_LATE_TO_CANCEL']);
    await setting('order.customer_cancel_until', 'rider_at_pharmacy');
    expect(ok(await asha.get(`/customer/requests/${early.id}`)).canCancel).toBe(true);
    await early.arrive();
    expect(ok(await asha.get(`/customer/requests/${early.id}`)).canCancel).toBe(false);
    await setting('order.customer_cancel_until', 'handover');
    ok(await asha.send('post', `/customer/requests/${early.id}/cancel`, { reason: 'Changed my mind' }));
    expect(ok(await admin.get(`/admin/requests/${early.id}`))).toMatchObject({ request: { status: 'cancelled' }, refunds: [{ amount: early.total }] });
    await setting('order.customer_cancel_until', 'rider_assigned');
  });

  it('pays a rider the chosen share for a failed delivery', async () => {
    const payOf = async (id: string) => ok(await admin.get(`/admin/requests/${id}`)).settlements.find(({ payeeRole }: { payeeRole: string }) => payeeRole === 'rider');
    expect(await payOf(returned.id)).toMatchObject({ netAmount: '32.00' });
    await setting('rider.failed_delivery_pay_percent', 50);
    expect(await payOf((await orders.returned(ravi, shop, rider)).id)).toMatchObject({ netAmount: '16.00' });
    await setting('rider.failed_delivery_pay_percent', 0);
    expect(await payOf((await orders.returned(ravi, shop, rider)).id)).toBeUndefined();
    await setting('rider.failed_delivery_pay_percent', 100);
  });
});

describe('settings', () => {
  it('has a seeded value within its limits for every setting', async () => {
    const list = ok(await admin.get('/admin/settings'));
    expect(list.map(({ key }: { key: string }) => key)).toEqual([...settingDefinitions.keys()]);
    for (const { key, value } of list) expect(code(await admin.send('patch', `/admin/settings/${key}`, { value, reason: 'Same value' }))).toEqual([200, undefined]);
  });

  it.each([
    ['payment.expiry_minutes', 0],
    ['payment.expiry_minutes', 7.5],
    ['payment.expiry_minutes', '15'],
    ['rider.failed_delivery_pay_percent', 101],
    ['order.customer_cancel_until', 'always'],
    ['order.customer_cancel_until', 'constructor'],
    ['pharmacy.same_district_only', 1],
    ['pharmacy.search_radii_km', [5, 3]],
    ['pharmacy.search_radii_km', []],
    ['settlement.statutory_percent', 1.005],
  ])('refuses %s = %j', async (key, value) => {
    expect(code(await admin.send('patch', `/admin/settings/${key}`, { value, reason: 'Try' }))).toEqual([422, 'VALUE_NOT_ALLOWED']);
  });

  it('needs a reason, knows the setting and records the change', async () => {
    expect((await admin.send('patch', '/admin/settings/payment.expiry_minutes', { value: 20 })).status).toBe(400);
    expect((await admin.send('patch', '/admin/settings/payment.unknown', { value: 20, reason: 'Try' })).status).toBe(404);
    const changed = await setting('payment.expiry_minutes', 20);
    expect(changed).toMatchObject({ value: 20, updatedBy: 'Test admin' });
    const [entry] = ok(await admin.get('/admin/audit-logs?entity=setting&limit=1'));
    expect(entry).toMatchObject({ action: 'setting.change', entityName: 'payment.expiry_minutes', before: { value: 15 }, after: { value: 20, reason: 'For a test' } });
    await setting('payment.expiry_minutes', 15);
  });
});

describe('accounts', () => {
  it('lists customers with their orders', async () => {
    const [found, ...others] = ok(await admin.get(`/admin/customers?q=${asha.user.phone.slice(-10)}`));
    expect(others).toEqual([]);
    const customer = ok(await admin.get(`/admin/customers/${found.id}`));
    expect(customer).toMatchObject({ user: { id: found.id }, totals: { delivered: 1 } });
    expect(customer.requests.map(({ id }: { id: string }) => id)).toContain(delivered.id);
    expect((await admin.get(`/admin/customers/${rider.userPublicId}`)).status).toBe(404);
  });

  it('signs a suspended person out everywhere and lets them back in', async () => {
    const guest = await tools.newCustomer();
    const id = await orders.publicIdOf(guest.user.id);
    ok(await admin.send('patch', `/admin/users/${id}/status`, { status: 'suspended', reason: 'Fake orders' }));
    expect((await guest.get('/me')).status).toBe(401);
    expect((await api.post('/auth/login', { identifier: guest.user.email, password: PASSWORD })).status).toBe(403);
    expect(api.inbox.at(-1)).toMatchObject({ to: guest.user.phone, code: 'account_status' });
    ok(await admin.send('patch', `/admin/users/${id}/status`, { status: 'active', reason: 'Explained' }));
    expect((await api.signIn(guest.user)).res.status).toBe(200);
  });

  it('does not suspend oneself, or a pharmacy or rider at work', async () => {
    const suspend = (id: string) => admin.send('patch', `/admin/users/${id}/status`, { status: 'suspended', reason: 'Test' });
    expect(code(await suspend(admin.publicId))).toEqual([409, 'OWN_ACCOUNT']);
    expect(code(await suspend(rider.userPublicId))).toEqual([409, 'SUSPEND_WORK_FIRST']);
    expect(code(await suspend(await orders.publicIdOf(shop.owner.id)))).toEqual([409, 'SUSPEND_WORK_FIRST']);
  });

  it('never lets two administrators suspend each other', async () => {
    const [one, two] = [await newAdmin(), await newAdmin()];
    const body = { status: 'suspended', reason: 'Mutual' };
    await Promise.all([one.send('patch', `/admin/users/${two.publicId}/status`, body), two.send('patch', `/admin/users/${one.publicId}/status`, body)]);
    expect((await api.one("SELECT COUNT(*) AS n FROM users WHERE public_id IN (?, ?) AND status = 'active'", [one.publicId, two.publicId]))!.n).toBe(1);
  });
});

describe('inviting an administrator', () => {
  const person = { fullName: 'Nila Das', email: 'nila@example.com', phone: '9812312312' };
  const invite = (body: object = {}) => admin.send('post', '/admin/admins', { ...person, currentPassword: PASSWORD, ...body });
  const tokenFor = (to: string) => /#(\S+)/.exec(api.inbox.findLast((message) => message.to === to)!.text!)![1]!;
  const accept = (token: string) => api.post('/auth/admin-invite', { token, newPassword: 'quiet river 88' });

  it('asks for the own password and for a contact that is free', async () => {
    expect(code(await invite({ currentPassword: 'wrong wrong' }))).toEqual([400, 'WRONG_PASSWORD']);
    expect(code(await invite({ phone: asha.user.phone }))).toEqual([409, 'CONTACT_IN_USE']);
    expect(code(await invite({ email: asha.user.email }))).toEqual([409, 'CONTACT_IN_USE']);
  });

  it('works once, through the link, and then asks for the code to the phone', async () => {
    const invited = ok(await invite());
    expect(invited).toMatchObject({ status: 'pending', roles: ['admin'] });
    expect(JSON.stringify(invited)).not.toContain(tokenFor(person.email));
    const wrongAddress = tokenFor(person.email);
    ok(await invite({ email: 'nila.das@example.com' })); // corrected
    expect(code(await accept(wrongAddress))).toEqual([410, 'TOKEN_EXPIRED']);
    const token = tokenFor('nila.das@example.com');
    expect((await api.post('/auth/admin-invite', { token, newPassword: '12345' })).status).toBe(400);
    ok(await accept(token));
    expect(code(await accept(token))).toEqual([410, 'TOKEN_EXPIRED']);
    const login = await api.post('/auth/login', { identifier: 'nila.das@example.com', password: 'quiet river 88' });
    expect(login.status).toBe(202);
    const session = ok(await api.post('/auth/otp/verify', { challengeId: login.body.data.challengeId, code: api.codeFor('+919812312312') }));
    expect((await api.get('/admin/dashboard', session.accessToken)).status).toBe(200);
    expect(ok(await admin.get('/admin/admins?q=nila'))).toMatchObject([{ status: 'active' }]);
  });

  it('can be withdrawn until it is accepted', async () => {
    const invited = ok(await invite({ email: 'later@example.com', phone: '9812312313' }));
    const token = tokenFor('later@example.com');
    ok(await admin.send('delete', `/admin/admins/${invited.id}/invitation`));
    expect(code(await accept(token))).toEqual([410, 'TOKEN_EXPIRED']);
    expect(code(await admin.send('delete', `/admin/admins/${chief.publicId}/invitation`))).toEqual([409, 'WRONG_STATUS']);
  });
});

describe('medicines and categories', () => {
  const box = { brandName: 'Testalin', genericName: 'Testium', manufacturer: 'Demo Labs', dosageForm: 'Tablet', strength: '10 mg', packSize: 'Strip of 10' };
  const rules = { drugSchedule: 'none', prescriptionRule: 'not_required' };

  it('adds a category and a medicine with a picture that everyone can see', async () => {
    const category = ok(await admin.send('post', '/admin/medicine-categories', { name: 'Eye care & drops' }));
    expect(category).toMatchObject({ slug: 'eye-care-drops', isActive: true, medicineCount: 0 });
    expect(code(await admin.send('post', '/admin/medicine-categories', { name: 'Eye Care  Drops' }))).toEqual([409, 'CATEGORY_EXISTS']);
    const { id: imageFileId } = await admin.upload('medicine_image');
    const added = ok(await admin.send('post', '/admin/medicines', { ...box, ...rules, description: 'For tests', categoryId: category.id, imageFileId }));
    expect(added).toMatchObject({ brandName: 'Testalin', status: 'active' });
    expect(code(await admin.send('post', '/admin/medicines', { ...box, ...rules, categoryId: category.id }))).toEqual([409, 'MEDICINE_EXISTS']);

    const seen = ok(await api.get(`/medicines/${added.id}`));
    const { pathname, search } = new URL(seen.imageUrl);
    const picture = await request(api.app).get(pathname + search);
    expect(picture.status).toBe(302);
    expect(picture.headers['cross-origin-resource-policy']).toBe('cross-origin');
    const file = new URL(picture.headers.location!);
    expect((await request(api.app).get(file.pathname + file.search)).headers['content-type']).toBe('image/png');

    const edited = ok(await admin.send('patch', `/admin/medicines/${added.id}`, { brandName: 'Testalin Forte' }));
    expect(edited).toMatchObject({ brandName: 'Testalin Forte', description: 'For tests', imageFileId });
    expect(ok(await admin.send('patch', `/admin/medicines/${added.id}`, { imageFileId: null })).imageUrl).toBeUndefined();

    ok(await admin.send('patch', `/admin/medicine-categories/${category.id}`, { isActive: false }));
    expect(ok(await api.get('/medicines?q=Testalin'))).toEqual([]);
  });

  it('never sells a Schedule H medicine without a prescription', async () => {
    const [category] = ok(await admin.get('/admin/medicine-categories'));
    const body = { ...box, brandName: 'Strictalin', drugSchedule: 'H', prescriptionRule: 'not_required', categoryId: category.id };
    expect(code(await admin.send('post', '/admin/medicines', body))).toEqual([422, 'RULE_CONFLICTS_WITH_SCHEDULE']);
  });

  it('keeps medicine pictures for administrators to upload', async () => {
    expect((await asha.send('post', '/files', { purpose: 'medicine_image', mimeType: 'image/png', sizeBytes: 208 })).status).toBe(403);
  });
});

describe('complaints', () => {
  const complain = (person: Call, body: object = {}) => person.send('post', '/complaints', { category: 'late', subject: 'Came late', message: 'Two hours late', ...body });

  it('goes back and forth, with notes that only administrators see', async () => {
    const { id: fileId } = await asha.upload('complaint');
    const complaint = ok(await complain(asha, { category: 'wrong_medicine', requestId: delivered.id, fileIds: [fileId] }));
    expect(complaint).toMatchObject({ status: 'open', priority: 'urgent', messages: [{ fileId, senderRole: 'customer' }], canReply: true });
    const path = `/complaints/${complaint.id}`;
    ok(await admin.send('post', `${path}/messages`, { body: 'Ask the pharmacy first', isInternal: true }));
    ok(await admin.send('post', `${path}/messages`, { body: 'Can you send a photo of the strip?' }));
    expect(api.inbox.at(-1)).toMatchObject({ to: asha.user.email, code: 'notice' });

    const seen = ok(await asha.get(path));
    expect(seen).toMatchObject({ status: 'waiting_for_user' });
    expect(seen.messages.map(({ senderName, body }: Record<string, string>) => [senderName, body])).toEqual([
      [asha.user.fullName, 'Two hours late'],
      ['PharmaChoice', 'Can you send a photo of the strip?'],
    ]);
    expect(JSON.stringify(seen)).not.toMatch(/Internal|pharmacy first|assigned/);
    expect(ok(await asha.send('post', `${path}/messages`, { body: 'Here it is' })).status).toBe('in_progress');
    expect((await admin.get(`/files/${fileId}/link`)).status).toBe(200);

    expect(code(await admin.send('patch', `/admin${path}`, { status: 'resolved' }))).toEqual([422, 'RESOLUTION_NEEDED']);
    ok(await admin.send('patch', `/admin${path}`, { status: 'resolved', resolution: 'Money sent back', assignedTo: chief.publicId }));
    expect(ok(await asha.get(path))).toMatchObject({ status: 'resolved', resolution: 'Money sent back', canReply: true });
    expect(ok(await asha.send('post', `${path}/messages`, { body: 'It never arrived' })).status).toBe('in_progress');
    ok(await admin.send('patch', `/admin${path}`, { status: 'closed', resolution: 'Bank confirmed it' }));
    expect(code(await asha.send('post', `${path}/messages`, { body: 'Again' }))).toEqual([409, 'COMPLAINT_CLOSED']);
    expect(ok(await admin.get(`/admin/requests/${delivered.id}`)).complaints).toMatchObject([{ id: complaint.id }]);
  });

  it('is open to pharmacies and riders, and only about their own orders', async () => {
    for (const person of [shop, rider]) ok(await complain(person, { requestId: delivered.id }));
    expect(code(await complain(ravi, { requestId: delivered.id }))).toEqual([404, 'NOT_FOUND']);
    expect((await complain(admin)).status).toBe(403);
  });

  it('is hidden from everyone else', async () => {
    const { id } = ok(await complain(asha));
    for (const person of [ravi, shop, rider]) {
      expect((await person.get(`/complaints/${id}`)).status).toBe(404);
      expect((await person.send('post', `/complaints/${id}/messages`, { body: 'Hello' })).status).toBe(404);
    }
    expect((await asha.send('post', `/complaints/${id}/messages`, { body: 'Note', isInternal: true })).status).toBe(403);
    expect((await asha.send('patch', `/admin/complaints/${id}`, { status: 'closed', resolution: 'x' })).status).toBe(403);
    expect(ok(await ravi.get('/complaints'))).toEqual([]);
  });

  it('refuses a file of another person, and puts the urgent ones first', async () => {
    const { id: foreign } = await ravi.upload('complaint');
    expect(code(await complain(asha, { fileIds: [foreign] }))).toEqual([422, 'FILE_NOT_USABLE']);
    const urgent = ok(await complain(ravi, { category: 'safety' }));
    expect(ok(await admin.get('/admin/complaints?status=unfinished'))[0]).toMatchObject({ id: urgent.id, raisedBy: { role: 'customer' } });
  });
});

describe('reviews', () => {
  const rate = (person: Call, order: string, body: object) => person.send('post', `/customer/requests/${order}/reviews`, body);

  it('counts one review per order and side, and only after a delivery', async () => {
    expect(ok(await asha.get(`/customer/requests/${delivered.id}`))).toMatchObject({ canReview: ['pharmacy', 'rider'], reviews: [] });
    expect(code(await rate(asha, returned.id, { subject: 'pharmacy', rating: 5 }))).toEqual([409, 'WRONG_STATUS']);
    expect((await rate(ravi, delivered.id, { subject: 'pharmacy', rating: 1 })).status).toBe(404);
    expect((await rate(asha, delivered.id, { subject: 'pharmacy', rating: 6 })).status).toBe(400);
    const tries = await Promise.all(Array.from({ length: 4 }, () => rate(asha, delivered.id, { subject: 'pharmacy', rating: 4, comment: 'Quick answer' })));
    expect(tries.map(({ status }) => status).toSorted()).toEqual([201, 409, 409, 409]);
    ok(await rate(asha, delivered.id, { subject: 'rider', rating: 5, comment: 'Friendly' }));
    expect(ok(await asha.get(`/customer/requests/${delivered.id}`)).canReview).toEqual([]);
  });

  it('shows the pharmacy without names, and hides what an administrator hides', async () => {
    const second = await orders.delivered(ravi, shop, rider);
    ok(await rate(ravi, second.id, { subject: 'pharmacy', rating: 1, comment: 'Rude words' }));
    const profile = async () => ok(await ravi.get(`/pharmacies/${shop.publicId}`));
    expect(await profile()).toMatchObject({ ratingAverage: 2.5, ratingCount: 2, reviews: [{ rating: 1 }, { rating: 4, comment: 'Quick answer' }] });
    expect(JSON.stringify(await profile())).not.toContain(asha.user.fullName);

    const [worst] = ok(await admin.get('/admin/reviews?rating=1'));
    ok(await admin.send('patch', `/admin/reviews/${worst.id}`, { isHidden: true, reason: 'Insult' }));
    expect(await profile()).toMatchObject({ ratingAverage: 4, ratingCount: 1, reviews: [{ rating: 4 }] });
    ok(await admin.send('patch', `/admin/reviews/${worst.id}`, { isHidden: false, reason: 'Mistake' }));
    expect((await profile()).ratingCount).toBe(2);
    expect((await shop.get(`/pharmacies/${shop.publicId}`)).status).toBe(403);
  });
});

describe('reports', () => {
  it('takes the riders and the refunds off the income of the platform', async () => {
    const cents = (value: string) => Math.round(Number(value) * 100);
    const { id: late } = await orders.delivered(asha, shop, rider);
    const before = ok(await admin.get('/admin/reports/revenue')).totals;
    const { payments, quotations } = ok(await admin.get(`/admin/requests/${late}`));
    const refund = { paymentId: payments[0].id, medicineAmount: '10.00', serviceAmount: '5.00', borneBy: 'platform', reason: 'Came late' };
    const { id } = ok(await admin.send('post', '/admin/refunds', refund));
    ok(await chief.send('post', `/admin/refunds/${id}/decision`, { decision: 'approve', reason: 'Agreed' }));
    await sendDueRefunds(api); // the background worker does this
    await vi.waitFor(async () => expect((await api.one('SELECT status FROM refunds WHERE public_id = ?', [id]))!.status).toBe('succeeded'));
    const { totals, rows, includesTestPayments } = ok(await admin.get('/admin/reports/revenue'));
    expect(rows).toHaveLength(30);
    expect(includesTestPayments).toBe(true);
    expect(cents(totals.refunded) - cents(before.refunded)).toBe(1500);
    const { deliveryFee, platformFee, serviceTax } = quotations[0];
    const fees = Number(deliveryFee) + Number(platformFee);
    const service = Math.round((500 * fees) / (fees + Number(serviceTax))); // without its tax, which is not income
    expect(cents(before.platformRevenue) - cents(totals.platformRevenue)).toBe(1000 + service);
    expect(cents(before.platformRevenue)).toBe(cents(before.commission) + cents(before.fees) - cents(before.riderPay));
    const paidToRiders = (await api.one('SELECT SUM(net_amount) AS total FROM payment_settlements WHERE rider_id IS NOT NULL'))!.total;
    expect(cents(totals.riderPay)).toBe(cents(paidToRiders));
    expect(ok(await admin.get('/admin/dashboard'))).toMatchObject({ includesTestPayments: true, platformRevenue: totals.platformRevenue });
  });

  it.each(['orders', 'revenue', 'pharmacies', 'riders', 'refunds'])('builds the %s report by day, week and month, and as a file', async (name) => {
    for (const groupBy of ['day', 'week', 'month']) ok(await admin.get(`/admin/reports/${name}?groupBy=${groupBy}`));
    const file = await admin.get(`/admin/reports/${name}?format=csv`);
    expect(file.headers['content-type']).toContain('text/csv');
    expect(file.headers['content-disposition']).toContain(`pharmachoice-${name}-`);
    expect((await lastAudit('report.download')).after_data).toMatchObject({ report: name });
  });

  it.each(['orders', 'revenue', 'sales', 'rejections'])('shows a pharmacy only its own %s', async (name) => {
    const other = await orders.newShop('Far Chemists');
    const own = ok(await shop.get(`/pharmacy/reports/${name}`));
    const foreign = ok(await other.get(`/pharmacy/reports/${name}`));
    const sum = ({ rows, totals }: typeof own) => (name === 'rejections' ? rows.length : Object.values(totals).reduce((total: number, value) => total + Number(value ?? 0), 0));
    expect(sum(own)).toBeGreaterThan(0);
    expect(sum(foreign)).toBe(0);
    expect((await asha.get(`/pharmacy/reports/${name}`)).status).toBe(403);
  });

  it('refuses a period that is backwards or longer than a year', async () => {
    expect((await admin.get('/admin/reports/orders?from=2026-02-01&to=2026-01-01')).status).toBe(400);
    expect((await admin.get('/admin/reports/orders?from=2024-01-01&to=2026-01-01')).status).toBe(400);
    expect((await admin.get('/admin/reports/salaries')).status).toBe(400);
  });
});

describe('waiting documents and the log', () => {
  it('lists documents nobody has checked', async () => {
    const other = await orders.newShop('New Chemists');
    const { id: fileId } = await other.upload('pharmacy_document');
    ok(await other.send('post', '/pharmacy/documents', { documentType: 'shop_licence', fileId }));
    await api.db.query("UPDATE pharmacies SET verification_status = 'submitted' WHERE id = ?", [other.id]);
    expect(ok(await admin.get('/admin/documents?owner=pharmacy'))).toMatchObject([{ id: fileId, owner: 'pharmacy', ownerId: other.publicId, ownerName: 'New Chemists' }]);
    expect(ok(await admin.get('/admin/documents?owner=rider'))).toEqual([]);
  });

  it('filters the log by person and names things in words', async () => {
    const mine = ok(await admin.get(`/admin/audit-logs?actorId=${admin.publicId}&entity=request&limit=50`));
    expect(mine.length).toBeGreaterThan(0);
    expect(new Set(mine.map(({ actorName }: { actorName: string }) => actorName))).toEqual(new Set(['Test admin']));
    expect(mine[0].entityName).toMatch(/^PC/);
    expect(ok(await admin.get('/admin/audit-logs?to=2020-01-01'))).toEqual([]);
    const page = await admin.get('/admin/audit-logs?limit=2');
    const next = ok(await admin.get(`/admin/audit-logs?limit=2&cursor=${page.body.meta.nextCursor}`));
    expect(Number(next[0].id)).toBeLessThan(Number(page.body.data[1].id));
  });
});
