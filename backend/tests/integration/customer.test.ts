import { rm } from 'node:fs/promises';
import path from 'node:path';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { startApi, PASSWORD } from '../helpers/api.js';
import { customerTools, homeAddress, medicine, PNG } from '../helpers/customer.js';

let api: Awaited<ReturnType<typeof startApi>>;
let tools: Awaited<ReturnType<typeof customerTools>>;
type Customer = Awaited<ReturnType<typeof tools.newCustomer>>;
let asha: Customer;
let ravi: Customer;
let near: Awaited<ReturnType<typeof tools.addPharmacy>>;

beforeAll(async () => {
  api = await startApi();
  tools = await customerTools(api);
  asha = await tools.newCustomer();
  ravi = await tools.newCustomer();
  near = await tools.addPharmacy();
}, 60_000);
beforeEach(() => api.clearLimits());
afterAll(async () => {
  await api.stop();
  await rm(path.resolve('storage-test'), { recursive: true, force: true });
});

const code = (res: request.Response) => [res.status, res.body.error?.code];
const order = (customer: Customer, changes: object = {}) => ({
  selectionMode: 'nearby',
  addressId: customer.addressId,
  items: [{ medicineId: medicine('1'), medicineName: 'Demofen', quantity: 2 }],
  ...changes,
});
const restricted = { medicineId: medicine('5'), medicineName: 'Glucodem', quantity: 1 };
const paper = (fileId: string) => ({ fileId, patientName: 'Asha Rao', prescriberName: 'Dr Demo', issuedOn: '2026-12-01' });

describe('profile and contacts', () => {
  it('changes the name', async () => {
    expect((await asha.send('patch', '/me', { fullName: ' Asha R ' })).body.data.fullName).toBe('Asha R');
    expect((await asha.send('patch', '/me', { fullName: 'A' })).status).toBe(400);
    expect((await asha.send('patch', '/me', { fullName: 'Asha', status: 'suspended' })).status).toBe(400);
  });

  it('confirms an email with a code, and only for the person who asked', async () => {
    const person = await tools.newCustomer();
    await api.db.query('UPDATE users SET email_verified_at = NULL WHERE id = ?', [person.user.id]);
    const sent = await person.send('post', '/me/contact-change', { email: person.user.email }); // no password needed for this
    expect(sent.status).toBe(200);
    const body = { challengeId: sent.body.data.challengeId, code: api.codeFor(person.user.email) };
    expect(code(await asha.send('post', '/me/contact-change/confirm', body))).toEqual([400, 'OTP_INVALID']);

    await api.clearLimits();
    const again = await person.send('post', '/me/contact-change', { email: person.user.email });
    const fresh = { challengeId: again.body.data.challengeId, code: api.codeFor(person.user.email) };
    expect((await person.send('post', '/me/contact-change/confirm', fresh)).body.data.emailVerified).toBe(true);
    expect(code(await person.send('post', '/me/contact-change/confirm', fresh))).toEqual([410, 'OTP_EXPIRED']);
  });

  it('needs the password to replace a confirmed contact, tells the old one and signs out other devices', async () => {
    const person = await tools.newCustomer();
    const other = tools.as((await api.signIn(person.user)).token);
    const change = { phone: '9123456780' };
    expect(code(await person.send('post', '/me/contact-change', change))).toEqual([400, 'WRONG_PASSWORD']);
    const sent = await person.send('post', '/me/contact-change', { ...change, currentPassword: PASSWORD });
    const done = await person.send('post', '/me/contact-change/confirm', {
      challengeId: sent.body.data.challengeId,
      code: api.codeFor('+919123456780'),
    });
    expect(done.body.data.phone).toBe('+919123456780');
    expect(api.codeFor(person.user.phone)).toBe('contact_changed');
    expect((await person.get('/me')).status).toBe(200);
    expect((await other.get('/me')).status).toBe(401);
    const audit = await api.one("SELECT before_data FROM audit_logs WHERE action = 'account.phone_confirmed' AND entity_id = ?", [person.user.id]);
    expect(JSON.stringify(audit)).not.toContain(person.user.phone);
  });

  it('refuses a contact confirmed by someone else, but the real owner can claim an unconfirmed email', async () => {
    expect(code(await asha.send('post', '/me/contact-change', { email: ravi.user.email, currentPassword: PASSWORD }))).toEqual([409, 'CONTACT_IN_USE']);
    const holder = await tools.newCustomer();
    const owner = await tools.newCustomer();
    await api.db.query('UPDATE users SET email_verified_at = NULL WHERE id = ?', [holder.user.id]);
    const sent = await owner.send('post', '/me/contact-change', { email: holder.user.email, currentPassword: PASSWORD });
    const body = { challengeId: sent.body.data.challengeId, code: api.codeFor(holder.user.email) };
    expect((await owner.send('post', '/me/contact-change/confirm', body)).body.data.email).toBe(holder.user.email);
    expect((await holder.get('/me')).body.data.email).toBeNull();
  });

  it('frees an unconfirmed email for a new registration after a day', async () => {
    const holder = await tools.newCustomer();
    await api.db.query('UPDATE users SET email_verified_at = NULL WHERE id = ?', [holder.user.id]);
    const registration = {
      fullName: 'Real Owner', phone: '9222222222', email: holder.user.email, role: 'customer', acceptedPrivacyVersion: '2026-12-draft',
    };
    expect(code(await api.post('/auth/register', registration))).toEqual([409, 'CONTACT_IN_USE']);
    await api.clearLimits();
    await api.db.query('UPDATE users SET created_at = NOW(3) - INTERVAL 25 HOUR WHERE id = ?', [holder.user.id]);
    expect((await api.post('/auth/register', registration)).status).toBe(201);
  });
});

