import type { Response } from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { settleOverdue } from '../../src/services/reservation.service.js';
import { startApi } from '../helpers/api.js';
import { customerTools, medicine } from '../helpers/customer.js';

type Api = Awaited<ReturnType<typeof startApi>>;
type Tools = Awaited<ReturnType<typeof customerTools>>;
type Customer = Awaited<ReturnType<Tools['newCustomer']>>;
type Call = ReturnType<Tools['as']>;

let api: Api;
let tools: Tools;
let asha: Customer;
let admin: Call;

const code = (res: Response) => [res.status, res.body.error?.code];
const inDays = (days: number) => new Date(Date.now() + days * 86_400_000).toISOString().slice(0, 10);

beforeAll(async () => {
  api = await startApi();
  tools = await customerTools(api);
  asha = await tools.newCustomer();
  admin = tools.as((await api.signIn(await api.addUser('admin'))).token);
});
afterAll(() => api.stop());

async function newPharmacy(changes: Parameters<Tools['addPharmacy']>[0] = {}) {
  const pharmacy = await tools.addPharmacy(changes);
  return { ...pharmacy, ...tools.as((await api.signIn(pharmacy.owner)).token) };
}
type Pharmacy = Awaited<ReturnType<typeof newPharmacy>>;

const simple = { medicineId: medicine('1'), medicineName: 'Demofen', quantity: 2, allowSubstitute: true, notes: 'For my mother' };
const restricted = { medicineId: medicine('5'), medicineName: 'Glucodem', quantity: 1 };

/** Sends a request to one pharmacy and returns its ID. */
async function ask(pharmacy: Pharmacy, items: object[] = [simple], prescriptionFiles: string[] = []) {
  await api.clearLimits();
  const res = await asha.order({
    addressId: asha.addressId,
    selectionMode: 'selected',
    pharmacyId: pharmacy.publicId,
    instructions: 'Ring the bell twice',
    items,
    prescriptions: prescriptionFiles.map((fileId) => ({ fileId, patientName: 'Asha Rao', prescriberName: 'Dr Mehta', issuedOn: '2026-12-01' })),
  });
  expect(res.status, JSON.stringify(res.body)).toBe(201);
  return res.body.data.id as string;
}

const reserve = async (pharmacy: Pharmacy, requestId: string) =>
  (await pharmacy.send('post', `/pharmacy/requests/${requestId}/reserve`)).body.data.id as string;

const line = (changes: object = {}) => ({ lineType: 'requested', requestItemId: '1', quantity: 2, mrp: '50', unitPrice: '45', taxPercent: 5, ...changes });
const draft = (pharmacy: Pharmacy, reservationId: string, items: object[] = [line()], more: object = {}) =>
  pharmacy.send('post', `/pharmacy/reservations/${reservationId}/quotations`, { items, ...more });

/** Reserves, writes and sends a quotation. */
async function quote(pharmacy: Pharmacy, requestId: string, items?: object[]) {
  const reservationId = await reserve(pharmacy, requestId);
  const written = await draft(pharmacy, reservationId, items);
  expect(written.status, JSON.stringify(written.body)).toBe(201);
  const sent = await pharmacy.send('post', `/pharmacy/quotations/${written.body.data.id}/submit`);
  expect(sent.status, JSON.stringify(sent.body)).toBe(200);
  return { reservationId, quotation: sent.body.data };
}

const requestOf = async (id: string) => (await asha.get(`/customer/requests/${id}`)).body.data;
const letTimeRunOut = (reservationId: string) =>
  api.db.query('UPDATE pharmacy_request_reservations SET expires_at = NOW(3) - INTERVAL 1 SECOND WHERE public_id = ?', [reservationId]);

