import type { RowDataPacket } from 'mysql2/promise';
import request, { type Response } from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { insertDemoRider } from '../../src/database/demoRiders.js';
import { searchForAll } from '../../src/services/assignment.service.js';
import { cleanUp } from '../../src/services/cleanup.service.js';
import { switchOffIdle } from '../../src/services/location.service.js';
import { withTransaction } from '../../src/utils/transaction.js';
import { newQrIdentity, qrTextOf } from '../../src/utils/qrToken.js';
import { startApi } from '../helpers/api.js';
import { customerTools, homeAddress, medicine } from '../helpers/customer.js';

type Api = Awaited<ReturnType<typeof startApi>>;
type Tools = Awaited<ReturnType<typeof customerTools>>;
type Call = ReturnType<Tools['as']>;
type Shop = Awaited<ReturnType<Tools['addPharmacy']>> & Call;
type Rider = Call & { id: number; publicId: string; userId: number; phone: string };

let api: Api;
let tools: Tools;
let asha: Awaited<ReturnType<Tools['newCustomer']>>;
let shop: Shop;
let admin: Call;
let riderNumber = 0;

const code = (res: Response) => [res.status, res.body.error?.code];
const ok = (res: Response) => {
  expect(res.status, JSON.stringify(res.body)).toBeLessThan(300);
  return res.body.data;
};
const atShop = { latitude: 17.4254, longitude: 78.4505 };
const atHome = { latitude: homeAddress.latitude, longitude: homeAddress.longitude };
/** A place this many metres north of the pharmacy. */
const north = (meters: number) => ({ latitude: atShop.latitude + meters / 111_195, longitude: atShop.longitude });

beforeAll(async () => {
  api = await startApi();
  tools = await customerTools(api);
  asha = await tools.newCustomer();
  shop = await newShop();
  admin = tools.as((await api.signIn(await api.addUser('admin'))).token);
}, 60_000);
beforeEach(async () => {
  await api.clearLimits(); // also forgets where riders are
  await api.db.query('UPDATE riders SET is_online = 0, online_since = NULL');
  await api.db.query("UPDATE rider_assignments SET status = 'withdrawn' WHERE status = 'offered'");
  await api.db.query("UPDATE rider_assignments SET status = 'released' WHERE status = 'accepted'");
  await api.db.query('UPDATE medicine_requests SET next_rider_round_at = NULL');
  await setting('rider.allocation_strategy', 'offer');
});
afterAll(() => api.stop());

const setting = (key: string, value: unknown) => api.db.query('UPDATE platform_settings SET setting_value = ? WHERE setting_key = ?', [JSON.stringify(value), key]);
async function newShop(): Promise<Shop> {
  const pharmacy = await tools.addPharmacy();
  return { ...pharmacy, ...tools.as((await api.signIn(pharmacy.owner)).token) };
}
/** An approved rider, offline. */
async function newRider(): Promise<Rider> {
  const user = await api.addUser('rider');
  const id = await withTransaction(api.db, (tx) => insertDemoRider(tx, user.id, (riderNumber += 1)));
  const publicId = (await api.one('SELECT public_id FROM riders WHERE id = ?', [id]))!.public_id as string;
  return { ...tools.as((await api.signIn(user)).token), id, publicId, userId: user.id, phone: user.phone };
}
async function online(rider: Rider, place = north(500)) {
  ok(await rider.send('put', '/rider/availability', { online: true, ...place }));
  return rider;
}
const settled = () =>
  vi.waitFor(async () => expect((await api.one("SELECT COUNT(*) AS n FROM payment_webhook_events WHERE status = 'received'"))!.n).toBe(0), { interval: 10 });

/** A paid order at a pharmacy. The search for a rider has begun. */
async function paid(from: Shop = shop) {
  const items = [{ medicineId: medicine('1'), medicineName: 'Demofen', quantity: 1 }];
  const id = ok(await asha.order({ selectionMode: 'selected', pharmacyId: from.publicId, addressId: asha.addressId, items })).id as string;
  const reservationId = ok(await from.send('post', `/pharmacy/requests/${id}/reserve`)).id;
  const line = { lineType: 'requested', requestItemId: '1', quantity: 1, mrp: '50', unitPrice: '45', taxPercent: 5 };
  const draft = ok(await from.send('post', `/pharmacy/reservations/${reservationId}/quotations`, { items: [line] }));
  ok(await from.send('post', `/pharmacy/quotations/${draft.id}/submit`));
  ok(await asha.send('post', `/customer/quotations/${draft.id}/accept`, { expectedTotal: draft.grandTotal }));
  const { providerSession } = ok(await asha.send('post', `/customer/requests/${id}/payments`));
  await request(api.app).post(new URL(providerSession).pathname).type('form').send({ outcome: 'success' });
  await api.delivered();
  await settled();
  return id;
}
async function pack(id: string, from: Shop = shop) {
  ok(await from.send('post', `/pharmacy/orders/${id}/prepare`));
  ok(await from.send('post', `/pharmacy/orders/${id}/bill`, { lines: [{ quotationItemId: '1', batchNumber: 'DEMO-1', expiresOn: await batchExpiry(from), quantity: 1 }] }));
  ok(await from.send('post', `/pharmacy/orders/${id}/ready`));
}
const batchExpiry = async (from: Shop) =>
  (await api.one("SELECT DATE_FORMAT(b.expires_on, '%Y-%m-%d') AS day FROM pharmacy_medicine_batches b JOIN pharmacy_medicines s ON s.id = b.pharmacy_medicine_id WHERE s.pharmacy_id = ? LIMIT 1", [from.id]))!.day as string;

