import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';
import { ApiError } from './services/apiClient';
import { findPosition } from './services/position';
import { calls, failure, handlers, ok, open, press, session, type } from './testing/network';

vi.mock('./services/position', () => {
  const place = { latitude: 17.4375, longitude: 78.4483 };
  return { findPosition: vi.fn(() => Promise.resolve({ ...place, accuracyMeters: 8, recordedAt: new Date().toISOString() })), findPlace: vi.fn(() => Promise.resolve(place)) };
});
// The camera and the reading of a picture are tried in a real browser. Here the "camera" reads one text at once.
vi.mock('./components/rider/QrScanner', () => ({ QrScanner: ({ onRead }: { onRead: (text: string) => void }) => <button onClick={() => onRead('PCQR.1.token.signature')}>Camera</button> }));

const reply = (data: unknown, status = 200) => ({ status, data: ok(data) });
const list = (items: unknown[]) => ({ status: 200, data: { ...ok(items), meta: { requestId: 'req_1', nextCursor: null } } });
const at = '2026-12-22T10:00:00Z';
const soon = () => new Date(Date.now() + 25_000).toISOString();
const as = (role: 'rider' | 'pharmacy' | 'admin' | 'customer') => {
  handlers['POST /auth/refresh'] = () => reply(session(role));
};
const body = (config: { data?: unknown }) => JSON.parse(String(config.data)) as unknown;

const rider = {
  id: 'RIDER', fullName: 'Ravi Kumar', phone: '+919000000004', areaName: 'Hyderabad', address: 'Road 1', vehicleType: 'motorcycle', vehicleNumber: 'TS09AB1234', licenceLast4: '4321',
  licenceExpiresOn: '2030-01-01', maxActiveDeliveries: 1, verificationStatus: 'approved', isLicenceCurrent: true, isOnline: false, offersReceived: 3, offersAccepted: 2,
  requiredDocuments: ['identity_proof', 'photo'],
};
const dashboard = {
  isOnline: false, verificationStatus: 'approved', offers: [] as object[], active: [] as object[], completed: 4, cancelled: 1, completedToday: 2, earnedToday: '64.00', pendingSettlement: { onHold: '0.00', eligible: '96.00' },
};
const pharmacy = { name: 'Asha Medicals', address: 'Road 12, Ameerpet', latitude: 17.4375, longitude: 78.4483 };
const offer = { id: 'OFFER', requestNumber: 'PC-1', status: 'offered', pharmacy, distanceMeters: 1200, dropArea: 'Hyderabad 500034', tripMeters: 2400, earning: '32.00', isPacked: false, expiresAt: soon(), createdAt: at };
const mine = { ...offer, status: 'accepted', expiresAt: undefined, pharmacy: { ...pharmacy, phone: '+919000000003' }, orderStatus: 'rider_at_pharmacy', orderStatusLabel: 'At the pharmacy', nextStep: 'scan' };
const carried = {
  ...mine, orderStatus: 'out_for_delivery', orderStatusLabel: 'Close to the customer', nextStep: 'deliver',
  dropoff: { address: 'Flat 4, Road 3', latitude: 17.41, longitude: 78.43, contactName: 'Asha Rao', contactPhone: '+919000000001' },
};

beforeEach(() => {
  as('rider');
  handlers['GET /rider/profile'] = () => reply(rider);
  handlers['GET /rider/dashboard'] = () => reply(dashboard);
  handlers['POST /rider/locations'] = () => reply({ accepted: 1 });
  vi.mocked(findPosition).mockClear();
});

it('reads no position while the rider is offline, and shares it after going online', async () => {
  let isOnline = false;
  let sent: unknown;
  handlers['GET /rider/dashboard'] = () => reply({ ...dashboard, isOnline });
  handlers['PUT /rider/availability'] = (config) => {
    sent = body(config);
    isOnline = true;
    return reply({ ...rider, isOnline });
  };
  open('/rider/dashboard', true);
  expect(await screen.findByText('You are offline')).toBeInTheDocument();
  expect(findPosition).not.toHaveBeenCalled();
  expect(calls).not.toContain('POST /rider/locations');
  press('Go online');
  expect(await screen.findByText('You are online')).toBeInTheDocument();
  expect(sent).toEqual({ online: true, latitude: 17.4375, longitude: 78.4483 });
  await waitFor(() => expect(calls).toContain('POST /rider/locations'));
});