describe('registration and approval', () => {
  const details = {
    name: 'Asha Medicals',
    ownerName: 'Ravi Kumar',
    contactPhone: '9876500001',
    contactEmail: 'shop@example.com',
    licenceNumber20: 'ts/hyd/20-1001',
    licenceExpiresOn: inDays(400),
    pharmacistName: 'Meena Iyer',
    pharmacistRegistration: 'TS-12345',
    line1: 'Shop 4, Main Road',
    city: 'Hyderabad',
    district: 'Hyderabad',
    state: 'Telangana',
    pincode: '500016',
    latitude: 17.4375,
    longitude: 78.4483,
    openingHours: { mon: [['09:00', '21:00']] },
  };
  let shop: Call;
  let profileId: string;
  const addDocument = async (documentType: string) => {
    const file = await shop.upload('pharmacy_document');
    return shop.send('post', '/pharmacy/documents', { documentType, fileId: file.id });
  };
  const decide = (decision: string, reason?: string) => admin.send('post', `/admin/pharmacies/${profileId}/decision`, { decision, reason });
  const review = (id: string, decision = 'approved', reason?: string) =>
    admin.send('post', `/admin/documents/pharmacy/${id}/review`, { decision, reason });

  beforeAll(async () => {
    shop = tools.as((await api.signIn(await api.addUser('pharmacy'))).token);
  });

  it('saves the business, and refuses bad details and a licence used elsewhere', async () => {
    expect(code(await shop.get('/pharmacy/profile'))).toEqual([404, 'NO_PROFILE']);
    expect(code(await shop.send('put', '/pharmacy/profile', { ...details, licenceNumber20: null }))).toEqual([400, 'VALIDATION_FAILED']);
    expect(code(await shop.send('put', '/pharmacy/profile', { ...details, licenceExpiresOn: '2020-01-01' }))).toEqual([400, 'VALIDATION_FAILED']);
    expect(code(await shop.send('put', '/pharmacy/profile', { ...details, verificationStatus: 'approved' }))).toEqual([400, 'VALIDATION_FAILED']);
    const saved = await shop.send('put', '/pharmacy/profile', details);
    expect(saved.body.data).toMatchObject({
      verificationStatus: 'draft',
      isAcceptingRequests: false,
      licenceNumber20: 'TS/HYD/20-1001',
      requiredDocuments: ['drug_licence_20', 'pharmacist_registration'],
    });
    profileId = saved.body.data.id;

    const other = tools.as((await api.signIn(await api.addUser('pharmacy'))).token);
    expect(code(await other.send('put', '/pharmacy/profile', details))).toEqual([409, 'LICENCE_IN_USE']);
  });

  it('takes no orders before approval, and is sent only with every document', async () => {
    expect(code(await shop.send('put', '/pharmacy/accepting-requests', { accepting: true }))).toEqual([403, 'NOT_APPROVED']);
    const early = await shop.send('post', '/pharmacy/submit');
    expect(code(early)).toEqual([409, 'DOCUMENTS_MISSING']);
    expect(early.body.error.fields.map(({ field }: { field: string }) => field)).toEqual(['drug_licence_20', 'pharmacist_registration']);
    expect((await addDocument('drug_licence_20')).status).toBe(201);
    expect((await addDocument('pharmacist_registration')).status).toBe(201);
    expect((await shop.send('post', '/pharmacy/submit')).body.data.verificationStatus).toBe('submitted');
  });

  it('is approved only after each document, by an administrator, who may open the files', async () => {
    expect((await admin.get('/admin/pharmacies?status=submitted')).body.data.map(({ id }: { id: string }) => id)).toEqual([profileId]);
    expect(code(await decide('approve'))).toEqual([409, 'DOCUMENTS_NOT_APPROVED']);
    const { documents } = (await admin.get(`/admin/pharmacies/${profileId}`)).body.data;
    expect((await admin.get(`/files/${documents[0].id}/link`)).status).toBe(200);
    expect(code(await asha.get(`/files/${documents[0].id}/link`))[0]).toBe(404);

    expect(code(await review(documents[0].id, 'rejected'))).toEqual([400, 'VALIDATION_FAILED']);
    for (const { id } of documents) expect((await review(id)).body.data.status).toBe('approved');
    expect((await decide('approve')).body.data.verificationStatus).toBe('approved');
    expect(code(await decide('approve'))).toEqual([409, 'WRONG_STATUS']);
    expect((await shop.send('put', '/pharmacy/accepting-requests', { accepting: true })).body.data.isAcceptingRequests).toBe(true);
    expect(await api.one("SELECT COUNT(*) AS n FROM audit_logs WHERE action = 'pharmacy.approve'")).toEqual({ n: 1 });
  });

  it('keeps approval for a new phone number, but not for a new licence or document', async () => {
    const phone = await shop.send('put', '/pharmacy/profile', { ...details, contactPhone: '9876500002' });
    expect(phone.body.data).toMatchObject({ verificationStatus: 'approved', isAcceptingRequests: true });
    const licence = await shop.send('put', '/pharmacy/profile', { ...details, licenceNumber20: 'TS/HYD/20-2002' });
    expect(licence.body.data).toMatchObject({ verificationStatus: 'draft', isAcceptingRequests: false });
  });

  it('can be refused with a reason, and tries again with a new document', async () => {
    await shop.send('post', '/pharmacy/submit');
    expect(code(await decide('reject'))).toEqual([400, 'VALIDATION_FAILED']);
    expect((await decide('reject', 'The licence is hard to read')).body.data.verificationStatus).toBe('rejected');
    expect((await shop.get('/pharmacy/profile')).body.data.statusReason).toBe('The licence is hard to read');
    await addDocument('drug_licence_20');
    expect((await shop.get('/pharmacy/documents')).body.data.filter((d: { documentType: string }) => d.documentType === 'drug_licence_20')).toHaveLength(1);
    expect((await shop.send('post', '/pharmacy/submit')).body.data.verificationStatus).toBe('submitted');
  });

  it('keeps each role to its own pages', async () => {
    const paths = ['/pharmacy/profile', '/pharmacy/inventory', '/pharmacy/requests', '/pharmacy/quotations', '/admin/pharmacies', '/admin/medicines'];
    for (const path of paths) {
      expect((await api.get(path)).status, path).toBe(401);
      expect((await asha.get(path)).status, path).toBe(403);
      expect((await shop.get(path)).status, path).toBe(path.startsWith('/admin') ? 403 : 200);
    }
    expect(code(await shop.send('post', `/admin/pharmacies/${profileId}/decision`, { decision: 'approve' }))[0]).toBe(403);
  });
});