const offersOf = async (rider: Rider) => ok(await rider.get('/rider/offers')) as { id: string; earning: string }[];
const orderOf = async (id: string) => ok(await asha.get(`/customer/requests/${id}`));
const step = (rider: Rider, assignmentId: string, name: string, body: object = {}) => rider.send('post', `/rider/deliveries/${assignmentId}/${name}`, body);
/** What is printed on the wall of a pharmacy. */
async function printedCode(from: Shop) {
  ok(await from.get('/pharmacy/qr'));
  const row = (await api.one("SELECT token_id, key_version FROM pharmacy_qr_codes WHERE pharmacy_id = ? AND status = 'active'", [from.id]))!;
  return qrTextOf({ tokenId: row.token_id, keyVersion: row.key_version });
}
async function accepted(rider?: Rider, from: Shop = shop) {
  const courier = rider ?? (await online(await newRider()));
  const id = await paid(from);
  const [offer] = await offersOf(courier);
  ok(await courier.send('post', `/rider/offers/${offer!.id}/accept`));
  return { id, rider: courier, delivery: offer!.id };
}
async function atPharmacy() {
  const job = await accepted();
  ok(await step(job.rider, job.delivery, 'start'));
  ok(await step(job.rider, job.delivery, 'arrive', north(20)));
  return job;
}
const scan = async (job: { rider: Rider; delivery: string }, qrToken: string, place = north(20)) => step(job.rider, job.delivery, 'scan', { qrToken, ...place });
async function collected() {
  const job = await atPharmacy();
  await pack(job.id);
  ok(await scan(job, await printedCode(shop)));
  ok(await shop.send('post', `/pharmacy/orders/${job.id}/handover`));
  ok(await step(job.rider, job.delivery, 'collect'));
  return job;
}
async function onTheWay() {
  const job = await collected();
  ok(await step(job.rider, job.delivery, 'depart'));
  return { ...job, code: ok(await asha.get(`/customer/requests/${job.id}/delivery-code`)).code as string };
}
const scansOf = async (delivery: string) =>
  (await api.db.query<RowDataPacket[]>(
    'SELECT s.result FROM qr_scan_attempts s JOIN rider_assignments a ON a.request_id = s.request_id WHERE a.public_id = ? ORDER BY s.id',
    [delivery],
  ))[0].map(({ result }) => result as string);

describe('registration', () => {
  const profile = {
    areaName: 'Hyderabad', address: '12 Demo Lane, Ameerpet, Hyderabad 500016', vehicleType: 'motorcycle',
    vehicleNumber: 'TS09AB1234', licenceLast4: '4321', licenceExpiresOn: '2099-05-01',
  };
  const types = ['identity_proof', 'photo', 'driving_licence', 'vehicle_registration', 'vehicle_insurance'];

  it('goes from the form to an approved rider, and only an administrator can approve', async () => {
    const user = await api.addUser('rider');
    const ravi = tools.as((await api.signIn(user)).token);
    expect(code(await ravi.get('/rider/profile'))).toEqual([404, 'NO_PROFILE']);
    expect(code(await ravi.send('put', '/rider/profile', { ...profile, areaName: 'Atlantis' }))).toEqual([422, 'OUTSIDE_SERVICE_AREA']);
    const saved = ok(await ravi.send('put', '/rider/profile', profile));
    expect(saved).toMatchObject({ verificationStatus: 'draft', fullName: 'Test rider', areaName: 'Hyderabad', requiredDocuments: types });
    expect(JSON.stringify(saved)).not.toContain('userId');

    const missing = await ravi.send('post', '/rider/submit');
    expect(code(missing)).toEqual([409, 'DOCUMENTS_MISSING']);
    expect(missing.body.error.fields).toHaveLength(5);
    const files: string[] = [];
    for (const documentType of types) {
      const { id } = await ravi.upload('rider_document');
      ok(await ravi.send('post', '/rider/documents', { documentType, fileId: id, numberLast4: '4321', expiresOn: '2099-05-01' }));
      files.push(id);
    }
    expect(ok(await ravi.send('post', '/rider/submit')).verificationStatus).toBe('submitted');
    expect(code(await ravi.send('put', '/rider/availability', { online: true, ...atShop }))).toEqual([403, 'NOT_APPROVED']);

    const waiting = ok(await admin.get('/admin/riders?status=submitted'));
    expect(waiting).toHaveLength(1);
    const path = `/admin/riders/${waiting[0].id}`;
    expect(code(await admin.send('post', `${path}/decision`, { decision: 'approve' }))).toEqual([409, 'DOCUMENTS_NOT_APPROVED']);
    expect(code(await ravi.send('post', `${path}/decision`, { decision: 'approve' }))).toEqual([403, 'WRONG_ROLE']);
    expect(ok(await admin.get(`/files/${files[0]}/link`)).url).toBeTruthy();
    expect((await shop.get(`/files/${files[0]}/link`)).status).toBe(404);
    for (const file of files) ok(await admin.send('post', `/admin/documents/rider/${file}/review`, { decision: 'approved' }));
    expect(ok(await admin.send('post', `${path}/decision`, { decision: 'approve' })).verificationStatus).toBe('approved');
    expect(api.codeFor(user.phone)).toBe('rider_status');
    expect(ok(await ravi.send('put', '/rider/availability', { online: true, ...atShop })).isOnline).toBe(true);

    // A new address is harmless. A new vehicle needs a new check, and ends the shift.
    expect(ok(await ravi.send('put', '/rider/profile', { ...profile, address: 'Elsewhere 5' }))).toMatchObject({ verificationStatus: 'approved', isOnline: true });
    expect(ok(await ravi.send('put', '/rider/profile', { ...profile, vehicleNumber: 'TS09AB9999' }))).toMatchObject({ verificationStatus: 'draft', isOnline: false });
  });

  it('refuses a vehicle that someone else registered', async () => {
    const rider = await newRider();
    const { vehicle_number: number } = (await api.one('SELECT vehicle_number FROM riders WHERE id = ?', [rider.id]))!;
    const other = tools.as((await api.signIn(await api.addUser('rider'))).token);
    await api.db.query("UPDATE riders SET vehicle_number = 'TS09ZZ0001' WHERE id = ?", [rider.id]);
    expect(number).toMatch(/^TS00DE/);
    expect(code(await other.send('put', '/rider/profile', { ...profile, vehicleNumber: 'TS09ZZ0001' }))).toEqual([409, 'VEHICLE_IN_USE']);
  });

  it('keeps riders out of other areas, and others out of theirs', async () => {
    const rider = await newRider();
    for (const path of ['/pharmacy/qr', '/admin/riders', '/customer/requests']) expect(code(await rider.get(path))).toEqual([403, 'WRONG_ROLE']);
    for (const call of [asha, shop, admin]) expect(code(await call.get('/rider/dashboard'))).toEqual([403, 'WRONG_ROLE']);
    expect((await api.get('/rider/dashboard')).status).toBe(401);
  });
});