describe('addresses', () => {
  it('keeps exactly one default', async () => {
    const person = await tools.newCustomer();
    const second = await person.send('post', '/customer/addresses', { ...homeAddress, label: 'office', isDefault: true });
    let list = (await person.get('/customer/addresses')).body.data;
    expect(list.map((a: { label: string; isDefault: boolean }) => [a.label, a.isDefault])).toEqual([['office', true], ['home', false]]);
    await person.send('delete', `/customer/addresses/${second.body.data.id}`);
    list = (await person.get('/customer/addresses')).body.data;
    expect(list).toHaveLength(1);
    expect(list[0].isDefault).toBe(true);
  });

  it('edits only what was sent, and clears a field that was emptied', async () => {
    const url = `/customer/addresses/${ravi.addressId}`;
    expect((await ravi.send('patch', url, { line1: 'Road 10' })).body.data).toMatchObject({ line1: 'Road 10', line2: 'Banjara Hills' });
    expect((await ravi.send('patch', url, { line2: '' })).body.data).not.toHaveProperty('line2');
    expect((await ravi.send('patch', url, { latitude: 17.4 })).status).toBe(400);
  });

  it('refuses places we do not serve and bad details', async () => {
    expect(code(await asha.send('post', '/customer/addresses', { ...homeAddress, latitude: 12.97, longitude: 77.59 }))).toEqual([422, 'OUTSIDE_SERVICE_AREA']);
    expect(code(await asha.send('post', '/customer/addresses', { ...homeAddress, district: 'Mysuru' }))).toEqual([422, 'OUTSIDE_SERVICE_AREA']);
    const bad = await asha.send('post', '/customer/addresses', { ...homeAddress, pincode: '012345', contactPhone: '123' });
    expect(bad.body.error.fields.map((f: { field: string }) => f.field).toSorted()).toEqual(['contactPhone', 'pincode']);
  });

  it('hides one customer from another', async () => {
    const url = `/customer/addresses/${ravi.addressId}`;
    expect((await asha.send('patch', url, { line1: 'x' })).status).toBe(404);
    expect((await asha.send('delete', url)).status).toBe(404);
    expect((await asha.get(`/pharmacies?addressId=${ravi.addressId}`)).status).toBe(404);
    expect((await asha.order(order(ravi))).status).toBe(404);
  });
});

