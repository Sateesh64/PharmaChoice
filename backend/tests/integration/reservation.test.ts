import type { RowDataPacket } from 'mysql2/promise';
import type { Response } from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { startWorker } from '../../src/jobs/worker.js';
import { cleanUp } from '../../src/services/cleanup.service.js';
import { settleEverything } from '../../src/services/reservation.service.js';
import { startApi } from '../helpers/api.js';
import { customerTools, homeAddress, medicine } from '../helpers/customer.js';

type Api = Awaited<ReturnType<typeof startApi>>;
type Tools = Awaited<ReturnType<typeof customerTools>>;

let api: Api;
let tools: Tools;
let asha: Awaited<ReturnType<Tools['newCustomer']>>;

const code = (res: Response) => [res.status, res.body.error?.code];

beforeAll(async () => {
  api = await startApi();
  tools = await customerTools(api);
  asha = await tools.newCustomer();
}, 60_000);
beforeEach(async () => {
  await api.clearLimits();
  // Each test starts in a city without other pharmacies or running searches.
  await api.db.query('UPDATE pharmacies SET is_accepting_requests = 0');
  await api.db.query('UPDATE medicine_requests SET next_round_at = NULL');
});
afterAll(() => api.stop());

/** An approved pharmacy at this distance from the customer. */
async function shopAt(km: number, changes: Parameters<Tools['addPharmacy']>[0] = {}) {
  const pharmacy = await tools.addPharmacy({ latitude: homeAddress.latitude + km / 111.2, longitude: homeAddress.longitude, ...changes });
  const call = tools.as((await api.signIn(pharmacy.owner)).token);
  return {
    ...pharmacy,
    ...call,
    inbox: async (tab = 'new') => ((await call.get(`/pharmacy/requests?tab=${tab}`)).body.data as { id: string }[]).map(({ id }) => id),
    reserve: (requestId: string) => call.send('post', `/pharmacy/requests/${requestId}/reserve`),
    decline: (requestId: string) => call.send('post', `/pharmacy/requests/${requestId}/decline`, { reason: 'Out of stock' }),
    release: (reservationId: string) => call.send('post', `/pharmacy/reservations/${reservationId}/release`, { reason: 'Out of stock' }),
  };
}
type Shop = Awaited<ReturnType<typeof shopAt>>;

const items = [{ medicineId: medicine('1'), medicineName: 'Demofen', quantity: 2 }];
async function askNearby() {
  const res = await asha.order({ selectionMode: 'nearby', addressId: asha.addressId, items });
  expect(res.status, JSON.stringify(res.body)).toBe(201);
  return res.body.data;
}
const requestOf = async (id: string) => (await asha.get(`/customer/requests/${id}`)).body.data;
const roundIsOver = (id: string) => api.db.query('UPDATE medicine_requests SET next_round_at = NOW(3) WHERE public_id = ?', [id]);
const timeIsUp = (reservationId: string) =>
  api.db.query('UPDATE pharmacy_request_reservations SET expires_at = NOW(3) - INTERVAL 1 SECOND WHERE public_id = ?', [reservationId]);
const setting = (key: string, value: unknown) =>
  api.db.query('UPDATE platform_settings SET setting_value = ? WHERE setting_key = ?', [JSON.stringify(value), key]);
const reservationsOf = async (id: string) => {
  const [rows] = await api.db.query<RowDataPacket[]>(
    'SELECT v.attempt_number, v.status FROM pharmacy_request_reservations v JOIN medicine_requests r ON r.id = v.request_id WHERE r.public_id = ? ORDER BY 1',
    [id],
  );
  return rows.map((row) => row.status as string);
};
/** Accepts, quotes and sends. */
async function quote(shop: Shop, requestId: string) {
  const reservationId = (await shop.reserve(requestId)).body.data.id as string;
  const line = { lineType: 'requested', requestItemId: '1', quantity: 2, mrp: '50', unitPrice: '45', taxPercent: 5 };
  const draft = await shop.send('post', `/pharmacy/reservations/${reservationId}/quotations`, { items: [line] });
  const sent = await shop.send('post', `/pharmacy/quotations/${draft.body.data.id}/submit`);
  expect(sent.status, JSON.stringify(sent.body)).toBe(200);
  return { reservationId, quotation: sent.body.data };
}