describe('availability and positions', () => {
  it('keeps no position of an offline rider', async () => {
    const rider = await newRider();
    const points = [{ ...atShop, recordedAt: new Date().toISOString() }];
    expect(code(await rider.send('post', '/rider/locations', { points }))).toEqual([409, 'RIDER_OFFLINE']);
    await online(rider);
    expect(await api.redis.exists(`riders:position:${rider.id}`)).toBe(1);
    expect(ok(await rider.send('post', '/rider/locations', { points }))).toEqual({ accepted: 1 });
    ok(await rider.send('put', '/rider/availability', { online: false }));
    expect(await api.redis.exists(`riders:position:${rider.id}`)).toBe(0);
    expect(await api.redis.zcard('riders:map')).toBe(0);
    expect((await api.one('SELECT COUNT(*) AS n FROM rider_locations WHERE rider_id = ?', [rider.id]))!.n).toBe(0); // no history without a delivery
  });

  it('ignores impossible jumps, and a phone with a wrong clock', async () => {
    const rider = await online(await newRider());
    const send = async (place: object, recordedAt: Date) => ok(await rider.send('post', '/rider/locations', { points: [{ ...place, recordedAt: recordedAt.toISOString() }] })).accepted;
    expect(await send({ latitude: 19.07, longitude: 72.87 }, new Date())).toBe(0); // Mumbai, a moment later
    expect(await send(north(510), new Date('2020-01-01T00:00:00Z'))).toBe(1);
    const saved = JSON.parse((await api.redis.get(`riders:position:${rider.id}`))!);
    expect(Date.now() - saved.at).toBeLessThan(5_000);
  });

  it('switches off a rider whose page was closed', async () => {
    const [gone, busy] = [await online(await newRider()), await online(await newRider())];
    await api.db.query('UPDATE riders SET online_since = NOW(3) - INTERVAL 1 HOUR WHERE id IN (?, ?)', [gone.id, busy.id]);
    await api.redis.del(`riders:position:${gone.id}`);
    expect(await switchOffIdle(api)).toEqual({ switchedOff: 1 });
    expect((await api.one('SELECT is_online FROM riders WHERE id = ?', [gone.id]))!.is_online).toBe(0);
    expect((await api.one('SELECT is_online FROM riders WHERE id = ?', [busy.id]))!.is_online).toBe(1);
  });
});