describe('medicine search', () => {
  const names = async (query: string) =>
    (await api.get(`/medicines?${query}`)).body.data.map((m: { brandName: string }) => m.brandName);

  it('finds by brand, generic name and category, without signing in', async () => {
    expect((await names('q=demofen'))[0]).toBe('Demofen');
    expect(await names('q=paracet')).toEqual(['Demofen', 'Demofen Junior', 'Paracalm']);
    expect(await names('q=hydroxide')).toEqual(['Antadem']);
    expect(await names('category=diabetes&form=tablet')).toHaveLength(4);
    expect(await names('q=zzzz')).toEqual([]);
  });

  it('treats special characters as plain text', async () => {
    for (const q of ['%', '_', "' OR 1=1 --", '+-*"(', '\\']) {
      const res = await api.get(`/medicines?q=${encodeURIComponent(q)}`);
      expect([q, res.status, res.body.data.length]).toEqual([q, 200, 0]);
    }
  });

  it('gives pages without gaps or repeats', async () => {
    const seen: string[] = [];
    let cursor: string | null = '0';
    while (cursor) {
      const res: request.Response = await api.get(`/medicines?limit=7&cursor=${cursor}`);
      seen.push(...res.body.data.map((m: { id: string }) => m.id));
      cursor = res.body.meta.nextCursor;
    }
    expect(seen).toHaveLength(32);
    expect(new Set(seen).size).toBe(32);
  });

  it('shows the rule, honest availability and alternatives', async () => {
    const one = (await api.get(`/medicines/${medicine('1')}`)).body.data;
    expect(one).toMatchObject({ prescriptionRule: 'not_required', listedNearby: true });
    expect((await api.get(`/medicines/${medicine('6')}`)).body.data).toMatchObject({ prescriptionRule: 'required', listedNearby: false });
    expect((await api.get(`/medicines/${medicine('6')}/alternatives`)).body.data.map((m: { brandName: string }) => m.brandName)).toEqual(['Amlocalm']);
    expect((await api.get('/medicines/suggestions?q=gluc')).body.data).toHaveLength(2);
    expect((await api.get(`/medicines/${medicine('ZZ')}`)).status).toBe(404);
    expect((await api.get('/medicine-categories')).body.data).toHaveLength(8);
    expect((await api.get('/service-areas')).body.data[0].districts).toContain('Hyderabad');
  });
});