it('says so when the browser does not share the position', async () => {
  vi.mocked(findPosition).mockRejectedValueOnce(new ApiError('Your browser does not share your position', { code: 'POSITION_DENIED' }));
  handlers['GET /rider/dashboard'] = () => reply({ ...dashboard, isOnline: true });
  open('/rider/dashboard', true);
  expect(await screen.findByText('Your browser does not share your position')).toBeInTheDocument();
  expect(calls).not.toContain('POST /rider/locations');
});

it('shows an offer without the address of the customer, and says when another rider was faster', async () => {
  handlers['GET /rider/dashboard'] = () => reply({ ...dashboard, isOnline: true, offers: [offer] });
  handlers['POST /rider/offers/OFFER/accept'] = () => failure(409, 'OFFER_TAKEN', 'Another rider was faster');
  open('/rider/dashboard', true);
  expect(await screen.findByText('New delivery, ₹32.00')).toBeInTheDocument();
  expect(screen.getByText('Hyderabad 500034')).toBeInTheDocument();
  press('Accept PC-1');
  expect(await screen.findByText('Another rider was faster')).toBeInTheDocument();
});

it('leads a new rider through the registration', async () => {
  let saved: object | undefined;
  handlers['GET /rider/profile'] = () => (saved ? reply(saved) : failure(404, 'NO_PROFILE'));
  handlers['GET /rider/dashboard'] = () => failure(404, 'NO_PROFILE');
  handlers['GET /service-areas'] = () => reply([{ name: 'Hyderabad', state: 'Telangana', districts: ['Hyderabad'], latitude: 17.4, longitude: 78.4, radiusKm: 30 }]);
  handlers['GET /rider/documents'] = () => reply([]);
  let sent: unknown;
  handlers['PUT /rider/profile'] = (config) => {
    sent = body(config);
    saved = { ...rider, verificationStatus: 'draft' };
    return reply(saved);
  };
  handlers['POST /rider/submit'] = () => failure(409, 'DOCUMENTS_MISSING', 'Add every required document', [{ field: 'photo', message: 'Add this document' }]);
  open('/rider/registration', true);
  fireEvent.click(await screen.findByRole('button', { name: 'Save details' }));
  expect(await screen.findByText('Enter the number of your vehicle')).toBeInTheDocument();
  type('Your home address', 'Road 1');
  type('Vehicle', 'bicycle');
  expect(screen.queryByLabelText('Last 4 characters of your driving licence')).not.toBeInTheDocument();
  press('Save details');
  await waitFor(() => expect(sent).toEqual({ areaName: 'Hyderabad', address: 'Road 1', vehicleType: 'bicycle' }));
  fireEvent.click(await screen.findByRole('button', { name: 'Send for approval' }));
  expect(await screen.findByText('Missing: Photo of the face')).toBeInTheDocument();
});

it('goes on only when the API accepts the scanned code', async () => {
  let current: object = mine;
  let isRight = false;
  let sent: unknown;
  handlers['GET /rider/deliveries/OFFER'] = () => reply(current);
  handlers['POST /rider/deliveries/OFFER/scan'] = (config) => {
    sent = body(config);
    if (!isRight) return failure(409, 'WRONG_PHARMACY', 'This code belongs to another pharmacy');
    current = { ...mine, orderStatus: 'qr_verified', nextStep: 'wait_for_handover' };
    return reply(current);
  };
  open('/rider/deliveries/OFFER', true);
  fireEvent.click(await screen.findByRole('button', { name: 'Scan the code' }));
  fireEvent.click(await screen.findByRole('button', { name: 'Camera', hidden: true }));
  expect(await screen.findByText('This code belongs to another pharmacy')).toBeInTheDocument();
  expect(sent).toEqual({ qrToken: 'PCQR.1.token.signature', latitude: 17.4375, longitude: 78.4483 });
  expect(screen.queryByText('The code is right.')).not.toBeInTheDocument();
  isRight = true;
  fireEvent.click(screen.getByRole('button', { name: 'Scan again', hidden: true }));
  fireEvent.click(await screen.findByRole('button', { name: 'Camera', hidden: true }));
  expect(await screen.findByText('The code is right.')).toBeInTheDocument();
});