describe('finding a rider', () => {
  it('offers a paid order to the best riders nearby, without the medicines or the address', async () => {
    const near: Rider[] = [];
    for (const meters of [200, 400, 600, 800]) near.push(await online(await newRider(), north(meters)));
    const far = await online(await newRider(), north(9_000));
    const offline = await newRider();
    const id = await paid();
    const offers = await Promise.all(near.map(offersOf));
    expect(offers.map((list) => list.length)).toEqual([1, 1, 1, 0]); // three at a time, nearest first
    expect(await offersOf(far)).toEqual([]);
    expect(await offersOf(offline)).toEqual([]);
    expect(offers[0]![0]).toMatchObject({ status: 'offered', dropArea: 'Hyderabad 500034', pharmacy: { name: 'Near Chemists' }, earning: '32.00' }); // 80% of 40
    const text = JSON.stringify(offers[0]);
    for (const secret of ['Demofen', 'Asha', '9876543210', 'Road 12']) expect(text).not.toContain(secret);
    expect(await orderOf(id)).toMatchObject({ status: 'paid', canCancel: true });
  });

  it('gives the order to exactly one of many riders who accept at once', async () => {
    await setting('rider.offers_per_round', 12);
    const crowd: Rider[] = [];
    for (let index = 0; index < 12; index += 1) crowd.push(await online(await newRider(), north(100 + index * 20)));
    const id = await paid();
    const offers = await Promise.all(crowd.map(offersOf));
    const answers = await Promise.all(crowd.map((rider, index) => rider.send('post', `/rider/offers/${offers[index]![0]!.id}/accept`)));
    await setting('rider.offers_per_round', 3);
    expect(answers.filter(({ status }) => status === 200)).toHaveLength(1);
    expect(answers.filter((res) => code(res).join() === '409,OFFER_TAKEN')).toHaveLength(11);
    expect(await orderOf(id)).toMatchObject({ status: 'rider_assigned', canCancel: false });
    const live = await api.one("SELECT COUNT(*) AS n FROM rider_assignments a JOIN medicine_requests r ON r.id = a.request_id WHERE r.public_id = ? AND a.status = 'accepted'", [id]);
    expect(live!.n).toBe(1);
    expect(api.inbox.slice(-2).map(({ code: text }) => text)).toEqual(['rider_assigned', 'rider_assigned']);
    const winner = answers.findIndex(({ status }) => status === 200);
    expect((await crowd[winner]!.send('post', `/rider/offers/${offers[winner]![0]!.id}/accept`)).status).toBe(200); // pressed twice
  }, 30_000);

  it('never gives a rider more orders than they may carry, even at the same moment', async () => {
    const rider = await online(await newRider());
    await Promise.all([paid(), paid(), paid()]).catch(() => undefined);
    const offers = await offersOf(rider);
    expect(offers.length).toBeGreaterThan(1);
    const answers = await Promise.all(offers.map(({ id }) => rider.send('post', `/rider/offers/${id}/accept`)));
    expect(answers.filter(({ status }) => status === 200)).toHaveLength(1);
    expect(answers.filter((res) => res.body.error?.code === 'AT_CAPACITY')).toHaveLength(offers.length - 1);
  });

  it('goes further when nobody answers, then alerts an administrator and keeps trying', async () => {
    const [close, middle] = [await online(await newRider(), north(500)), await online(await newRider(), north(3_000))];
    const id = await paid();
    expect(await offersOf(middle)).toEqual([]);
    const timeOut = async () => {
      await api.db.query("UPDATE rider_assignments SET expires_at = NOW(3) - INTERVAL 1 SECOND WHERE status = 'offered'");
      await api.db.query("UPDATE medicine_requests SET next_rider_round_at = NOW(3) WHERE status = 'paid' AND next_rider_round_at IS NOT NULL");
    };
    const [late] = await offersOf(close);
    await timeOut();
    expect(code(await close.send('post', `/rider/offers/${late!.id}/accept`))).toEqual([410, 'OFFER_EXPIRED']);
    await Promise.all([searchForAll(api), searchForAll(api)]); // two servers at once
    expect(await offersOf(close)).toEqual([]);
    const [second] = await offersOf(middle);
    ok(await middle.send('post', `/rider/offers/${second!.id}/reject`, { reason: 'Too far' }));
    // Everyone was asked: the first rider gets another chance, the one who said no does not.
    expect(await offersOf(close)).toHaveLength(1);
    expect(await offersOf(middle)).toEqual([]);
    const board = ok(await admin.get('/admin/deliveries'));
    expect(board.waiting.find((order: { requestId: string }) => order.requestId === id)).toMatchObject({ needsAttention: true, openOffers: 1 });
  });

  it('does nothing until a rider comes online, and does not lose the order', async () => {
    await paid();
    const rider = await online(await newRider());
    await api.db.query("UPDATE medicine_requests SET next_rider_round_at = NOW(3) WHERE status = 'paid' AND next_rider_round_at IS NOT NULL");
    expect(await searchForAll(api)).toEqual({ searches: 1 });
    expect(await offersOf(rider)).toHaveLength(1);
  });

  it('assigns the best rider at once when the setting says so', async () => {
    await setting('rider.allocation_strategy', 'auto');
    const [best, other] = [await online(await newRider(), north(100)), await online(await newRider(), north(1_500))];
    const id = await paid();
    expect((await orderOf(id)).status).toBe('rider_assigned');
    expect(ok(await best.get('/rider/deliveries'))).toMatchObject([{ nextStep: 'start' }]);
    expect(ok(await other.get('/rider/deliveries'))).toEqual([]);
  });

  it('looks for someone else when a rider gives up, and does not ask that rider again', async () => {
    const [first, second] = [await online(await newRider(), north(100)), await newRider()];
    const { id, delivery } = await accepted(first);
    ok(await step(first, delivery, 'start'));
    await online(second, north(900));
    ok(await step(first, delivery, 'release', { reason: 'Flat tyre' }));
    expect((await orderOf(id)).status).toBe('paid');
    expect(await offersOf(first)).toEqual([]);
    expect(await offersOf(second)).toHaveLength(1);
    expect(ok(await first.get('/rider/deliveries?status=cancelled'))).toMatchObject([{ status: 'released', reason: 'Flat tyre' }]);
  });
});

