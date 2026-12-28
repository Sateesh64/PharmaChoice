import { expect, vi } from 'vitest';
import request, { type Response } from 'supertest';
import { insertDemoRider } from '../../src/database/demoRiders.js';
import { withTransaction } from '../../src/utils/transaction.js';
import { qrTextOf } from '../../src/utils/qrToken.js';
import type { startApi } from './api.js';
import { homeAddress, medicine, type customerTools } from './customer.js';

type Api = Awaited<ReturnType<typeof startApi>>;
type Tools = Awaited<ReturnType<typeof customerTools>>;
export type Call = ReturnType<Tools['as']>;
export type Customer = Awaited<ReturnType<Tools['newCustomer']>>;
export type Shop = Awaited<ReturnType<Tools['addPharmacy']>> & Call;
export type Rider = Call & { id: number; publicId: string; userPublicId: string };

export const ok = (res: Response) => {
  expect(res.status, JSON.stringify(res.body)).toBeLessThan(300);
  return res.body.data;
};
export const code = (res: Response) => [res.status, res.body.error?.code];

const atShop = { latitude: 17.4255, longitude: 78.4505 };

/** Takes an order through its steps with real calls. An order holds one strip for 45 rupees, and one rider is online. */
export function orderTools(api: Api, tools: Tools) {
  let riders = 0;
  const publicIdOf = async (userId: number) => (await api.one('SELECT public_id FROM users WHERE id = ?', [userId]))!.public_id as string;
  const newShop = async (name = 'Near Chemists'): Promise<Shop> => {
    const pharmacy = await tools.addPharmacy({ name });
    return { ...pharmacy, ...tools.as((await api.signIn(pharmacy.owner)).token) };
  };
  const newRider = async (): Promise<Rider> => {
    const user = await api.addUser('rider');
    const id = await withTransaction(api.db, (tx) => insertDemoRider(tx, user.id, (riders += 1)));
    const { public_id: publicId } = (await api.one('SELECT public_id FROM riders WHERE id = ?', [id]))!;
    return { ...tools.as((await api.signIn(user)).token), id, publicId, userPublicId: await publicIdOf(user.id) };
  };
  const requested = async (customer: Customer, shop: Shop) => {
    const items = [{ medicineId: medicine('1'), medicineName: 'Demofen', quantity: 1 }];
    return ok(await customer.order({ selectionMode: 'selected', pharmacyId: shop.publicId, addressId: customer.addressId, items })).id as string;
  };
  const quoted = async (customer: Customer, shop: Shop) => {
    const id = await requested(customer, shop);
    const reservationId = ok(await shop.send('post', `/pharmacy/requests/${id}/reserve`)).id;
    const line = { lineType: 'requested', requestItemId: '1', quantity: 1, mrp: '50', unitPrice: '45', taxPercent: 5 };
    const draft = ok(await shop.send('post', `/pharmacy/reservations/${reservationId}/quotations`, { items: [line] }));
    ok(await shop.send('post', `/pharmacy/quotations/${draft.id}/submit`));
    return { id, quotationId: draft.id as string, total: draft.grandTotal as string };
  };
  const paid = async (customer: Customer, shop: Shop) => {
    const { id, quotationId, total } = await quoted(customer, shop);
    ok(await customer.send('post', `/customer/quotations/${quotationId}/accept`, { expectedTotal: total }));
    const { providerSession } = ok(await customer.send('post', `/customer/requests/${id}/payments`));
    await request(api.app).post(new URL(providerSession).pathname).type('form').send({ outcome: 'success' });
    await api.delivered();
    await vi.waitFor(async () => expect((await api.one("SELECT COUNT(*) AS n FROM payment_webhook_events WHERE status = 'received'"))!.n).toBe(0), { interval: 10 });
    return { id, total };
  };
  const step = (rider: Rider, delivery: string, name: string, body: object = {}) => rider.send('post', `/rider/deliveries/${delivery}/${name}`, body);
  /** The rider has the order and stands at the pharmacy. */
  const atPharmacy = async (customer: Customer, shop: Shop, rider: Rider) => {
    ok(await rider.send('put', '/rider/availability', { online: true, ...atShop }));
    const { id, total } = await paid(customer, shop);
    const delivery = ok(await rider.get('/rider/offers')).find((offer: { status: string }) => offer.status === 'offered').id as string;
    ok(await rider.send('post', `/rider/offers/${delivery}/accept`));
    return {
      id,
      total,
      delivery,
      arrive: async () => {
        ok(await step(rider, delivery, 'start'));
        ok(await step(rider, delivery, 'arrive', atShop));
      },
    };
  };
  const onTheWay = async (customer: Customer, shop: Shop, rider: Rider) => {
    const job = await atPharmacy(customer, shop, rider);
    await job.arrive();
    const expiresOn = (await api.one(
      "SELECT DATE_FORMAT(b.expires_on, '%Y-%m-%d') AS day FROM pharmacy_medicine_batches b JOIN pharmacy_medicines s ON s.id = b.pharmacy_medicine_id WHERE s.pharmacy_id = ? LIMIT 1",
      [shop.id],
    ))!.day;
    ok(await shop.send('post', `/pharmacy/orders/${job.id}/prepare`));
    ok(await shop.send('post', `/pharmacy/orders/${job.id}/bill`, { lines: [{ quotationItemId: '1', batchNumber: 'DEMO-1', expiresOn, quantity: 1 }] }));
    ok(await shop.send('post', `/pharmacy/orders/${job.id}/ready`));
    ok(await shop.get('/pharmacy/qr'));
    const row = (await api.one("SELECT token_id, key_version FROM pharmacy_qr_codes WHERE pharmacy_id = ? AND status = 'active'", [shop.id]))!;
    ok(await step(rider, job.delivery, 'scan', { qrToken: qrTextOf({ tokenId: row.token_id, keyVersion: row.key_version }), ...atShop }));
    ok(await shop.send('post', `/pharmacy/orders/${job.id}/handover`));
    ok(await step(rider, job.delivery, 'collect'));
    ok(await step(rider, job.delivery, 'depart'));
    return job;
  };
  return {
    newShop,
    newRider,
    requested,
    quoted,
    paid,
    atPharmacy,
    onTheWay,
    publicIdOf,
    delivered: async (customer: Customer, shop: Shop, rider: Rider) => {
      const job = await onTheWay(customer, shop, rider);
      const { code: deliveryCode } = ok(await customer.get(`/customer/requests/${job.id}/delivery-code`));
      ok(await step(rider, job.delivery, 'deliver', { code: deliveryCode, latitude: homeAddress.latitude, longitude: homeAddress.longitude }));
      return job;
    },
    returned: async (customer: Customer, shop: Shop, rider: Rider) => {
      const job = await onTheWay(customer, shop, rider);
      ok(await step(rider, job.delivery, 'fail', { reason: 'Nobody opened the door' }));
      ok(await shop.send('post', `/pharmacy/orders/${job.id}/returned`));
      return job;
    },
  };
}
