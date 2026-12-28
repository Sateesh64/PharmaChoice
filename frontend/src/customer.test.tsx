import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { AxiosHeaders } from 'axios';
import { beforeEach, expect, it } from 'vitest';
import { calls, failure, handlers, ok, open, press, sent, session, type } from './testing/network';

const page = (items: object[]) => ({ status: 200, data: { ...ok(items), meta: { requestId: 'req_1', nextCursor: null } } });
const medicine = (id: string, brandName: string, prescriptionRule: string) => ({
  id, brandName, prescriptionRule, genericName: 'Generic', manufacturer: 'Demo', dosageForm: 'tablet', strength: '500 mg', packSize: 'strip of 10', listedNearby: true,
});
const address = {
  id: 'ADDRESS', label: 'home', contactName: 'Asha', contactPhone: '+919000000001', line1: 'Road 12', city: 'Hyderabad', district: 'Hyderabad',
  state: 'Telangana', pincode: '500034', latitude: 17.4, longitude: 78.4, isDefault: true,
};
const order = {
  id: 'ORDER', requestNumber: 'PC-261222-ABCDE', selectionMode: 'nearby', status: 'finding_pharmacy', statusLabel: 'Finding a pharmacy', search: { radiusKm: 3, pharmaciesAsked: 2 }, createdAt: '2026-12-22T10:00:00Z',
  items: [{ id: '1', medicineName: 'Demofen', strength: '500 mg', quantity: 2, unit: 'strip of 10', allowSubstitute: false }],
  delivery: { address: 'Road 12, Hyderabad', contactName: 'Asha', contactPhone: '+919000000001' },
  prescriptions: [], timeline: [{ status: 'submitted', label: 'Request sent', at: '2026-12-22T10:00:00Z' }], canCancel: true, canAddPrescription: true, canChangePharmacy: false, reviews: [], canReview: [],
};

beforeEach(() => {
  handlers['POST /auth/refresh'] = () => ({ status: 200, data: ok(session('customer')) });
  handlers['GET /medicine-categories'] = () => ({ status: 200, data: ok([]) });
  handlers['GET /medicines'] = () =>
    page([medicine('FREE', 'Demofen', 'not_required'), medicine('RULED', 'Glucodem', 'required'), medicine('NEVER', 'Morphidem', 'prohibited')]);
  handlers['GET /customer/addresses'] = () => ({ status: 200, data: ok([address]) });
  handlers['GET /customer/requests/ORDER'] = () => ({ status: 200, data: ok(order) });
});

const openList = () => fireEvent.click(screen.getByRole('link', { name: /^List/ }));

it('builds a list and sends it once, even when the first reply is lost', async () => {
  const keys: unknown[] = [];
  let body: unknown;
  open('/customer/medicines', true);
  fireEvent.click(await screen.findByRole('button', { name: 'Add Demofen 500 mg' }));
  expect(screen.queryByRole('button', { name: /Morphidem/ })).not.toBeInTheDocument();
  expect(screen.getByText('Not sold online')).toBeInTheDocument();
  openList();
  press('One more Demofen 500 mg');
  await screen.findByText('Road 12, Hyderabad 500034');

  handlers['POST /customer/requests'] = (config) => {
    keys.push(AxiosHeaders.from(config.headers).get('Idempotency-Key'));
    body = JSON.parse(config.data as string);
    return keys.length === 1 ? failure(500, 'INTERNAL_ERROR', 'Something went wrong') : { status: 201, data: ok(order) };
  };
  press('Send request');
  expect(await screen.findByText('Something went wrong')).toBeInTheDocument();
  press('Send request');
  expect(await screen.findByRole('heading', { name: 'PC-261222-ABCDE' })).toBeInTheDocument();
  expect(keys[0]).toMatch(/^[\w-]{16,64}$/);
  expect(keys[1]).toBe(keys[0]);
  expect(body).toMatchObject({ selectionMode: 'nearby', addressId: 'ADDRESS', prescriptions: [], items: [{ medicineId: 'FREE', quantity: 2 }] });
  expect(screen.getByText(/2 pharmacies within 3 km have your request/)).toBeInTheDocument();
  expect(screen.getByRole('link', { name: 'List' })).toBeInTheDocument(); // the sent list is gone
});

it('does not send a restricted medicine without a prescription', async () => {
  open('/customer/medicines', true);
  fireEvent.click(await screen.findByRole('button', { name: 'Add Glucodem 500 mg' }));
  openList();
  expect(await screen.findByText('Add a prescription for Glucodem to continue.')).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Send request' })).toBeDisabled();
});