describe('the administrator and riders', () => {
  it('assigns by hand, and moves an order to another rider before the handover', async () => {
    const id = await paid();
    const [one, two] = [await newRider(), await online(await newRider())];
    const assign = (rider: Rider) => admin.send('post', `/admin/requests/${id}/assign-rider`, { riderId: rider.publicId, reason: 'Nobody answered' });
    expect(code(await assign(one))).toEqual([409, 'RIDER_NOT_AVAILABLE']);
    expect(ok(await assign(two))).toMatchObject({ riderId: two.publicId, strategy: 'manual', status: 'accepted' });
    await online(one);
    ok(await assign(one));
    expect(ok(await two.get('/rider/deliveries'))).toEqual([]);
    const [mine] = ok(await one.get('/rider/deliveries'));
    expect(mine.status).toBe('accepted');
    expect(mine).not.toHaveProperty('reason'); // the administrator's note is not for the rider
    expect((await api.one("SELECT COUNT(*) AS n FROM audit_logs WHERE action = 'request.assign_rider'"))!.n).toBe(2);
  });

  it('takes orders from a suspended rider, who then cannot go online', async () => {
    const { id, rider } = await accepted();
    ok(await admin.send('post', `/admin/riders/${rider.publicId}/decision`, { decision: 'suspend', reason: 'Complaints' }));
    expect((await orderOf(id)).status).toBe('paid');
    expect(code(await rider.send('put', '/rider/availability', { online: true, ...atShop }))).toEqual([403, 'NOT_APPROVED']);
    expect(ok(await rider.get('/rider/profile'))).toMatchObject({ verificationStatus: 'suspended', isOnline: false });
  });

  it('can still cancel with a full refund while the package is in the pharmacy, which the customer cannot', async () => {
    const { id, rider } = await atPharmacy();
    expect(code(await asha.send('post', `/customer/requests/${id}/cancel`, { reason: 'Changed my mind' }))).toEqual([409, 'TOO_LATE_TO_CANCEL']);
    ok(await admin.send('post', `/admin/requests/${id}/cancel`, { reason: 'Pharmacy flooded' }));
    expect(await orderOf(id)).toMatchObject({ status: 'cancelled', refunds: [{ status: 'approved' }] });
    expect(ok(await rider.get('/rider/deliveries'))).toEqual([]);
  });

  it('cannot cancel once the package is with the rider', async () => {
    const { id } = await collected();
    expect(code(await admin.send('post', `/admin/requests/${id}/cancel`, { reason: 'Too late' }))).toEqual([409, 'TOO_LATE_TO_CANCEL']);
  });

  it('shows riders on a delivery only, and sets how many orders one may carry', async () => {
    const idle = await online(await newRider());
    const { id } = await accepted(await online(await newRider(), north(50)));
    const live = ok(await admin.get('/admin/riders/live'));
    expect(live).toMatchObject([{ requestId: id, position: { isStale: false } }]);
    expect(ok(await admin.send('patch', `/admin/riders/${idle.publicId}`, { maxActiveDeliveries: 2 })).maxActiveDeliveries).toBe(2);
    expect((await admin.send('patch', `/admin/riders/${idle.publicId}`, { maxActiveDeliveries: 9 })).status).toBe(400);
  });
});