it('finishes a delivery only with the code of the customer', async () => {
  let current: object = carried;
  handlers['GET /rider/deliveries/OFFER'] = () => reply(current);
  handlers['POST /rider/deliveries/OFFER/deliver'] = (config) => {
    if ((body(config) as { code: string }).code !== '123456') return failure(400, 'OTP_INVALID', 'This code is wrong. 4 tries left');
    current = { ...mine, status: 'completed', orderStatus: undefined, nextStep: undefined, endedAt: at };
    return reply(current);
  };
  open('/rider/deliveries/OFFER', true);
  type((await screen.findByLabelText('Delivery code')) && 'Delivery code', '12');
  press('Confirm the delivery');
  expect(await screen.findByText('Enter the 6 digits')).toBeInTheDocument();
  type('Delivery code', '111 111');
  press('Confirm the delivery');
  expect(await screen.findByText('This code is wrong. 4 tries left')).toBeInTheDocument();
  type('Delivery code', '123456');
  press('Confirm the delivery');
  expect(await screen.findByText(/You earned ₹32.00/)).toBeInTheDocument();
  expect(screen.queryByText('Flat 4, Road 3')).not.toBeInTheDocument();
});

const order = {
  id: 'REQ', requestNumber: 'PC-1', selectionMode: 'nearby', status: 'rider_to_customer', statusLabel: 'Rider is on the way to you', createdAt: at,
  items: [{ id: '1', medicineName: 'Demofen', quantity: 2, unit: 'strip of 10', allowSubstitute: false }], delivery: { address: 'Road 12', contactName: 'Asha', contactPhone: '+919000000001' },
  pharmacy: { id: 'SHOP', name: 'Asha Medicals', area: 'Ameerpet' }, prescriptions: [], timeline: [], canCancel: false, canAddPrescription: false, canChangePharmacy: false, reviews: [], canReview: [], canRequestRefund: false,
};

it('shows the customer the code and never an old position as if it were live', async () => {
  as('customer');
  const tracking = {
    rider: { name: 'Ravi', vehicleType: 'motorcycle', vehicleNumber: 'TS09AB1234', phone: '+919000000004' }, pharmacy, destination: { latitude: 17.41, longitude: 78.43 }, headingTo: 'customer',
    position: { latitude: 17.4375, longitude: 78.4483, recordedAt: at, isStale: false }, etaMinutes: 11,
  };
  handlers['GET /customer/requests/REQ'] = () => reply(order);
  handlers['GET /customer/requests/REQ/tracking'] = () => reply(tracking);
  handlers['GET /customer/requests/REQ/delivery-code'] = () => reply({ code: '482913', expiresAt: soon(), isLocked: false });
  open('/customer/requests/REQ', true);
  expect(await screen.findByText('482913')).toBeInTheDocument();
  expect(await screen.findByText(/About 3\.6 km from you, roughly 11 min/)).toBeInTheDocument();
  expect(screen.getByText(/no map is connected/)).toBeInTheDocument();
  cleanup();

  handlers['GET /customer/requests/REQ/tracking'] = () => reply({ ...tracking, etaMinutes: undefined, position: { ...tracking.position, isStale: true } });
  handlers['GET /customer/requests/REQ/delivery-code'] = () => reply({ code: '482913', expiresAt: soon(), isLocked: true });
  open('/customer/requests/REQ', true);
  expect(await screen.findByText(/Last seen at/)).toBeInTheDocument();
  expect(await screen.findByText(/wrong code was entered too often/)).toBeInTheDocument();
  expect(screen.queryByText('482913')).not.toBeInTheDocument();
});

it('asks for no code and no rider while the order still waits for one', async () => {
  as('customer');
  handlers['GET /customer/requests/REQ'] = () => reply({ ...order, status: 'paid', statusLabel: 'Paid' });
  open('/customer/requests/REQ', true);
  expect(await screen.findByText(/we are looking for a rider nearby/)).toBeInTheDocument();
  expect(calls.some((call) => call.includes('tracking') || call.includes('delivery-code'))).toBe(false);
});

it('lets a pharmacy hand over only after the scan and with a packed order', async () => {
  as('pharmacy');
  const paid = { preparationStatus: 'ready', isTest: true, paidAt: at, lines: [], bill: { id: 'BILL', billNumber: 'B-1', netTotal: '90.00', createdAt: at } };
  const request = { id: 'REQ', requestNumber: 'PC-1', tab: 'paid', status: 'rider_at_pharmacy', statusLabel: 'Rider reached the pharmacy', distanceMeters: 2400, area: 'Banjara Hills', createdAt: at, hasPrescription: false, items: [], order: paid };
  const card = { name: 'Ravi Kumar', vehicleType: 'motorcycle', vehicleNumber: 'TS09AB1234', photoUrl: 'http://localhost/photo', arrivedAt: at };
  let status = 'rider_at_pharmacy';
  let current: object = card;
  handlers['GET /pharmacy/requests/REQ'] = () => reply({ ...request, status });
  handlers['GET /pharmacy/orders/REQ/rider'] = () => reply(current);
  handlers['POST /pharmacy/orders/REQ/handover'] = () => {
    current = { ...current, handedOverAt: at };
    return reply(request);
  };
  open('/pharmacy/requests/REQ', true);
  expect(await screen.findByText('The rider is here. Ask them to scan your code.')).toBeInTheDocument();
  expect(screen.queryByRole('button', { name: /I gave the package/ })).not.toBeInTheDocument();
  cleanup();

  status = 'qr_verified';
  current = { ...card, verifiedAt: at };
  open('/pharmacy/requests/REQ', true);
  expect(await screen.findByAltText('Ravi Kumar, checked by PharmaChoice')).toBeInTheDocument();
  fireEvent.click(await screen.findByRole('button', { name: 'I gave the package to Ravi Kumar' }));
  expect(await screen.findByText(/You confirmed the handover/)).toBeInTheDocument();
});