it('forgets the unsent list on sign-out', async () => {
  handlers['POST /auth/logout'] = () => ({ status: 200, data: ok({}) });
  open('/customer/medicines', true);
  fireEvent.click(await screen.findByRole('button', { name: 'Add Demofen 500 mg' }));
  await waitFor(() => expect(JSON.stringify({ ...sessionStorage })).toContain('Demofen'));
  press('Sign out');
  await screen.findByRole('heading', { name: 'Sign in' });
  expect(sessionStorage.length).toBe(0);
});

it('explains an empty search', async () => {
  handlers['GET /medicines'] = () => page([]);
  open('/customer/medicines?q=zzz', true);
  expect(await screen.findByText('No medicine in our list matches this.')).toBeInTheDocument();
});

it('cancels only after the reason is given and the API agrees', async () => {
  open('/customer/requests/ORDER', true);
  fireEvent.click(await screen.findByRole('button', { name: 'Cancel request' }));
  const dialog = within(screen.getByRole('dialog'));
  fireEvent.click(dialog.getByRole('button', { name: 'Cancel request' }));
  expect(await dialog.findByText('Enter a reason')).toBeInTheDocument();
  expect(calls).not.toContain('POST /customer/requests/ORDER/cancel');

  type('Why are you cancelling?', 'Found it');
  handlers['POST /customer/requests/ORDER/cancel'] = () => failure(409, 'TOO_LATE_TO_CANCEL', 'Too late');
  fireEvent.click(dialog.getByRole('button', { name: 'Cancel request' }));
  expect(await dialog.findByText('Too late')).toBeInTheDocument();
  handlers['POST /customer/requests/ORDER/cancel'] = () => ({
    status: 200, data: ok({ ...order, status: 'cancelled', statusLabel: 'Cancelled', canCancel: false }),
  });
  fireEvent.click(dialog.getByRole('button', { name: 'Cancel request' }));
  expect(await screen.findByText('Cancelled')).toBeInTheDocument();
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
});

it('tells the customer why a pharmacy dropped out, and lets them ask again when nobody accepts', async () => {
  let shown: object = { ...order, statusNote: 'The pharmacy cannot supply this order: Out of stock.', search: { radiusKm: 5, pharmaciesAsked: 1 } };
  handlers['GET /customer/requests/ORDER'] = () => ({ status: 200, data: ok(shown) });
  open('/customer/requests/ORDER', true);
  expect(await screen.findByText('The pharmacy cannot supply this order: Out of stock. We are asking other pharmacies.')).toBeInTheDocument();
  expect(screen.getByText(/1 pharmacy within 5 km has your request/)).toBeInTheDocument();
  cleanup();

  shown = { ...order, status: 'no_pharmacy_found', statusLabel: 'No pharmacy accepted', search: undefined, canChangePharmacy: true, statusNote: 'No other pharmacy within 8 km can take your request now' };
  handlers['POST /customer/requests/ORDER/change-pharmacy'] = () => ({ status: 200, data: ok(order) });
  open('/customer/requests/ORDER', true);
  fireEvent.click(await screen.findByRole('button', { name: 'Ask nearby pharmacies again' }));
  expect(await screen.findByText(/2 pharmacies within 3 km have your request/)).toBeInTheDocument();
});

it('refuses the wrong kind of file before uploading', async () => {
  open('/customer/requests/ORDER', true);
  fireEvent.click(await screen.findByRole('button', { name: 'Add a prescription' }));
  fireEvent.change(screen.getByLabelText('Choose a photo or PDF', { selector: 'input' }), {
    target: { files: [new File(['x'], 'notes.txt', { type: 'text/plain' })] },
  });
  expect(await screen.findByText('Use a JPG, PNG or PDF file')).toBeInTheDocument();
  expect(calls).not.toContain('POST /files');
});

it('confirms an email with a code and updates the page', async () => {
  handlers['GET /auth/sessions'] = () => ({ status: 200, data: ok([]) });
  handlers['POST /me/contact-change'] = () => ({ status: 200, data: ok(sent) });
  handlers['POST /me/contact-change/confirm'] = () => ({ status: 200, data: ok({ ...session('customer').user, emailVerified: true }) });
  open('/customer/account', true);
  fireEvent.click(await screen.findByRole('button', { name: 'Confirm email' }));
  press('Send a code');
  await screen.findByLabelText('6-digit code');
  type('6-digit code', '123456');
  press('Continue');
  expect(await screen.findByText('Your email is confirmed')).toBeInTheDocument();
  expect(screen.queryByText('Not confirmed')).not.toBeInTheDocument();
});