describe('the QR code of a pharmacy', () => {
  it('is an image for the pharmacy, and an administrator sees only its dates', async () => {
    const own = ok(await shop.get('/pharmacy/qr'));
    expect(own.imageUrl).toMatch(/^data:image\/png;base64,/);
    expect(Math.round((new Date(own.expiresAt).getTime() - Date.now()) / 86_400_000)).toBe(180);
    const list = ok(await admin.get(`/admin/pharmacies/${shop.publicId}/qr`));
    expect(list).toMatchObject([{ status: 'active' }]);
    expect(JSON.stringify(list)).not.toMatch(/token|image|PCQR/i);
  });

  it('is accepted only after every check, and every try is saved', async () => {
    const other = await newShop();
    const good = await printedCode(shop);
    const job = await accepted();
    ok(await step(job.rider, job.delivery, 'start'));
    expect(code(await scan(job, good))).toEqual([409, 'WRONG_STATUS']); // not marked as arrived
    expect(code(await step(job.rider, job.delivery, 'arrive', north(900)))).toEqual([422, 'TOO_FAR']);
    ok(await step(job.rider, job.delivery, 'arrive', north(150)));

    expect(code(await scan(job, 'https://example.com'))).toEqual([400, 'QR_INVALID']);
    expect(code(await scan(job, qrTextOf(newQrIdentity())))).toEqual([400, 'QR_INVALID']); // well signed, but never issued
    expect(code(await scan(job, `${good.slice(0, -4)}AAAA`))).toEqual([400, 'QR_INVALID']);
    expect(code(await scan(job, await printedCode(other)))).toEqual([409, 'WRONG_PHARMACY']);
    expect(code(await scan(job, good, north(900)))).toEqual([422, 'TOO_FAR']);
    const stranger = await online(await newRider());
    expect(code(await scan({ ...job, rider: stranger }, good))).toEqual([403, 'NOT_ASSIGNED']);

    await api.clearLimits();
    await api.db.query('UPDATE pharmacy_qr_codes SET expires_at = NOW(3) - INTERVAL 1 DAY WHERE pharmacy_id = ?', [shop.id]);
    expect(code(await scan(job, good))).toEqual([410, 'QR_EXPIRED']);
    const renewed = await shop.send('post', '/pharmacy/qr/reissue', { reason: 'It expired' });
    expect(renewed.status).toBe(201);
    expect(code(await scan(job, good))).toEqual([400, 'QR_INVALID']); // the old print no longer works
    const fresh = await printedCode(shop);
    await api.db.query("UPDATE pharmacies SET verification_status = 'suspended', is_accepting_requests = 0 WHERE id = ?", [shop.id]);
    expect(code(await scan(job, fresh))).toEqual([400, 'QR_INVALID']);
    await api.db.query("UPDATE pharmacies SET verification_status = 'approved', is_accepting_requests = 1 WHERE id = ?", [shop.id]);
    await api.db.query("UPDATE payments p JOIN medicine_requests r ON r.id = p.request_id SET p.status = 'pending' WHERE r.public_id = ?", [job.id]);
    expect(code(await scan(job, fresh))).toEqual([409, 'NOT_PAID']);
    await api.db.query("UPDATE payments p JOIN medicine_requests r ON r.id = p.request_id SET p.status = 'captured' WHERE r.public_id = ?", [job.id]);

    expect(ok(await scan(job, fresh))).toMatchObject({ orderStatus: 'qr_verified', nextStep: 'wait_for_handover' });
    expect((await scan(job, fresh)).status).toBe(200); // scanned twice
    expect(await scansOf(job.delivery)).toEqual([
      'wrong_status', 'invalid', 'invalid', 'invalid', 'wrong_pharmacy', 'too_far', 'expired', 'revoked', 'pharmacy_inactive', 'not_paid', 'success', 'success',
    ]);
    const refused = ok(await admin.get('/admin/qr-scans?result=not_assigned'));
    expect(refused[0]).toMatchObject({ result: 'not_assigned', pharmacyName: 'Near Chemists' });
  }, 30_000);

  it('limits how often one rider can try', async () => {
    const job = await atPharmacy();
    const tries = [];
    for (let index = 0; index < 11; index += 1) tries.push((await scan(job, 'nonsense')).status);
    expect(tries.at(-1)).toBe(429);
  });
});

describe('collection', () => {
  it('needs the scan of the rider, the packed order and the handover of the pharmacy, in this order', async () => {
    const job = await atPharmacy();
    const handOver = () => shop.send('post', `/pharmacy/orders/${job.id}/handover`);
    expect(code(await step(job.rider, job.delivery, 'collect'))).toEqual([409, 'QR_NOT_VERIFIED']);
    expect(code(await handOver())).toEqual([409, 'QR_NOT_VERIFIED']);
    ok(await scan(job, await printedCode(shop)));
    expect(code(await step(job.rider, job.delivery, 'collect'))).toEqual([409, 'HANDOVER_MISSING']);
    expect(code(await handOver())).toEqual([409, 'NOT_PACKED']);
    await pack(job.id);
    const other = await newShop();
    expect((await other.send('post', `/pharmacy/orders/${job.id}/handover`)).status).toBe(404);
    ok(await handOver());
    ok(await handOver()); // pressed twice
    expect(code(await step(job.rider, job.delivery, 'release', { reason: 'Not now' }))).toEqual([409, 'ALREADY_COLLECTED']);
    expect((await asha.get(`/customer/requests/${job.id}/delivery-code`)).body.error.code).toBe('WRONG_STATUS');
    const done = ok(await step(job.rider, job.delivery, 'collect'));
    expect(done).toMatchObject({ orderStatus: 'collected', dropoff: { contactName: 'Asha Rao', contactPhone: '+919876543210' } });
    expect(JSON.stringify(done)).not.toContain('Demofen');
    expect(api.inbox.at(-1)!.code).toBe('delivery_code');
  });

  it('shows the pharmacy who will collect', async () => {
    const id = await paid();
    expect(code(await shop.get(`/pharmacy/orders/${id}/rider`))).toEqual([404, 'NO_RIDER_YET']);
    const { id: second } = await atPharmacy();
    expect(ok(await shop.get(`/pharmacy/orders/${second}/rider`))).toMatchObject({ name: 'Test rider', vehicleType: 'motorcycle', arrivedAt: expect.any(String) });
  });

  it('can be verified by an administrator when a camera fails, with a reason in the log', async () => {
    const job = await accepted();
    expect(code(await admin.send('post', `/admin/requests/${job.id}/verify-pharmacy`, { reason: 'Camera broken' }))).toEqual([409, 'WRONG_STATUS']);
    ok(await step(job.rider, job.delivery, 'start'));
    expect(ok(await admin.send('post', `/admin/requests/${job.id}/verify-pharmacy`, { reason: 'Camera broken' })).orderStatus).toBe('qr_verified');
    expect((await api.one("SELECT COUNT(*) AS n FROM audit_logs WHERE action = 'request.verify_pharmacy'"))!.n).toBe(1);
    expect(code(await step(job.rider, job.delivery, 'collect'))).toEqual([409, 'HANDOVER_MISSING']); // the pharmacy must still agree
  });
});

