import request from 'supertest';
import { insertDemoPharmacy, type DemoPharmacy } from '../../src/database/demoPharmacies.js';
import { withTransaction } from '../../src/utils/transaction.js';
import type { startApi } from './api.js';

type Api = Awaited<ReturnType<typeof startApi>>;

export const medicine = (suffix: string) => `01DEM0MED${suffix.padStart(17, '0')}`;
export const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(200)]);

export const homeAddress = {
  label: 'home',
  contactName: 'Asha Rao',
  contactPhone: '9876543210',
  line1: 'Road 12',
  line2: 'Banjara Hills',
  city: 'Hyderabad',
  district: 'Hyderabad',
  state: 'Telangana',
  pincode: '500034',
  latitude: 17.4156,
  longitude: 78.4347,
};

const place: DemoPharmacy = { name: 'Near Chemists', locality: 'Panjagutta', pincode: '500082', latitude: 17.4254, longitude: 78.4505, medicines: ['1', '5'] };

/** Shortcuts for acting as a signed-in customer. */
export async function customerTools(api: Api) {
  let pharmacies = 0;
  const as = (token: string) => {
    const send = (method: 'post' | 'put' | 'patch' | 'delete', path: string, body: object = {}, headers: Record<string, string> = {}) =>
      request(api.app)[method](`/api/v1${path}`).set('Authorization', `Bearer ${token}`).set(headers).send(body);
    /** Uploads the way a browser does: ask for a link, PUT the bytes, then confirm. */
    const upload = async (purpose = 'prescription', bytes = PNG, mimeType = 'image/png') => {
      const started = await send('post', '/files', { purpose, mimeType, sizeBytes: bytes.length });
      const url = new URL(started.body.data.uploadUrl);
      const put = await request(api.app).put(url.pathname).set('Content-Type', mimeType).send(bytes);
      const done = await send('post', `/files/${started.body.data.fileId}/complete`);
      return { id: started.body.data.fileId as string, path: url.pathname, put, done };
    };
    const order = (body: object, key: string = crypto.randomUUID()) => send('post', '/customer/requests', body, { 'Idempotency-Key': key });
    return { get: (path: string) => api.get(path, token), send, upload, order };
  };
  return {
    as,
    newCustomer: async () => {
      const user = await api.addUser('customer');
      const call = as((await api.signIn(user)).token);
      const address = await call.send('post', '/customer/addresses', homeAddress);
      return { user, ...call, addressId: address.body.data.id as string };
    },
    addPharmacy: async (changes: Partial<DemoPharmacy> = {}) => {
      const number = (pharmacies += 1);
      const owner = await api.addUser('pharmacy');
      const id = await withTransaction(api.db, (tx) => insertDemoPharmacy(tx, owner.id, { ...place, ...changes }, number));
      // Open all day, so that no test depends on the time it runs.
      await api.db.query("UPDATE pharmacies SET opening_hours = REPLACE(opening_hours, '23:59', '24:00') WHERE id = ?", [id]);
      const row = await api.one('SELECT public_id FROM pharmacies WHERE id = ?', [id]);
      return { id, publicId: row!.public_id as string, owner };
    },
  };
}