describe('stock', () => {
  let shop: Pharmacy;
  let other: Pharmacy;
  beforeAll(async () => {
    shop = await newPharmacy({ medicines: [] });
    other = await newPharmacy();
  });
  const item = { medicineId: medicine('1'), mrp: '50', price: '45.5', taxPercent: 5 };

  it('counts only batches that have not expired, and replaces a counted batch', async () => {
    const added = await shop.send('post', '/pharmacy/inventory', { ...item, batches: [{ batchNumber: 'b1', expiresOn: inDays(30), quantity: 7 }] });
    expect(added.body.data).toMatchObject({ price: '45.50', stock: 7, medicine: { brandName: 'Demofen' } });
    const { id } = added.body.data;
    const batch = (body: object) => shop.send('put', `/pharmacy/inventory/${id}/batches`, body);
    expect((await batch({ batchNumber: 'B1', expiresOn: inDays(30), quantity: 5 })).body.data.stock).toBe(5);
    expect((await batch({ batchNumber: 'B2', expiresOn: inDays(300), quantity: 20 })).body.data.stock).toBe(25);
    expect(code(await batch({ batchNumber: 'OLD', expiresOn: inDays(-2), quantity: 1 }))).toEqual([422, 'BATCH_EXPIRED']);
    await api.db.query("UPDATE pharmacy_medicine_batches SET expires_on = '2026-01-01' WHERE batch_number = 'B2'");
    const [listed] = (await shop.get('/pharmacy/inventory?filter=low')).body.data;
    expect(listed).toMatchObject({ id, stock: 5 });
    expect(listed.batches.map((b: { isExpired: boolean }) => b.isExpired).sort()).toEqual([false, true]);
    expect((await shop.get('/pharmacy/inventory?filter=expiring')).body.data).toHaveLength(1);
    expect((await shop.get('/pharmacy/inventory?q=allerdem')).body.data).toHaveLength(0);
  });

  it('refuses a price above the MRP, a second listing and a banned medicine', async () => {
    const [{ id }] = (await shop.get('/pharmacy/inventory')).body.data;
    expect(code(await shop.send('patch', `/pharmacy/inventory/${id}`, { price: '50.01' }))).toEqual([422, 'PRICE_ABOVE_MRP']);
    expect(code(await shop.send('post', '/pharmacy/inventory', item))).toEqual([409, 'ALREADY_LISTED']);
    expect(code(await shop.send('post', '/pharmacy/inventory', { ...item, medicineId: medicine('10') }))).toEqual([422, 'MEDICINE_NOT_ORDERABLE']);
  });

  it('belongs to one pharmacy, and an item that was removed can return', async () => {
    const [{ id }] = (await shop.get('/pharmacy/inventory')).body.data;
    expect((await other.send('patch', `/pharmacy/inventory/${id}`, { price: '1' })).status).toBe(404);
    expect((await other.send('delete', `/pharmacy/inventory/${id}`)).status).toBe(404);
    expect((await shop.send('delete', `/pharmacy/inventory/${id}`)).status).toBe(200);
    expect((await shop.get('/pharmacy/inventory')).body.data).toEqual([]);
    expect((await shop.send('post', '/pharmacy/inventory', item)).body.data).toMatchObject({ id, isAvailable: true });
  });

  it('proposes a medicine that stays hidden until an administrator sets its rules', async () => {
    const proposal = {
      category: 'pain-and-fever', brandName: 'Newdem', genericName: 'Naproxen', manufacturer: 'Demo Pharma Z',
      dosageForm: 'tablet', strength: '250 mg', packSize: 'strip of 10',
    };
    const res = await shop.send('post', '/pharmacy/medicines', proposal);
    expect(res.body.data).toMatchObject({ status: 'pending_review', prescriptionRule: 'required' });
    expect(code(await shop.send('post', '/pharmacy/medicines', proposal))).toEqual([409, 'MEDICINE_EXISTS']);
    const search = async () => (await api.get('/medicines?q=newdem')).body.data.length;
    expect(await search()).toBe(0);
    expect((await admin.get('/admin/medicines?status=pending_review')).body.data).toHaveLength(1);
    const edit = (body: object) => admin.send('patch', `/admin/medicines/${res.body.data.id}`, body);
    expect(code(await edit({ drugSchedule: 'H', prescriptionRule: 'not_required', status: 'active' }))).toEqual([422, 'RULE_CONFLICTS_WITH_SCHEDULE']);
    expect((await edit({ drugSchedule: 'H', status: 'active' })).body.data.status).toBe('active');
    expect(await search()).toBe(1);
  });
});