describe('tracking', () => {
  it('shows the rider to this customer only, from assignment to delivery', async () => {
    const id = await paid();
    expect(code(await asha.get(`/customer/requests/${id}/tracking`))).toEqual([409, 'NOT_TRACKABLE']);
    const job = await collected();
    const seen = ok(await asha.get(`/customer/requests/${job.id}/tracking`));
    expect(seen).toMatchObject({ headingTo: 'customer', rider: { name: 'Test', phone: job.rider.phone }, position: { isStale: false }, etaMinutes: expect.any(Number) });
    const neighbour = await tools.newCustomer();
    expect((await neighbour.get(`/customer/requests/${job.id}/tracking`)).status).toBe(404);
    expect((await neighbour.get(`/customer/requests/${job.id}/delivery-code`)).status).toBe(404);
  });

  it('says so when the position is old, keeps a thin history, and marks the order as close', async () => {
    const job = await onTheWay();
    const send = async (place: object) => ok(await job.rider.send('post', '/rider/locations', { points: [{ ...place, recordedAt: new Date().toISOString() }] }));
    await send(north(490));
    await send(north(480));
    const trail = () => api.one('SELECT COUNT(*) AS n FROM rider_locations l JOIN rider_assignments a ON a.id = l.assignment_id WHERE a.public_id = ?', [job.delivery]);
    expect((await trail())!.n).toBe(1); // one point in 30 seconds

    const key = `riders:position:${job.rider.id}`;
    const old = { ...JSON.parse((await api.redis.get(key))!), at: Date.now() - 200_000 };
    await api.redis.set(key, JSON.stringify(old));
    const stale = ok(await asha.get(`/customer/requests/${job.id}/tracking`));
    expect(stale).toMatchObject({ position: { isStale: true } });
    expect(stale.etaMinutes).toBeUndefined();
    await api.redis.del(key); // Redis was restarted: the last point of the history is shown
    expect(ok(await asha.get(`/customer/requests/${job.id}/tracking`)).position).toMatchObject({ latitude: expect.any(Number) });

    expect((await orderOf(job.id)).status).toBe('rider_to_customer');
    await send(atHome);
    expect((await orderOf(job.id)).status).toBe('out_for_delivery');
    await api.db.query('UPDATE rider_locations SET recorded_at = NOW(3) - INTERVAL 31 DAY');
    expect((await cleanUp(api)).positions).toBeGreaterThan(0);
    expect((await trail())!.n).toBe(0);
  });
});