it('replaces the code of a pharmacy with a reason', async () => {
  as('pharmacy');
  handlers['GET /pharmacy/profile'] = () => reply({ id: 'SHOP', name: 'Asha Medicals', verificationStatus: 'approved', isLicenceCurrent: true, requiredDocuments: [] });
  handlers['GET /pharmacy/qr'] = () => reply({ imageUrl: 'data:image/png;base64,OLD', issuedAt: at, expiresAt: '2027-06-20T00:00:00Z', isExpired: false });
  handlers['POST /pharmacy/qr/reissue'] = () => reply({ imageUrl: 'data:image/png;base64,NEW', issuedAt: at, expiresAt: '2027-06-20T00:00:00Z', isExpired: false }, 201);
  open('/pharmacy/rider-code', true);
  expect(await screen.findByAltText('Code for riders')).toHaveAttribute('src', 'data:image/png;base64,OLD');
  press('Make a new code');
  type('Reason', 'The sheet was stolen');
  fireEvent.click(within(screen.getByRole('dialog', { hidden: true })).getByRole('button', { name: 'Make a new code', hidden: true }));
  await waitFor(() => expect(screen.getByAltText('Code for riders')).toHaveAttribute('src', 'data:image/png;base64,NEW'));
});

it('lets an administrator approve a rider after the documents', async () => {
  as('admin');
  handlers['GET /admin/riders/RIDER'] = () =>
    reply({ profile: { ...rider, verificationStatus: 'submitted' }, documents: [{ id: 'DOC', documentType: 'photo', status: 'pending', isExpired: false }], work: { completed: 0, cancelled: 0, completedToday: 0, earnedToday: '0.00' }, active: [], completed: [], cancelled: [] });
  handlers['POST /admin/documents/rider/DOC/review'] = () => reply({ id: 'DOC', documentType: 'photo', status: 'approved', isExpired: false });
  handlers['POST /admin/riders/RIDER/decision'] = () => failure(409, 'DOCUMENTS_NOT_APPROVED', 'Approve every required document first', [{ field: 'identity_proof', message: 'Approve this document first' }]);
  open('/admin/riders/RIDER', true);
  fireEvent.click(await screen.findByRole('button', { name: 'Approve Photo of the face' }));
  await waitFor(() => expect(calls).toContain('POST /admin/documents/rider/DOC/review'));
  press('Approve rider');
  expect(await screen.findByText('Approve first: Identity proof')).toBeInTheDocument();
});

it('shows an administrator the orders without a rider and gives one to a rider who is online', async () => {
  as('admin');
  let sent: unknown;
  handlers['GET /admin/deliveries'] = () =>
    reply({ waiting: [{ requestId: 'REQ', requestNumber: 'PC-1', pharmacyName: 'Asha Medicals', area: 'Ameerpet', paidAt: at, needsAttention: true, openOffers: 0 }], active: [] });
  handlers['GET /admin/riders'] = () => list([{ ...rider, isOnline: true }, { ...rider, id: 'OTHER', fullName: 'Offline Rider' }]);
  handlers['POST /admin/requests/REQ/assign-rider'] = (config) => {
    sent = body(config);
    return reply({});
  };
  open('/admin/deliveries', true);
  expect(await screen.findByText('Nobody nearby accepted')).toBeInTheDocument();
  press('Choose a rider for PC-1');
  const choice = await screen.findByLabelText('Rider who is online');
  expect(within(choice).queryByText(/Offline Rider/)).not.toBeInTheDocument();
  type('Rider who is online', 'RIDER');
  type('Reason', 'Agreed by phone');
  fireEvent.click(screen.getByRole('button', { name: 'Give the order to this rider', hidden: true }));
  await waitFor(() => expect(sent).toEqual({ riderId: 'RIDER', reason: 'Agreed by phone' }));
});