describe('files', () => {
  it('accepts a real picture, lets only its owner open it, and records each opening of a prescription', async () => {
    const file = await asha.upload();
    expect([file.put.status, file.done.status, file.done.body.data.status]).toEqual([200, 200, 'ready']);
    expect((await ravi.get(`/files/${file.id}/link`)).status).toBe(404);
    expect((await ravi.send('post', `/files/${file.id}/complete`)).status).toBe(404);
    const link = await asha.get(`/files/${file.id}/link`);
    const opened = await request(api.app).get(new URL(link.body.data.url).pathname);
    expect(opened.body).toEqual(PNG);
    expect(opened.headers['content-security-policy']).toContain('sandbox');
    expect(await api.one("SELECT COUNT(*) AS n FROM audit_logs WHERE action = 'prescription.view' AND actor_id = ?", [asha.user.id])).toEqual({ n: 1 });
  });

  it('refuses a disguised file and removes it', async () => {
    const file = await asha.upload('prescription', Buffer.from('<script>alert(1)</script>'), 'image/png');
    expect(code(file.done)).toEqual([422, 'FILE_REJECTED']);
    expect((await asha.get(`/files/${file.id}/link`)).status).toBe(404);
  });

  it('refuses other types and sizes, and an upload that differs from what was declared', async () => {
    const start = (changes: object) => asha.send('post', '/files', { purpose: 'prescription', mimeType: 'image/png', sizeBytes: 100, ...changes });
    expect((await start({ mimeType: 'image/svg+xml' })).status).toBe(400);
    expect((await start({ sizeBytes: 11 * 1024 * 1024 })).status).toBe(400);
    expect((await start({ purpose: 'bill' })).status).toBe(400);
    const good = await start({});
    const url = new URL(good.body.data.uploadUrl).pathname;
    expect((await request(api.app).put(url).set('Content-Type', 'image/png').send(PNG)).status).toBe(403);
    expect(code(await asha.send('post', `/files/${good.body.data.fileId}/complete`))).toEqual([409, 'NOT_UPLOADED']);
  });

  it('does not let the upload link replace a checked file', async () => {
    const file = await asha.upload();
    const other = Buffer.from(PNG).fill(7, 20);
    await request(api.app).put(file.path).set('Content-Type', 'image/png').send(other);
    const link = await asha.get(`/files/${file.id}/link`);
    expect((await request(api.app).get(new URL(link.body.data.url).pathname)).body).toEqual(PNG);
    expect((await request(api.app).put(new URL(link.body.data.url).pathname).set('Content-Type', 'image/png').send(PNG)).status).toBe(403);
    expect((await request(api.app).get(file.path)).status).toBe(403);
  });
});

describe('pharmacies near an address', () => {
  it('lists only eligible ones, nearest first, with how many medicines they list', async () => {
    const far = await tools.addPharmacy({ name: 'Farther Chemists', latitude: 17.4375, longitude: 78.4483, medicines: ['1'] });
    const hidden = await Promise.all([
      tools.addPharmacy({ name: 'Other district', district: 'Rangareddy' }),
      tools.addPharmacy({ name: 'Too far', latitude: 17.55, longitude: 78.4 }),
      tools.addPharmacy({ name: 'Closed for requests' }),
      tools.addPharmacy({ name: 'Expired licence' }),
      tools.addPharmacy({ name: 'Suspended' }),
    ]);
    await api.db.query('UPDATE pharmacies SET is_accepting_requests = 0 WHERE id = ?', [hidden[2]!.id]);
    await api.db.query('UPDATE pharmacies SET licence_expires_on = CURDATE() - INTERVAL 2 DAY WHERE id = ?', [hidden[3]!.id]);
    await api.db.query("UPDATE pharmacies SET verification_status = 'suspended' WHERE id = ?", [hidden[4]!.id]);

    const res = await asha.get(`/pharmacies?addressId=${asha.addressId}&medicineIds=${medicine('1')},${medicine('5')}`);
    expect(res.body.data.map((p: { id: string; listedItems: number }) => [p.id, p.listedItems])).toEqual([
      [near.publicId, 2],
      [far.publicId, 1],
    ]);
    expect(res.body.data[0].distanceMeters).toBeGreaterThan(1500);
    expect(JSON.stringify(res.body)).not.toMatch(/licence|phone|email|owner/i);
    expect((await asha.get(`/pharmacies?addressId=${asha.addressId}&q=farther`)).body.data).toHaveLength(1);
    expect(code(await asha.order(order(asha, { selectionMode: 'selected', pharmacyId: hidden[4]!.publicId })))).toEqual([409, 'PHARMACY_NOT_ACCEPTING']);
  });

  it('is only for customers', async () => {
    const pharmacy = tools.as((await api.signIn(near.owner)).token);
    expect(code(await pharmacy.get(`/pharmacies?addressId=${asha.addressId}`))).toEqual([403, 'WRONG_ROLE']);
    expect(code(await pharmacy.get('/customer/requests'))).toEqual([403, 'WRONG_ROLE']);
    expect((await api.get('/pharmacies')).status).toBe(401);
  });
});