describe('requests and reservations', () => {
  let shop: Pharmacy;
  let other: Pharmacy;
  beforeAll(async () => {
    shop = await newPharmacy();
    other = await newPharmacy({ name: 'Other Chemists' });
  });

  it('shows medicines and area first, and the customer only while the request is held', async () => {
    const file = await asha.upload();
    const id = await ask(shop, [simple], [file.id]);
    const view = async () => (await shop.get(`/pharmacy/requests/${id}`)).body.data;
    const secrets = ['Asha Rao', 'For my mother', 'Ring the bell', file.id];
    const everSecret = ['98765', 'Road 12', 'Banjara'];

    const before = JSON.stringify([await view(), (await shop.get('/pharmacy/requests')).body.data]);
    for (const secret of [...secrets, ...everSecret]) expect(before).not.toContain(secret);
    expect(await view()).toMatchObject({ tab: 'new', hasPrescription: true, area: 'Hyderabad 500034', items: [{ medicineName: 'Demofen', quantity: 2 }] });
    expect((await shop.get(`/files/${file.id}/link`)).status).toBe(404);

    const reservationId = await reserve(shop, id);
    expect((await view()).statusLabel).toBe('Accepted by you');
    const during = JSON.stringify(await view());
    for (const secret of secrets) expect(during).toContain(secret);
    for (const secret of everSecret) expect(during).not.toContain(secret);
    expect((await shop.get(`/files/${file.id}/link`)).status).toBe(200);
    expect((await other.get(`/files/${file.id}/link`)).status).toBe(404);
    expect((await other.get(`/pharmacy/requests/${id}`)).status).toBe(404);

    await shop.send('post', `/pharmacy/reservations/${reservationId}/release`, { reason: 'Out of stock' });
    const after = await view();
    expect(after).toMatchObject({ tab: 'closed', statusLabel: 'Closed' });
    for (const secret of secrets) expect(JSON.stringify(after)).not.toContain(secret);
    expect((await shop.get(`/files/${file.id}/link`)).status).toBe(404);
    expect(await requestOf(id)).toMatchObject({ status: 'pharmacy_declined', canChangePharmacy: true, statusNote: 'The pharmacy cannot supply this order: Out of stock' });
  });

  it('gives a request to exactly one pharmacy, however many ask at once', async () => {
    const id = await ask(shop);
    // A second invitation, as in a nearby search.
    await api.db.query(
      `INSERT INTO request_broadcasts (request_id, pharmacy_id, round_number, distance_meters)
       SELECT id, ?, 1, 900 FROM medicine_requests WHERE public_id = ?`,
      [other.id, id],
    );
    const tries = await Promise.all([shop, other, shop, other, shop, other].map((who) => who.send('post', `/pharmacy/requests/${id}/reserve`)));
    const won = tries.filter(({ status }) => status < 300);
    expect(won.map(({ status }) => status).sort()).toEqual([200, 200, 201]);
    expect(new Set(won.map(({ body }) => body.data.id)).size).toBe(1);
    expect(tries.filter(({ status }) => status === 409)).toHaveLength(3);
    expect(await api.one('SELECT COUNT(*) AS n FROM pharmacy_request_reservations v JOIN medicine_requests r ON r.id = v.request_id WHERE r.public_id = ?', [id])).toEqual({ n: 1 });
  });

  it('lets a pharmacy decline with a reason the customer can read', async () => {
    const id = await ask(shop);
    expect(code(await shop.send('post', `/pharmacy/requests/${id}/decline`, {}))).toEqual([400, 'VALIDATION_FAILED']);
    expect((await shop.send('post', `/pharmacy/requests/${id}/decline`, { reason: 'Closing early' })).status).toBe(200);
    expect(await requestOf(id)).toMatchObject({ status: 'pharmacy_declined', statusNote: 'The pharmacy declined: Closing early' });
    expect(code(await shop.send('post', `/pharmacy/requests/${id}/reserve`))).toEqual([409, 'NO_LONGER_AVAILABLE']);
  });

  it('ends a reservation when its time runs out, and keeps it as history', async () => {
    const id = await ask(shop);
    const reservationId = await reserve(shop, id);
    expect((await requestOf(id)).answerBefore).toBeDefined();
    await letTimeRunOut(reservationId);
    expect(code(await draft(shop, reservationId))).toEqual([410, 'RESERVATION_EXPIRED']);
    expect(await requestOf(id)).toMatchObject({ status: 'pharmacy_declined', statusNote: 'The pharmacy did not send a quotation in time' });
    expect(await api.one('SELECT status FROM pharmacy_request_reservations WHERE public_id = ?', [reservationId])).toEqual({ status: 'expired' });
    const again = await asha.send('post', `/customer/requests/${id}/change-pharmacy`, { selectionMode: 'selected', pharmacyId: other.publicId });
    expect(again.body.data.status).toBe('submitted');
    await reserve(other, id);
    expect((await other.get(`/pharmacy/requests/${id}`)).body.data.reservation.attemptNumber).toBe(2);
  });

  it('closes every overdue reservation in one sweep, once', async () => {
    const id = await ask(shop);
    await letTimeRunOut(await reserve(shop, id));
    await Promise.all([settleOverdue(api, {}), settleOverdue(api, {}), settleOverdue(api, {})]);
    expect((await requestOf(id)).timeline.filter(({ status }: { status: string }) => status === 'pharmacy_declined')).toHaveLength(1);
  });

  it('limits how many unanswered requests one pharmacy may hold', async () => {
    const busy = await newPharmacy();
    await api.db.query("UPDATE platform_settings SET setting_value = '1' WHERE setting_key = 'reservation.max_open_per_pharmacy'");
    const [first, second] = [await ask(busy), await ask(busy)];
    await reserve(busy, first);
    expect(code(await busy.send('post', `/pharmacy/requests/${second}/reserve`))).toEqual([429, 'TOO_MANY_RESERVATIONS']);
    await api.db.query("UPDATE platform_settings SET setting_value = '10' WHERE setting_key = 'reservation.max_open_per_pharmacy'");
  });

  it('stops a suspended pharmacy at once and frees its requests', async () => {
    const bad = await newPharmacy();
    const id = await ask(bad);
    const waiting = await ask(bad);
    const reservationId = await reserve(bad, id);
    await admin.send('post', `/admin/pharmacies/${bad.publicId}/decision`, { decision: 'suspend', reason: 'Complaint' });
    expect((await requestOf(id)).status).toBe('pharmacy_declined');
    expect(code(await draft(bad, reservationId))).toEqual([403, 'NOT_APPROVED']);
    expect(code(await bad.send('post', `/pharmacy/requests/${waiting}/reserve`))).toEqual([403, 'NOT_APPROVED']);
    expect((await bad.send('put', '/pharmacy/accepting-requests', { accepting: true })).status).toBe(403);
  });

  it('counts the work on the dashboard', async () => {
    const quiet = await newPharmacy();
    await ask(quiet);
    await reserve(quiet, await ask(quiet));
    const { data } = (await quiet.get('/pharmacy/dashboard')).body;
    expect(data).toMatchObject({ newRequests: 1, accepted: 1 });
  });
});