describe('finding nearby pharmacies', () => {
  it('asks everyone in the nearest distance step, and only pharmacies that may serve this address now', async () => {
    const [one, two, further, closed, elsewhere, busy] = [
      await shopAt(1), await shopAt(2.5), await shopAt(4), await shopAt(1.2), await shopAt(1.4, { district: 'Rangareddy' }), await shopAt(1.6),
    ];
    await api.db.query("UPDATE pharmacies SET opening_hours = '{}' WHERE id = ?", [closed.id]);
    await setting('reservation.max_open_per_pharmacy', 1);
    const chosen = await asha.order({ selectionMode: 'selected', pharmacyId: busy.publicId, addressId: asha.addressId, items });
    await busy.reserve(chosen.body.data.id);

    const request = await askNearby();
    await setting('reservation.max_open_per_pharmacy', 10);
    expect(request).toMatchObject({ status: 'finding_pharmacy', search: { radiusKm: 3, pharmaciesAsked: 2 }, canCancel: true });
    for (const shop of [one, two]) expect(await shop.inbox()).toEqual([request.id]);
    for (const shop of [further, closed, elsewhere, busy]) {
      expect(await shop.inbox()).toEqual([]);
      expect(code(await shop.reserve(request.id))).toEqual([404, 'NOT_FOUND']);
    }
  });

  it('goes further after the waiting time, skips an empty step, and stops at the widest one', async () => {
    const [near, far] = [await shopAt(1), await shopAt(7)];
    const { id } = await askNearby();
    await settleEverything(api);
    expect(await far.inbox()).toEqual([]);

    await roundIsOver(id);
    await Promise.all([settleEverything(api), settleEverything(api), settleEverything(api)]);
    expect(await requestOf(id)).toMatchObject({ status: 'finding_pharmacy', search: { radiusKm: 8, pharmaciesAsked: 2 } });
    expect(await near.inbox()).toEqual([id]); // the first pharmacies may still accept
    expect(await far.inbox()).toEqual([id]);

    await roundIsOver(id);
    expect(await requestOf(id)).toMatchObject({ status: 'no_pharmacy_found', canChangePharmacy: true, statusNote: 'No other pharmacy within 8 km can take your request now' });
    expect(code(await near.reserve(id))).toEqual([409, 'NO_LONGER_AVAILABLE']);
    expect(await near.inbox('closed')).toContain(id);
  });

  it('starts further away when nobody is close, and says at once when nobody is there at all', async () => {
    const lonely = await askNearby();
    expect(lonely).toMatchObject({ status: 'no_pharmacy_found', statusNote: 'No pharmacy within 8 km is open and taking requests now' });
    const shop = await shopAt(4);
    expect(await askNearby()).toMatchObject({ search: { radiusKm: 5, pharmaciesAsked: 1 } });

    const again = await asha.send('post', `/customer/requests/${lonely.id}/change-pharmacy`, { selectionMode: 'nearby' });
    expect(again.body.data).toMatchObject({ status: 'finding_pharmacy' });
    expect(await shop.inbox()).toContain(lonely.id);
  });

  it('does not wait when everyone who was asked has declined', async () => {
    const [one, two, further] = [await shopAt(1), await shopAt(2), await shopAt(4)];
    const { id } = await askNearby();
    await one.decline(id);
    expect((await one.get(`/pharmacy/requests/${id}`)).body.data.closedReason).toBe('You declined: Out of stock');
    expect(await further.inbox()).toEqual([]);
    await two.decline(id);
    expect(await further.inbox()).toEqual([id]);
    await further.decline(id);
    expect((await requestOf(id)).status).toBe('no_pharmacy_found');
  });
});

describe('the first pharmacy to accept', () => {
  it('holds the request alone, however many accept at the same moment', async () => {
    const shops: Shop[] = [];
    for (let index = 0; index < 8; index += 1) shops.push(await shopAt(0.5 + index / 5));
    for (let round = 0; round < 5; round += 1) {
      const { id } = await askNearby();
      const tries = await Promise.all([...shops, ...shops].map((shop) => shop.reserve(id)));
      expect(tries.filter(({ status }) => status === 201)).toHaveLength(1);
      expect(tries.filter(({ status }) => status === 200)).toHaveLength(1); // the winner pressed twice
      expect(tries.filter(({ status }) => status === 409)).toHaveLength(14);
      expect(await reservationsOf(id)).toEqual(['active']);
      const winner = shops[tries.findIndex(({ status }) => status === 201) % shops.length]!;
      const loser = shops.find((shop) => shop !== winner)!;
      expect((await loser.get(`/pharmacy/requests/${id}`)).body.data).toMatchObject({ tab: 'closed', closedReason: 'Another pharmacy accepted first' });
      expect((await requestOf(id)).status).toBe('pharmacy_reserved');
    }
  }, 30_000);

  it('is the only one that can quote, see the customer or give the request back', async () => {
    const [winner, loser] = [await shopAt(1), await shopAt(2)];
    const { id } = await askNearby();
    const reservationId = (await winner.reserve(id)).body.data.id;
    expect(JSON.stringify((await winner.get(`/pharmacy/requests/${id}`)).body)).toContain('Asha Rao');
    expect(JSON.stringify((await loser.get(`/pharmacy/requests/${id}`)).body)).not.toContain('Asha Rao');
    expect((await loser.send('post', `/pharmacy/reservations/${reservationId}/quotations`, { items: [{ lineType: 'unavailable', requestItemId: '1' }] })).status).toBe(404);
    expect((await loser.release(reservationId)).status).toBe(404);
  });

  it('never wins together with a customer who cancels or a search that ends', async () => {
    const shop = await shopAt(1);
    for (let round = 0; round < 5; round += 1) {
      const { id } = await askNearby();
      await roundIsOver(id);
      const [taken] = await Promise.all([shop.reserve(id), settleEverything(api), asha.send('post', `/customer/requests/${id}/cancel`, { reason: 'Changed my mind' })]);
      const { status } = await requestOf(id);
      expect(status).toBe('cancelled');
      expect(await reservationsOf(id)).toEqual(taken.status === 201 ? ['cancelled'] : []);
      expect(await shop.inbox()).toEqual([]);
    }
  });
});