describe('delivery', () => {
  const settlements = async (id: string) =>
    (await api.db.query<RowDataPacket[]>(
      'SELECT s.kind, s.status, s.net_amount AS net, s.eligible_at IS NOT NULL AS dated FROM payment_settlements s JOIN medicine_requests r ON r.id = s.request_id WHERE r.public_id = ? ORDER BY s.id',
      [id],
    ))[0];

  it('ends with the right code, once, even when it is sent twice at the same moment', async () => {
    const job = await onTheWay();
    const saved = (await api.one('SELECT v.otp_encrypted AS code FROM delivery_verifications v JOIN medicine_requests r ON r.id = v.request_id WHERE r.public_id = ?', [job.id]))!;
    expect((saved.code as Buffer).toString('latin1')).not.toContain(job.code); // never stored as plain text
    const answers = await Promise.all(Array.from({ length: 5 }, () => step(job.rider, job.delivery, 'deliver', { code: job.code, ...atHome })));
    expect(answers.map(({ status }) => status).toSorted()).toEqual([200, 409, 409, 409, 409]);
    expect(code(answers.find(({ status }) => status === 409)!)).toEqual([409, 'ALREADY_DELIVERED']);
    expect(await orderOf(job.id)).toMatchObject({ status: 'delivered', canRequestRefund: true });
    expect(await settlements(job.id)).toMatchObject([
      { kind: 'pharmacy_sale', status: 'on_hold', dated: 1 },
      { kind: 'rider_delivery', status: 'eligible', net: '32.00' },
    ]);
    const proof = await api.one('SELECT v.method, v.verified_by, v.latitude FROM delivery_verifications v JOIN medicine_requests r ON r.id = v.request_id WHERE r.public_id = ? AND r.delivered_at IS NOT NULL', [job.id]);
    expect(proof).toMatchObject({ method: 'otp', verified_by: job.rider.userId });
    expect(code(await asha.get(`/customer/requests/${job.id}/tracking`))).toEqual([409, 'NOT_TRACKABLE']);
    const history = ok(await job.rider.get('/rider/deliveries?status=completed'));
    expect(history).toHaveLength(1);
    expect(history[0].dropoff).toBeUndefined(); // the address disappears with the delivery
    expect(ok(await job.rider.get('/rider/dashboard'))).toMatchObject({ completedToday: 1, earnedToday: '32.00', active: [], pendingSettlement: { eligible: '32.00' } });
  });

  it('counts wrong codes, locks after five, and then only an administrator can finish with a proof', async () => {
    const job = await onTheWay();
    const wrong = job.code === '000000' ? '111111' : '000000';
    const tries = await Promise.all(Array.from({ length: 6 }, () => step(job.rider, job.delivery, 'deliver', { code: wrong })));
    expect(tries.map(({ status }) => status).toSorted()).toEqual([400, 400, 400, 400, 400, 423]);
    expect(code(await step(job.rider, job.delivery, 'deliver', { code: job.code }))).toEqual([423, 'OTP_LOCKED']);
    // Waiting for a new code does not give new tries.
    await api.db.query('UPDATE delivery_verifications v JOIN medicine_requests r ON r.id = v.request_id SET v.expires_at = NOW(3) WHERE r.public_id = ?', [job.id]);
    expect(ok(await asha.get(`/customer/requests/${job.id}/delivery-code`)).isLocked).toBe(true);
    expect((await orderOf(job.id)).status).toBe('rider_to_customer');

    const finish = (proofFileId: string) => admin.send('post', `/admin/requests/${job.id}/complete-delivery`, { reason: 'Signed receipt', proofFileId });
    expect(code(await finish(medicine('1')))).toEqual([422, 'FILE_NOT_USABLE']);
    expect(ok(await finish((await admin.upload('proof')).id)).orderStatus).toBe('delivered');
    expect(await settlements(job.id)).toHaveLength(2);
  });

  it('replaces an expired code when the customer looks', async () => {
    const job = await onTheWay();
    await api.db.query('UPDATE delivery_verifications v JOIN medicine_requests r ON r.id = v.request_id SET v.expires_at = NOW(3) - INTERVAL 1 MINUTE WHERE r.public_id = ?', [job.id]);
    expect(code(await step(job.rider, job.delivery, 'deliver', { code: job.code }))).toEqual([410, 'OTP_EXPIRED']);
    const { code: fresh, expiresAt } = ok(await asha.get(`/customer/requests/${job.id}/delivery-code`));
    expect(new Date(expiresAt).getTime()).toBeGreaterThan(Date.now() + 5 * 3_600_000);
    ok(await step(job.rider, job.delivery, 'deliver', { code: fresh }));
  });

  it('belongs to the rider who holds it', async () => {
    const job = await onTheWay();
    const stranger = await online(await newRider());
    for (const [name, body] of [['deliver', { code: job.code }], ['collect', {}], ['fail', { reason: 'x' }], ['release', { reason: 'x' }]] as const) {
      expect((await step(stranger, job.delivery, name, body)).status).toBe(404);
    }
    expect((await stranger.get(`/rider/deliveries/${job.delivery}`)).status).toBe(404);
    expect(code(await job.rider.send('put', '/rider/availability', { online: false }))).toEqual([409, 'ACTIVE_DELIVERY']);
  });

  it('comes back to the pharmacy when nobody is there, and the rider is still paid', async () => {
    const job = await onTheWay();
    ok(await step(job.rider, job.delivery, 'fail', { reason: 'Nobody opened the door' }));
    expect(await orderOf(job.id)).toMatchObject({ status: 'delivery_failed', statusNote: 'Nobody opened the door', canRequestRefund: true });
    expect(code(await step(job.rider, job.delivery, 'deliver', { code: job.code }))).toEqual([409, 'WRONG_STATUS']);
    expect(await settlements(job.id)).toHaveLength(1);
    ok(await shop.send('post', `/pharmacy/orders/${job.id}/returned`));
    ok(await shop.send('post', `/pharmacy/orders/${job.id}/returned`)); // pressed twice
    expect((await orderOf(job.id)).status).toBe('returned');
    expect(ok(await shop.get('/pharmacy/requests?tab=completed'))[0]).toMatchObject({ id: job.id, statusLabel: 'Returned to you' });
    expect(await settlements(job.id)).toMatchObject([{ kind: 'pharmacy_sale', dated: 1 }, { kind: 'rider_delivery', status: 'eligible' }]);
  });
});

describe('earnings', () => {
  it('pays riders like pharmacies: a checked bank account, then a recorded transfer', async () => {
    const job = await onTheWay();
    ok(await step(job.rider, job.delivery, 'deliver', { code: job.code }));
    const [due] = ok(await job.rider.get('/rider/settlements'));
    const pay = () => admin.send('post', '/admin/settlements/mark-paid', { settlementIds: [due.id], bankReference: 'UTR00RIDER1', paidOn: new Date().toISOString().slice(0, 10), expectedTotal: '32.00' });
    expect(code(await pay())).toEqual([409, 'NO_PAYOUT_ACCOUNT']);
    const [account] = ok(await job.rider.send('put', '/rider/payout-account', { accountHolder: 'Test Rider', accountNumber: '123456789012', ifsc: 'HDFC0001234' }));
    expect(account).toMatchObject({ accountLast4: '9012', status: 'pending' });
    expect(JSON.stringify(account)).not.toContain('123456789012');
    const path = `/admin/riders/${job.rider.publicId}/payout-accounts`;
    expect(ok(await admin.get(path))[0].accountNumber).toBe('123456789012');
    ok(await admin.send('post', `${path}/decision`, { decision: 'approve', accountLast4: '9012' }));
    ok(await pay());
    expect(ok(await job.rider.get('/rider/earnings'))).toMatchObject({ totals: { eligible: '0.00', paid: '32.00' }, accounts: [{ status: 'active' }] });
  });
});