describe('quotations', () => {
  let shop: Pharmacy;
  let other: Pharmacy;
  beforeAll(async () => {
    shop = await newPharmacy({ medicines: ['1', '2', '5'] });
    other = await newPharmacy();
    await api.db.query("UPDATE platform_settings SET setting_value = '100' WHERE setting_key = 'reservation.max_open_per_pharmacy'");
  });

  it('adds up on the server and shows the customer the result', async () => {
    const id = await ask(shop);
    const { quotation } = await quote(shop, id);
    expect(quotation).toMatchObject({ status: 'submitted', medicineTotal: '90.00', deliveryFee: '40.00', platformFee: '5.00', serviceTax: '8.10', grandTotal: '143.10' });
    expect(await requestOf(id)).toMatchObject({ status: 'quotation_pending_approval', quotation: { id: quotation.id, grandTotal: '143.10' } });
    expect(api.codeFor('+919876543210') ?? api.codeFor(asha.user.phone)).toBe('quotation_ready');
  });

  it('does not show a draft to the customer', async () => {
    const id = await ask(shop);
    const written = await draft(shop, await reserve(shop, id));
    expect((await requestOf(id)).quotation).toBeUndefined();
    expect((await asha.get(`/customer/requests/${id}/quotations`)).body.data).toEqual([]);
    expect((await asha.send('post', `/customer/quotations/${written.body.data.id}/accept`, { expectedTotal: '1' })).status).toBe(404);
  });

  it('refuses unfair, unclear or invented lines', async () => {
    const reservationId = await reserve(shop, await ask(shop));
    const attempt = async (items: object[], more?: object) => code(await draft(shop, reservationId, items, more));
    const invalid = [400, 'VALIDATION_FAILED'];
    expect(await attempt([line({ unitPrice: '50.01' })])).toEqual([422, 'PRICE_ABOVE_MRP']);
    expect(await attempt([line({ quantity: 3 })])).toEqual(invalid);
    expect(await attempt([line({ requestItemId: '2' })])).toEqual(invalid);
    expect(await attempt([line(), line()])).toEqual(invalid);
    expect(await attempt([line({ medicineName: 'Something else' })])).toEqual(invalid);
    expect(await attempt([line()], { deliveryFee: '500' })).toEqual(invalid);
    expect(await attempt([line()], { discount: '90.01' })).toEqual(invalid);
    expect((await draft(shop, reservationId, [{ lineType: 'unavailable', requestItemId: '1' }])).status).toBe(201);
    expect(await attempt([line()])).toEqual([409, 'QUOTATION_EXISTS']);
    const [{ id }] = (await shop.get('/pharmacy/quotations?status=draft')).body.data;
    expect(code(await shop.send('post', `/pharmacy/quotations/${id}/submit`))).toEqual([422, 'NOTHING_AVAILABLE']);
    expect((await shop.send('put', `/pharmacy/quotations/${id}`, { items: [line()], discount: '10' })).body.data).toMatchObject({ grandTotal: '133.10' });
  });

  it('works only for the pharmacy that holds the request', async () => {
    const reservationId = await reserve(shop, await ask(shop));
    expect((await draft(other, reservationId)).status).toBe(404);
    const { id } = (await draft(shop, reservationId)).body.data;
    expect((await other.send('post', `/pharmacy/quotations/${id}/submit`)).status).toBe(404);
    expect((await other.send('put', `/pharmacy/quotations/${id}`, { items: [line()] })).status).toBe(404);
  });

  it('needs every prescription checked and one approved before a restricted medicine is quoted', async () => {
    const [one, two] = [await asha.upload(), await asha.upload()];
    const id = await ask(shop, [restricted], [one.id, two.id]);
    const reservationId = await reserve(shop, id);
    const { id: quotationId } = (await draft(shop, reservationId, [line({ quantity: 1 })])).body.data;
    const submit = async () => code(await shop.send('post', `/pharmacy/quotations/${quotationId}/submit`));
    const pharmacist = { pharmacistName: 'Meena Iyer', pharmacistRegistration: 'TS-12345' };
    const review = (fileId: string, body: object) =>
      shop.send('post', `/pharmacy/reservations/${reservationId}/prescriptions/${fileId}/review`, { ...pharmacist, ...body });

    expect(await submit()).toEqual([422, 'PRESCRIPTION_NOT_APPROVED']);
    expect(code(await review(one.id, { decision: 'rejected' }))).toEqual([400, 'VALIDATION_FAILED']);
    expect((await review(one.id, { decision: 'rejected', reason: 'Not readable' })).status).toBe(201);
    expect(await submit()).toEqual([422, 'PRESCRIPTION_NOT_APPROVED']);
    expect((await review(two.id, { decision: 'approved' })).status).toBe(201);
    expect(code(await review(two.id, { decision: 'approved' }))).toEqual([409, 'ALREADY_REVIEWED']);
    expect(await submit()).toEqual([200, undefined]);
  });

  it('follows the rule of a restricted medicine whose name was typed', async () => {
    const file = await asha.upload();
    const reservationId = await reserve(shop, await ask(shop, [{ medicineName: 'metformin 500', quantity: 2 }], [file.id]));
    const { id } = (await draft(shop, reservationId)).body.data;
    expect(code(await shop.send('post', `/pharmacy/quotations/${id}/submit`))).toEqual([422, 'PRESCRIPTION_NOT_APPROVED']);
  });

  const substitute = (changes: object = {}) =>
    line({ lineType: 'substitute', medicineId: medicine('2'), unitPrice: '30', substitutionReason: 'Same contents, in stock', ...changes });

  it('offers a substitute only with permission, and only the same contents', async () => {
    const refused = [422, 'SUBSTITUTION_NOT_ALLOWED'];
    const allowed = await reserve(shop, await ask(shop));
    expect(code(await draft(shop, allowed, [substitute({ medicineId: medicine('3') })]))).toEqual(refused);
    const notAllowed = await reserve(shop, await ask(shop, [{ ...simple, allowSubstitute: false }]));
    expect(code(await draft(shop, notAllowed, [substitute()]))).toEqual(refused);
    const file = await asha.upload();
    const needsPaper = await reserve(shop, await ask(shop, [{ ...restricted, quantity: 2, allowSubstitute: true }], [file.id]));
    expect(code(await draft(shop, needsPaper, [substitute()]))).toEqual(refused);
  });

  it('leaves each substitute to the customer, and charges only for what they keep', async () => {
    const id = await ask(shop, [simple, { medicineName: 'Cotton wool', quantity: 1 }]);
    const { quotation } = await quote(shop, id, [substitute(), line({ requestItemId: '2', quantity: 1, unitPrice: '20' })]);
    expect(quotation).toMatchObject({ medicineTotal: '80.00', grandTotal: '133.10', items: [{ medicineName: 'Paracalm', customerDecision: 'pending' }, {}] });
    const path = `/customer/quotations/${quotation.id}`;
    expect(code(await asha.send('post', `${path}/accept`, { expectedTotal: '133.10' }))).toEqual([422, 'SUBSTITUTIONS_PENDING']);
    expect((await asha.send('post', `${path}/substitutions/2`, { decision: 'rejected' })).status).toBe(404);
    expect((await asha.send('post', `${path}/substitutions/1`, { decision: 'rejected' })).body.data).toMatchObject({ medicineTotal: '20.00', grandTotal: '73.10' });
    expect(code(await asha.send('post', `${path}/accept`, { expectedTotal: '133.10' }))).toEqual([409, 'TOTAL_CHANGED']);
    expect((await asha.send('post', `${path}/accept`, { expectedTotal: '73.10' })).body.data.status).toBe('accepted');
    expect(code(await asha.send('post', `${path}/substitutions/1`, { decision: 'approved' }))).toEqual([409, 'QUOTATION_NOT_OPEN']);
  });

  it('accepts once, however often the button is pressed, and only for the right customer', async () => {
    const id = await ask(shop);
    const { quotation, reservationId } = await quote(shop, id);
    const path = `/customer/quotations/${quotation.id}`;
    const stranger = await tools.newCustomer();
    for (const action of ['accept', 'reject']) {
      expect((await stranger.send('post', `${path}/${action}`, action === 'accept' ? { expectedTotal: '143.10' } : { reason: 'x' })).status).toBe(404);
    }
    expect((await stranger.get(`/customer/requests/${id}/quotations`)).status).toBe(404);
    const tries = await Promise.all([1, 2, 3].map(() => asha.send('post', `${path}/accept`, { expectedTotal: '143.10' })));
    expect(tries.map(({ status }) => status)).toEqual([200, 200, 200]);
    const request = await requestOf(id);
    expect(request).toMatchObject({ status: 'payment_pending', canCancel: true, quotation: { status: 'accepted' } });
    expect(request.timeline.filter(({ status }: { status: string }) => status === 'payment_pending')).toHaveLength(1);
    expect(code(await shop.send('post', `/pharmacy/quotations/${quotation.id}/revise`, { reason: 'More', items: [line()] }))).toEqual([409, 'QUOTATION_NOT_OPEN']);

    await letTimeRunOut(reservationId);
    expect(await requestOf(id)).toMatchObject({ status: 'pharmacy_declined', statusNote: 'The time to pay ran out' });
  });

  it('never both accepts and rejects', async () => {
    const id = await ask(shop);
    const { quotation } = await quote(shop, id);
    const path = `/customer/quotations/${quotation.id}`;
    const both = await Promise.all([
      asha.send('post', `${path}/accept`, { expectedTotal: '143.10' }),
      asha.send('post', `${path}/reject`, { reason: 'Too expensive' }),
    ]);
    expect(both.map(({ status }) => status).sort()).toEqual([200, 409]);
  });

  it('returns a rejected request to the customer, who may ask someone else', async () => {
    const id = await ask(shop);
    const { quotation } = await quote(shop, id);
    const res = await asha.send('post', `/customer/quotations/${quotation.id}/reject`, { reason: 'Too expensive' });
    expect(res.body.data).toMatchObject({ status: 'pharmacy_declined', canChangePharmacy: true });
    expect((await shop.get(`/pharmacy/requests/${id}`)).body.data.quotations[0]).toMatchObject({ status: 'rejected', rejectionReason: 'Too expensive' });
    const next = await asha.send('post', `/customer/requests/${id}/change-pharmacy`, { selectionMode: 'selected', pharmacyId: other.publicId });
    expect(next.body.data).toMatchObject({ status: 'submitted', pharmacy: { name: 'Near Chemists' } });
  });

  it('changes a sent quotation only as a new version, a limited number of times', async () => {
    const id = await ask(shop);
    let { quotation } = await quote(shop, id);
    const first = quotation.id;
    const revise = (unitPrice: string) => shop.send('post', `/pharmacy/quotations/${quotation.id}/revise`, { reason: 'New price', items: [line({ unitPrice })] });
    expect(code(await shop.send('put', `/pharmacy/quotations/${first}`, { items: [line()] }))).toEqual([409, 'NOT_A_DRAFT']);
    for (const price of ['44', '43']) quotation = (await revise(price)).body.data;
    expect(quotation).toMatchObject({ version: 3, status: 'submitted', medicineTotal: '86.00', revisionReason: 'New price' });
    expect(code(await revise('42'))).toEqual([409, 'REVISION_LIMIT']);
    expect(code(await asha.send('post', `/customer/quotations/${first}/accept`, { expectedTotal: '143.10' }))).toEqual([409, 'QUOTATION_NOT_OPEN']);
    const history = (await asha.get(`/customer/requests/${id}/quotations`)).body.data;
    expect(history.map((q: { version: number; status: string }) => [q.version, q.status])).toEqual([[3, 'submitted'], [2, 'superseded'], [1, 'superseded']]);
  });

  it('cannot be accepted after its time, and says so', async () => {
    const id = await ask(shop);
    const { quotation, reservationId } = await quote(shop, id);
    await letTimeRunOut(reservationId);
    expect(code(await asha.send('post', `/customer/quotations/${quotation.id}/accept`, { expectedTotal: '143.10' }))).toEqual([410, 'QUOTATION_EXPIRED']);
    expect((await requestOf(id)).statusNote).toBe('The quotation ran out before it was answered');
  });

  it('is withdrawn when the customer cancels', async () => {
    const id = await ask(shop);
    const { quotation } = await quote(shop, id);
    expect((await asha.send('post', `/customer/requests/${id}/cancel`, { reason: 'Changed my mind' })).body.data.status).toBe('cancelled');
    expect(code(await asha.send('post', `/customer/quotations/${quotation.id}/accept`, { expectedTotal: '143.10' }))).toEqual([409, 'QUOTATION_NOT_OPEN']);
    expect((await shop.get(`/pharmacy/requests/${id}`)).body.data).toMatchObject({ tab: 'closed', quotations: [{ status: 'withdrawn' }] });
  });

  it('is still sent when the text message fails', async () => {
    api.control.failSms = true;
    await quote(shop, await ask(shop));
    api.control.failSms = false;
  });
});