describe('medicine requests', () => {
  it('sends a nearby request, with names and rules from our list and not from the browser', async () => {
    const res = await asha.order(order(asha, { items: [{ medicineId: medicine('1'), medicineName: 'Something else', strength: '9 g', quantity: 2 }] }));
    expect(res.status).toBe(201);
    expect(res.body.data).toMatchObject({
      status: 'finding_pharmacy',
      selectionMode: 'nearby',
      canCancel: true,
      items: [{ medicineName: 'Demofen', strength: '500 mg', quantity: 2, unit: 'strip of 10' }],
      timeline: [{ status: 'submitted', label: 'Request sent' }, { status: 'finding_pharmacy', label: 'Finding a pharmacy' }],
      delivery: { address: 'Road 12, Banjara Hills, Hyderabad, Telangana 500034' },
    });
    expect(res.body.data.requestNumber).toMatch(/^PC-\d{6}-[2-9A-Z]{5}$/);
  });

  it('asks only the chosen pharmacy', async () => {
    const res = await asha.order(order(asha, { selectionMode: 'selected', pharmacyId: near.publicId }));
    expect(res.body.data.pharmacy).toMatchObject({ id: near.publicId, name: 'Near Chemists' });
    const [asked] = await api.db.query(
      'SELECT b.pharmacy_id, b.status FROM request_broadcasts b JOIN medicine_requests r ON r.id = b.request_id WHERE r.public_id = ?',
      [res.body.data.id],
    );
    expect(asked).toEqual([{ pharmacy_id: near.id, status: 'open' }]);
  });

  it('needs a prescription for a restricted medicine, also when its name is typed', async () => {
    const needed = [422, 'PRESCRIPTION_REQUIRED'];
    expect(code(await asha.order(order(asha, { items: [restricted] })))).toEqual(needed);
    expect(code(await asha.order(order(asha, { items: [{ medicineName: 'metformin 500', quantity: 1 }] })))).toEqual(needed);
    const file = await asha.upload();
    const res = await asha.order(order(asha, { items: [restricted], prescriptions: [paper(file.id)] }));
    expect(res.body.data.prescriptions).toMatchObject([{ fileId: file.id, patientName: 'Asha Rao', issuedOn: '2026-12-01' }]);
  });

  it('never accepts a medicine that cannot be sold online', async () => {
    const file = await asha.upload();
    for (const item of [{ medicineId: medicine('10'), medicineName: 'Morphidem' }, { medicineName: 'morphine tablets' }]) {
      const res = await asha.order(order(asha, { items: [{ ...item, quantity: 1 }], prescriptions: [paper(file.id)] }));
      expect(code(res)).toEqual([422, 'MEDICINE_NOT_ORDERABLE']);
      expect(res.body.error.fields[0].field).toBe('items.0');
    }
  });

  it('does not accept a used, unchecked or foreign prescription', async () => {
    const unusable = [422, 'FILE_NOT_USABLE'];
    const send = (fileId: string) => asha.order(order(asha, { items: [restricted], prescriptions: [paper(fileId)] }));
    const file = await asha.upload();
    const both = await Promise.all([send(file.id), send(file.id)]); // at the same moment
    expect(both.map((res) => res.status).toSorted()).toEqual([201, 422]);
    expect(code(await send((await ravi.upload()).id))).toEqual(unusable);
    expect(code(await send((await asha.upload('reference')).id))).toEqual(unusable);
    const unfinished = await asha.send('post', '/files', { purpose: 'prescription', mimeType: 'image/png', sizeBytes: 9 });
    expect(code(await send(unfinished.body.data.fileId))).toEqual(unusable);
  });

  it('makes one request when the button is pressed many times', async () => {
    const key = crypto.randomUUID();
    const body = order(asha, { items: [restricted], prescriptions: [paper((await asha.upload()).id)] });
    const replies = await Promise.all(Array.from({ length: 5 }, () => asha.order(body, key)));
    expect(replies.map((res) => res.status).toSorted()).toEqual([200, 200, 200, 200, 201]);
    expect(new Set(replies.map((res) => res.body.data?.id)).size).toBe(1);
    expect(replies.filter((res) => res.status === 201)).toHaveLength(1);
    expect((await ravi.order(order(ravi), key)).status).toBe(201); // another person's key is separate
  });

  it('checks the details', async () => {
    const bad = async (changes: object) => (await asha.order(order(asha, changes))).status;
    const item = { medicineName: 'Demofen', quantity: 1 };
    expect(await bad({ items: [] })).toBe(400);
    expect(await bad({ items: [{ ...item, quantity: 0 }] })).toBe(400);
    expect(await bad({ items: [{ ...item, quantity: 1.5 }] })).toBe(400);
    expect(await bad({ items: [restricted, restricted] })).toBe(400);
    expect(await bad({ selectionMode: 'selected' })).toBe(400);
    expect(await bad({ prescriptions: [{ ...paper(medicine('1')), issuedOn: '2999-01-01' }] })).toBe(400);
    expect((await asha.send('post', '/customer/requests', order(asha))).status).toBe(400); // no key
  });

  it('is private to its customer', async () => {
    const { id } = (await asha.order(order(asha))).body.data;
    expect((await ravi.get(`/customer/requests/${id}`)).status).toBe(404);
    expect((await ravi.send('post', `/customer/requests/${id}/cancel`, { reason: 'x' })).status).toBe(404);
    expect((await ravi.send('post', `/customer/requests/${id}/reorder`)).status).toBe(404);
  });

  it('keeps the address of an order when the saved address changes', async () => {
    const person = await tools.newCustomer();
    const { id } = (await person.order(order(person))).body.data;
    await person.send('patch', `/customer/addresses/${person.addressId}`, { line1: 'Moved away' });
    await person.send('delete', `/customer/addresses/${person.addressId}`);
    expect((await person.get(`/customer/requests/${id}`)).body.data.delivery.address).toContain('Road 12');
  });

  it('cancels before paying, closes the pharmacy inbox, and refuses after that', async () => {
    const { id } = (await asha.order(order(asha, { selectionMode: 'selected', pharmacyId: near.publicId }))).body.data;
    const done = await asha.send('post', `/customer/requests/${id}/cancel`, { reason: 'Found it at home' });
    expect(done.body.data).toMatchObject({ status: 'cancelled', canCancel: false, cancellationReason: 'Found it at home' });
    const inbox = await api.one('SELECT b.status FROM request_broadcasts b JOIN medicine_requests r ON r.id = b.request_id WHERE r.public_id = ?', [id]);
    expect(inbox?.status).toBe('closed');
    expect(code(await asha.send('post', `/customer/requests/${id}/cancel`, { reason: 'again' }))).toEqual([409, 'TOO_LATE_TO_CANCEL']);

    const next = (await asha.order(order(asha))).body.data.id;
    await api.db.query("UPDATE medicine_requests SET status = 'rider_assigned' WHERE public_id = ?", [next]);
    expect(code(await asha.send('post', `/customer/requests/${next}/cancel`, { reason: 'late' }))).toEqual([409, 'TOO_LATE_TO_CANCEL']);
    const file = await asha.upload();
    expect(code(await asha.send('post', `/customer/requests/${next}/prescriptions`, paper(file.id)))).toEqual([409, 'WRONG_STATUS']);
  });

  it('adds a prescription later, and chooses again only after a refusal', async () => {
    const { id } = (await asha.order(order(asha, { selectionMode: 'selected', pharmacyId: near.publicId }))).body.data;
    const file = await asha.upload();
    expect((await asha.send('post', `/customer/requests/${id}/prescriptions`, paper(file.id))).body.data.prescriptions).toHaveLength(1);

    const again = { selectionMode: 'selected', pharmacyId: near.publicId };
    expect(code(await asha.send('post', `/customer/requests/${id}/change-pharmacy`, again))).toEqual([409, 'WRONG_STATUS']);
    await api.db.query("UPDATE medicine_requests SET status = 'pharmacy_declined' WHERE public_id = ?", [id]);
    expect((await asha.send('post', `/customer/requests/${id}/change-pharmacy`, again)).body.data.status).toBe('submitted');
    const [rounds] = await api.db.query(
      'SELECT round_number, b.status FROM request_broadcasts b JOIN medicine_requests r ON r.id = b.request_id WHERE r.public_id = ? ORDER BY 1',
      [id],
    );
    expect(rounds).toEqual([{ round_number: 1, status: 'closed' }, { round_number: 2, status: 'open' }]);
  });

  it('lists newest first in pages, and offers the items again without the prescription', async () => {
    const person = await tools.newCustomer();
    const file = await person.upload();
    const ids: string[] = [];
    for (const items of [[restricted], [{ medicineName: 'Demofen', quantity: 1 }], [{ medicineName: 'Cotton', quantity: 3 }]]) {
      const prescriptions = items[0] === restricted ? [paper(file.id)] : [];
      ids.unshift((await person.order(order(person, { items, prescriptions }))).body.data.id);
    }
    const first = await person.get('/customer/requests?limit=2');
    const second = await person.get(`/customer/requests?limit=2&cursor=${first.body.meta.nextCursor}`);
    expect([...first.body.data, ...second.body.data].map((r: { id: string }) => r.id)).toEqual(ids);
    expect(second.body.meta.nextCursor).toBeNull();
    expect((await person.get('/customer/requests?status=finished')).body.data).toEqual([]);

    const draft = (await person.send('post', `/customer/requests/${ids[2]}/reorder`)).body.data;
    expect(draft).toMatchObject({ prescriptionNeeded: true, skippedNames: [], items: [{ medicineName: 'Glucodem', prescriptionRule: 'required' }] });
    expect(JSON.stringify(draft)).not.toContain(file.id);
  });
});

