import type { RowDataPacket } from 'mysql2/promise';
import { createPool } from '../config/database.js';
import { env } from '../config/env.js';
import { showcasePassword } from '../config/showcase.js';
import { qrTextOf } from '../utils/qrToken.js';

/**
 * Takes a few invented orders through every step, so that the dashboards of the public showcase are not empty. It uses
 * the running API like the four people would, so the data is exactly what real use would leave behind.
 */
const api = `http://127.0.0.1:${env.PORT}`;
const pool = createPool();
const medicine = (suffix: string) => `01DEM0MED${suffix.padStart(17, '0')}`;
const shopPlace = { latitude: 17.4376, longitude: 78.4484 };
const home = {
  label: 'home', contactName: 'Demo Customer', contactPhone: '9000000001', line1: '8-2-120, Road 12', line2: 'Banjara Hills',
  city: 'Hyderabad', district: 'Hyderabad', state: 'Telangana', pincode: '500034', latitude: 17.4326, longitude: 78.4401,
};
const orders = [
  { items: [['1', 'Demofen', 2]], rating: 5, comment: 'Quick answer and well packed.' },
  { items: [['V', 'Vitadem D3', 1]], rating: 4, comment: 'All fine.' },
  { items: [['1', 'Demofen', 1], ['V', 'Vitadem D3', 2]], rating: 5, comment: 'The price was clear before I paid.' },
  { items: [['1', 'Demofen', 3]], rating: 5, comment: undefined },
] satisfies { items: [string, string, number][]; rating: number; comment: string | undefined }[];

// oxlint-disable-next-line typescript/no-explicit-any -- replies are checked by the API's own tests
type Reply = any;

async function call(token: string, method: string, path: string, body?: object, headers: Record<string, string> = {}): Promise<Reply> {
  const response = await fetch(`${api}/api/v1${path}`, {
    method,
    headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}), ...headers },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  const reply = (await response.json()) as Reply;
  if (!response.ok) throw new Error(`${method} ${path}: ${response.status} ${JSON.stringify(reply.error)}`);
  return reply.data;
}
const as = (token: string) => ({
  get: (path: string) => call(token, 'GET', path),
  post: (path: string, body: object = {}, headers?: Record<string, string>) => call(token, 'POST', path, body, headers),
  put: (path: string, body: object) => call(token, 'PUT', path, body),
});
const signIn = async (role: string) => as((await call('', 'POST', '/auth/login', { identifier: `${role}@example.com`, password: showcasePassword })).accessToken);

/** Payments and the search for a rider go on in the background. */
async function waitFor<T>(what: string, look: () => Promise<T | undefined>): Promise<T> {
  for (let tries = 0; tries < 120; tries += 1) {
    const found = await look();
    if (found) return found;
    await new Promise((resolve) => setTimeout(resolve, 500));
  }
  throw new Error(`Waited too long for ${what}`);
}
const one = async (sql: string, values: string[]) => (await pool.execute<RowDataPacket[]>(sql, values))[0][0];

async function main(): Promise<void> {
  if (!env.SHOWCASE_MODE) throw new Error('Needs SHOWCASE_MODE=true. Invented orders must never exist beside real ones');
  const [customer, pharmacy, rider] = [await signIn('customer'), await signIn('pharmacy'), await signIn('rider')];
  const shop = (await one("SELECT p.id, p.public_id FROM pharmacies p JOIN users u ON u.id = p.owner_user_id WHERE u.email = ?", ['pharmacy@example.com']))!;
  const address = (await customer.post('/customer/addresses', { ...home, isDefault: true })).id as string;
  await rider.put('/rider/availability', { online: true, ...shopPlace });
  await pharmacy.get('/pharmacy/qr'); // makes the code at the first look
  const code = (await one("SELECT token_id, key_version FROM pharmacy_qr_codes WHERE pharmacy_id = ? AND status = 'active'", [String(shop.id)]))!;

  for (const { items, rating, comment } of orders) {
    const lines = items.map(([suffix, medicineName, quantity]) => ({ medicineId: medicine(suffix), medicineName, quantity }));
    const request = await customer.post(
      '/customer/requests',
      { selectionMode: 'selected', pharmacyId: shop.public_id, addressId: address, items: lines },
      { 'Idempotency-Key': crypto.randomUUID() },
    );
    const { id: reservation } = await pharmacy.post(`/pharmacy/requests/${request.id}/reserve`);
    const quoted = lines.map(({ quantity }, index) => ({ lineType: 'requested', requestItemId: String(index + 1), quantity, mrp: '50', unitPrice: '45', taxPercent: 5 }));
    const quotation = await pharmacy.post(`/pharmacy/reservations/${reservation}/quotations`, { items: quoted });
    await pharmacy.post(`/pharmacy/quotations/${quotation.id}/submit`);
    await customer.post(`/customer/quotations/${quotation.id}/accept`, { expectedTotal: quotation.grandTotal });

    const { providerSession } = await customer.post(`/customer/requests/${request.id}/payments`);
    await fetch(`${api}${new URL(providerSession).pathname}`, { method: 'POST', body: new URLSearchParams({ outcome: 'success' }), redirect: 'manual' });
    const delivery = await waitFor('a delivery for the rider', async () => (await rider.get('/rider/offers')).find((offer: Reply) => offer.status === 'offered')?.id as string | undefined);
    const step = (name: string, body?: object) => rider.post(`/rider/deliveries/${delivery}/${name}`, body);
    await rider.post(`/rider/offers/${delivery}/accept`);
    await step('start');
    await step('arrive', shopPlace);

    await pharmacy.post(`/pharmacy/orders/${request.id}/prepare`);
    const batches = await Promise.all(
      items.map(([suffix]) =>
        one(
          `SELECT b.batch_number, DATE_FORMAT(b.expires_on, '%Y-%m-%d') AS day FROM pharmacy_medicine_batches b
             JOIN pharmacy_medicines s ON s.id = b.pharmacy_medicine_id JOIN medicines m ON m.id = s.medicine_id WHERE s.pharmacy_id = ? AND m.public_id = ?`,
          [String(shop.id), medicine(suffix)],
        ),
      ),
    );
    await pharmacy.post(`/pharmacy/orders/${request.id}/bill`, {
      lines: lines.map(({ quantity }, index) => ({ quotationItemId: String(index + 1), batchNumber: batches[index]!.batch_number, expiresOn: batches[index]!.day, quantity })),
    });
    await pharmacy.post(`/pharmacy/orders/${request.id}/ready`);
    await step('scan', { qrToken: qrTextOf({ tokenId: code.token_id, keyVersion: code.key_version }), ...shopPlace });
    await pharmacy.post(`/pharmacy/orders/${request.id}/handover`);
    await step('collect');
    await step('depart');
    const { code: deliveryCode } = await customer.get(`/customer/requests/${request.id}/delivery-code`);
    await step('deliver', { code: deliveryCode, latitude: home.latitude, longitude: home.longitude });
    await customer.post(`/customer/requests/${request.id}/reviews`, { subject: 'pharmacy', rating, ...(comment ? { comment } : {}) });
  }
  await rider.put('/rider/availability', { online: false });
  await pool.execute('DELETE FROM user_sessions');
  console.log(`${orders.length} finished orders are ready.`);
}

try {
  await main();
} catch (error) {
  console.error(`Failed: ${error instanceof Error ? error.message : String(error)}`);
  process.exitCode = 1;
} finally {
  await pool.end();
}