describe('opening a request again', () => {
  it('asks the others when the pharmacy gives it back, and keeps the history', async () => {
    const [first, second] = [await shopAt(1), await shopAt(2)];
    const { id } = await askNearby();
    const reservationId = (await first.reserve(id)).body.data.id;
    expect(await second.inbox()).toEqual([]);
    await first.release(reservationId);

    expect(await requestOf(id)).toMatchObject({
      status: 'finding_pharmacy',
      statusNote: 'The pharmacy cannot supply this order: Out of stock',
      search: { pharmaciesAsked: 1 },
    });
    expect(await first.inbox()).toEqual([]);
    expect(code(await first.reserve(id))).toEqual([409, 'NO_LONGER_AVAILABLE']);
    expect((await second.reserve(id)).body.data.attemptNumber).toBe(2);
    expect(await reservationsOf(id)).toEqual(['released', 'active']);
  });

  it('asks the others when the time to quote runs out, and the late pharmacy again only if nobody else is left', async () => {
    const [late, other] = [await shopAt(1), await shopAt(4)];
    const { id } = await askNearby();
    await timeIsUp((await late.reserve(id)).body.data.id);
    await settleEverything(api);
    expect(await requestOf(id)).toMatchObject({ status: 'finding_pharmacy', search: { radiusKm: 5, pharmaciesAsked: 1 } });
    expect(await late.inbox()).toEqual([]);

    await other.decline(id);
    expect(await late.inbox()).toEqual([id]);
    expect((await late.reserve(id)).status).toBe(201);
    expect(await reservationsOf(id)).toEqual(['expired', 'active']);
  });

  it('asks the others when the customer rejects the quotation, or does not answer it', async () => {
    const [first, second] = [await shopAt(1), await shopAt(2)];
    const { id } = await askNearby();
    const { quotation } = await quote(first, id);
    expect((await asha.send('post', `/customer/quotations/${quotation.id}/reject`, { reason: 'Too expensive' })).status).toBe(200);
    expect(await requestOf(id)).toMatchObject({ status: 'finding_pharmacy', statusNote: 'The quotation was rejected: Too expensive' });
    expect((await requestOf(id)).quotation).toBeUndefined();
    expect(await first.inbox()).toEqual([]);

    const late = await quote(second, id);
    await timeIsUp(late.reservationId);
    expect(code(await asha.send('post', `/customer/quotations/${late.quotation.id}/accept`, { expectedTotal: late.quotation.grandTotal }))).toEqual([410, 'QUOTATION_EXPIRED']);
    expect(await reservationsOf(id)).toEqual(['quotation_rejected', 'expired']);
  });

  it('asks the customer first when an accepted quotation was not paid', async () => {
    const [shop, other] = [await shopAt(1), await shopAt(2)];
    const { id } = await askNearby();
    const { reservationId, quotation } = await quote(shop, id);
    expect((await asha.send('post', `/customer/quotations/${quotation.id}/accept`, { expectedTotal: quotation.grandTotal })).status).toBe(200);
    await timeIsUp(reservationId);
    await settleEverything(api);
    expect(await requestOf(id)).toMatchObject({ status: 'pharmacy_declined', statusNote: 'The time to pay ran out', canChangePharmacy: true });
    expect(await other.inbox()).toEqual([]);
  });

  it('stops after the allowed attempts, and a new search by the customer counts from zero', async () => {
    const shop = await shopAt(1);
    await setting('reservation.max_attempts', 2);
    const { id } = await askNearby();
    for (let attempt = 0; attempt < 2; attempt += 1) {
      await timeIsUp((await shop.reserve(id)).body.data.id);
      await settleEverything(api);
    }
    expect(await requestOf(id)).toMatchObject({ status: 'no_pharmacy_found', statusNote: '2 attempts with nearby pharmacies did not lead to an order' });
    expect((await asha.send('post', `/customer/requests/${id}/change-pharmacy`, { selectionMode: 'nearby' })).body.data.status).toBe('finding_pharmacy');
    expect((await shop.reserve(id)).body.data.attemptNumber).toBe(3);
    await setting('reservation.max_attempts', 5);
  });

  it('gives a pharmacy that said no another chance only in a new search', async () => {
    const shop = await shopAt(1);
    const { id } = await askNearby();
    await shop.release((await shop.reserve(id)).body.data.id);
    expect((await requestOf(id)).status).toBe('no_pharmacy_found');
    await asha.send('post', `/customer/requests/${id}/change-pharmacy`, { selectionMode: 'nearby' });
    expect(await shop.inbox()).toEqual([id]);
  });

  it('does not ask the chosen pharmacy that declined when the customer turns to nearby ones', async () => {
    const [chosen, other] = [await shopAt(1), await shopAt(2)];
    const { id } = (await asha.order({ selectionMode: 'selected', pharmacyId: chosen.publicId, addressId: asha.addressId, items })).body.data;
    await chosen.decline(id);
    await asha.send('post', `/customer/requests/${id}/change-pharmacy`, { selectionMode: 'nearby' });
    expect(await chosen.inbox()).toEqual([]);
    expect(await other.inbox()).toEqual([id]);
  });

  it('asks everyone again when the customer repeats a search that found nobody', async () => {
    const [first, second] = [await shopAt(1), await shopAt(2)];
    const { id } = await askNearby();
    await first.decline(id);
    await roundIsOver(id);
    expect((await requestOf(id)).status).toBe('no_pharmacy_found');
    await asha.send('post', `/customer/requests/${id}/change-pharmacy`, { selectionMode: 'nearby' });
    for (const shop of [first, second]) expect(await shop.inbox()).toEqual([id]);
  });

  it('opens again when an administrator suspends the pharmacy', async () => {
    const [bad, good] = [await shopAt(1), await shopAt(2)];
    const { id } = await askNearby();
    await bad.reserve(id);
    const admin = tools.as((await api.signIn(await api.addUser('admin'))).token);
    await admin.send('post', `/admin/pharmacies/${bad.publicId}/decision`, { decision: 'suspend', reason: 'Complaint' });
    expect(await good.inbox()).toEqual([id]);
  });
});