describe('closing an account', () => {
  it('waits for open requests, then removes what identifies the person and keeps the order', async () => {
    const person = await tools.newCustomer();
    const unused = await person.upload();
    const { id } = (await person.order(order(person))).body.data;
    expect(code(await person.send('delete', '/me', { currentPassword: 'wrong password' }))).toEqual([400, 'WRONG_PASSWORD']);
    expect(code(await person.send('delete', '/me', { currentPassword: PASSWORD }))).toEqual([409, 'ACTIVE_ORDERS']);
    await person.send('post', `/customer/requests/${id}/cancel`, { reason: 'leaving' });
    expect((await person.send('delete', '/me', { currentPassword: PASSWORD })).status).toBe(200);

    expect((await person.get('/me')).status).toBe(401);
    expect(await api.one('SELECT full_name, phone, email, password_hash, status FROM users WHERE id = ?', [person.user.id])).toEqual({
      full_name: 'Deleted account', phone: null, email: null, password_hash: null, status: 'deleted',
    });
    expect((await api.one('SELECT line1 FROM customer_addresses WHERE user_id = ?', [person.user.id]))?.line1).toBe('Deleted');
    expect(await api.one('SELECT id FROM files WHERE public_id = ?', [unused.id])).toBeUndefined();
    expect(await api.one('SELECT status FROM medicine_requests WHERE public_id = ?', [id])).toEqual({ status: 'cancelled' });
    expect(code(await api.post('/auth/login', { identifier: person.user.email, password: PASSWORD }))).toEqual([401, 'BAD_CREDENTIALS']);
  });

  it('is not offered to other roles', async () => {
    const pharmacy = tools.as((await api.signIn(near.owner)).token);
    expect(code(await pharmacy.send('delete', '/me', { currentPassword: PASSWORD }))).toEqual([403, 'CONTACT_SUPPORT']);
  });
});