describe('background work', () => {
  it('moves requests on without anyone opening a page', async () => {
    const [near, far] = [await shopAt(1), await shopAt(4)];
    const { id } = await askNearby();
    await roundIsOver(id);
    const worker = await startWorker(api, { queueName: 'maintenance-test' });
    try {
      await vi.waitFor(async () => expect(await far.inbox()).toEqual([id]), { timeout: 10_000, interval: 200 });
    } finally {
      await worker.stop();
    }
    expect(await near.inbox()).toEqual([id]);
  }, 20_000);

  it('continues with the other requests when one fails', async () => {
    await shopAt(1);
    const far = await shopAt(4);
    const [broken, fine] = [await askNearby(), await askNearby()];
    await api.db.query("UPDATE medicine_requests SET next_round_at = NOW(3) - INTERVAL 1 HOUR, delivery_latitude = 95 WHERE public_id = ?", [broken.id]);
    await roundIsOver(fine.id);
    expect(await settleEverything(api)).toEqual({ settled: 1, failed: 1 });
    expect(await far.inbox()).toEqual([fine.id]);
  });

  it('removes old unused uploads, codes and sign-ins, and nothing else', async () => {
    const [used, oldUnused, newUnused] = [await asha.upload(), await asha.upload(), await asha.upload()];
    await shopAt(1);
    const { id } = await askNearby();
    await asha.send('post', `/customer/requests/${id}/prescriptions`, { fileId: used.id, patientName: 'Asha Rao', prescriberName: 'Dr Demo', issuedOn: '2026-12-01' });
    await api.db.query('UPDATE files SET created_at = NOW(3) - INTERVAL 3 DAY WHERE public_id IN (?)', [[used.id, oldUnused.id]]);
    await api.signIn(asha.user);
    await api.db.query('UPDATE user_sessions SET expires_at = NOW(3) - INTERVAL 8 DAY WHERE user_id = ? ORDER BY id DESC LIMIT 1', [asha.user.id]);
    const sessions = async () => (await api.one('SELECT COUNT(*) AS n FROM user_sessions WHERE user_id = ?', [asha.user.id]))!.n as number;
    const before = await sessions();

    expect(await cleanUp(api)).toMatchObject({ files: 1, sessions: 1 });
    expect(await sessions()).toBe(before - 1);
    expect((await asha.get(`/files/${oldUnused.id}/link`)).status).toBe(404);
    for (const file of [used, newUnused]) expect((await asha.get(`/files/${file.id}/link`)).status).toBe(200);
  });
});
