import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { beforeEach, expect, it } from 'vitest';
import { startRow, checkRow } from './components/pharmacy/quotationRows';
import { calls, failure, handlers, ok, open, press, session, type } from './testing/network';

const reply = (data: unknown, status = 200) => ({ status, data: ok(data) });
const soon = () => new Date(Date.now() + 10 * 60_000).toISOString();
const business = {
  id: 'SHOP', name: 'Asha Medicals', ownerName: 'Ravi', contactPhone: '+919876500001', contactEmail: 'shop@example.com', licenceNumber20: 'TS-20-1',
  licenceExpiresOn: '2028-01-01', pharmacistName: 'Meena Iyer', pharmacistRegistration: 'TS-12345', line1: 'Shop 4', city: 'Hyderabad', district: 'Hyderabad',
  state: 'Telangana', pincode: '500016', latitude: 17.4375, longitude: 78.4483, openingHours: { mon: [['09:00', '21:00']] }, isAcceptingRequests: true,
  verificationStatus: 'approved', isLicenceCurrent: true, requiredDocuments: ['drug_licence_20', 'pharmacist_registration'],
};
const counts = {
  totalRequests: 9, newRequests: 3, accepted: 1, pendingQuotations: 2, customerApproved: 0, paid: 0, awaitingCollection: 0, completed: 0, rejected: 1, revenue: '0.00',
};
const listing = { mrp: '50.00', price: '45.00', taxPercent: 5, stock: 20, isAvailable: true };
const item = {
  id: '1', medicineName: 'Demofen', strength: '500 mg', genericName: 'Paracetamol', manufacturer: 'Demo', quantity: 2, unit: 'strip of 10',
  allowSubstitute: true, prescriptionRule: 'not_required' as const, listing,
};
const fresh = {
  id: 'REQ', requestNumber: 'PC-261222-ABCDE', tab: 'new', status: 'submitted', statusLabel: 'New request', distanceMeters: 1800, area: 'Hyderabad 500034',
  createdAt: '2026-12-22T10:00:00Z', hasPrescription: true, items: [item],
};
const held = () => ({
  ...fresh, tab: 'working', status: 'pharmacy_reviewing', statusLabel: 'Checking', customerName: 'Asha Rao', quotations: [] as object[],
  reservation: { id: 'HOLD', attemptNumber: 1, status: 'active', expiresAt: soon() },
  prescriptions: [{ fileId: 'PAPER', patientName: 'Asha Rao' }],
  items: [{ ...item, substitutes: [{ medicineId: 'OTHER', medicineName: 'Paracalm 500 mg', manufacturer: 'Demo B', unit: 'strip of 15', listing: { ...listing, mrp: '40.00', price: '30.00' } }] }],
});
const quotation = {
  id: 'QUOTE', requestId: 'REQ', requestNumber: 'PC-261222-ABCDE', pharmacyName: 'Asha Medicals', version: 1, status: 'draft',
  items: [{
    id: '1', requestItemId: '1', lineType: 'requested', requestedName: 'Demofen', requestedQuantity: 2, medicineName: 'Demofen', strength: '500 mg', quantity: 2,
    unit: 'strip of 10', mrp: '50.00', unitPrice: '45.00', taxPercent: 5, lineTotal: '90.00', customerDecision: 'not_needed',
  }],
  medicineTotal: '90.00', discount: '0.00', deliveryFee: '40.00', platformFee: '5.00', serviceTax: '8.10', grandTotal: '143.10',
};

const as = (role: 'pharmacy' | 'admin' | 'customer') => {
  handlers['POST /auth/refresh'] = () => reply(session(role));
};
beforeEach(() => {
  as('pharmacy');
  handlers['GET /pharmacy/profile'] = () => reply(business);
  handlers['GET /pharmacy/dashboard'] = () => reply(counts);
});

it('sends an owner without a profile to the registration, and shows no work', async () => {
  handlers['GET /pharmacy/profile'] = () => failure(404, 'NO_PROFILE');
  open('/pharmacy/dashboard', true);
  expect(await screen.findByRole('link', { name: 'Start' })).toHaveAttribute('href', '/pharmacy/business');
  expect(calls).not.toContain('GET /pharmacy/dashboard');
});

it('shows the counts, and stops new requests', async () => {
  open('/pharmacy/dashboard', true);
  expect(await screen.findByRole('link', { name: '3 New requests' })).toHaveAttribute('href', '/pharmacy/requests?tab=new');
  handlers['PUT /pharmacy/accepting-requests'] = () => reply({ ...business, isAcceptingRequests: false });
  press('Stop new requests');
  expect(await screen.findByRole('button', { name: 'Take new requests' })).toBeInTheDocument();
});

it('names the documents that are missing', async () => {
  handlers['GET /pharmacy/profile'] = () => reply({ ...business, verificationStatus: 'draft' });
  handlers['GET /pharmacy/documents'] = () => reply([]);
  handlers['GET /service-areas'] = () => reply([{ name: 'Hyderabad', state: 'Telangana', districts: ['Hyderabad'], latitude: 17, longitude: 78, radiusKm: 25 }]);
  handlers['POST /pharmacy/submit'] = () => failure(409, 'DOCUMENTS_MISSING', 'Add every document', [{ field: 'pharmacist_registration', message: 'Add' }]);
  open('/pharmacy/business', true);
  fireEvent.click(await screen.findByRole('button', { name: 'Send for approval' }));
  expect(await screen.findByText("Missing: Pharmacist's registration")).toBeInTheDocument();
});

it('accepts a request, then shows the customer', async () => {
  let current: object = fresh;
  handlers['GET /pharmacy/requests/REQ'] = () => reply(current);
  open('/pharmacy/requests/REQ', true);
  await screen.findByRole('heading', { name: 'Can you supply this?' });
  expect(screen.queryByText('Asha Rao')).not.toBeInTheDocument();
  handlers['POST /pharmacy/requests/REQ/reserve'] = () => {
    current = held();
    return reply({ id: 'HOLD' }, 201);
  };
  handlers['POST /pharmacy/reservations/HOLD/start-review'] = () => reply({ id: 'HOLD' });
  press('Accept and check it');
  expect(await screen.findByText('Asha Rao')).toBeInTheDocument();
  expect(screen.getByText(/Send your quotation before/)).toBeInTheDocument();
});

it('says so when another pharmacy was faster', async () => {
  handlers['GET /pharmacy/requests/REQ'] = () => reply(fresh);
  handlers['POST /pharmacy/requests/REQ/reserve'] = () => failure(409, 'NO_LONGER_AVAILABLE', 'This request is no longer available');
  open('/pharmacy/requests/REQ', true);
  fireEvent.click(await screen.findByRole('button', { name: 'Accept and check it' }));
  expect(await screen.findByText('This request is no longer available')).toBeInTheDocument();
});

it('fills the price list in, checks prices, and sends only after showing the total', async () => {
  let current = held();
  let body: unknown;
  handlers['GET /pharmacy/requests/REQ'] = () => reply(current);
  handlers['POST /pharmacy/reservations/HOLD/quotations'] = (config) => {
    body = JSON.parse(config.data as string);
    current = { ...current, quotations: [quotation] };
    return reply(quotation, 201);
  };
  open('/pharmacy/requests/REQ', true);
  expect(await screen.findByLabelText('Price in ₹')).toHaveValue('45.00');
  type('Price in ₹', '51');
  press('Save and see the total');
  expect(await screen.findByText('Above the MRP')).toBeInTheDocument();
  expect(body).toBeUndefined();
  type('Price in ₹', '45');
  press('Save and see the total');
  expect(await screen.findByText('₹143.10')).toBeInTheDocument();
  expect(body).toEqual({ items: [{ lineType: 'requested', requestItemId: '1', quantity: 2, mrp: '50.00', unitPrice: '45', taxPercent: 5 }], discount: '0', notes: '' });

  handlers['POST /pharmacy/quotations/QUOTE/submit'] = () => failure(422, 'PRESCRIPTION_NOT_APPROVED', 'A pharmacist must check every prescription');
  press('Send to the customer');
  expect(await screen.findByText('A pharmacist must check every prescription')).toBeInTheDocument();
});

it('needs a reason to reject a prescription', async () => {
  handlers['GET /pharmacy/requests/REQ'] = () => reply(held());
  open('/pharmacy/requests/REQ', true);
  fireEvent.click(await screen.findByRole('button', { name: 'Record the check' }));
  fireEvent.change(await screen.findByLabelText('Result'), { target: { value: 'rejected' } });
  expect(screen.getByLabelText('Checked by')).toHaveValue('Meena Iyer');
  press('Record the result');
  expect(await screen.findByText('Say why it is rejected')).toBeInTheDocument();
  expect(calls.some((call) => call.includes('/review'))).toBe(false);
});

it('starts a quotation from real stock', () => {
  expect(startRow({ ...item, listing: { ...listing, stock: 1 } }, undefined)).toMatchObject({ lineType: 'requested', quantity: '1' });
  expect(startRow({ ...item, listing: { ...listing, stock: 0 } }, undefined).lineType).toBe('unavailable');
  const row = startRow(item, undefined);
  expect(checkRow({ ...row, quantity: '3' }, item)).toEqual({ quantity: 'At most 2' });
  expect(checkRow({ ...row, lineType: 'substitute' }, item)).toMatchObject({ medicineId: 'Choose the substitute', substitutionReason: 'Tell the customer why' });
});

it('lets the customer decide about a substitute before accepting the exact total', async () => {
  as('customer');
  const line = { ...quotation.items[0]!, lineType: 'substitute', medicineName: 'Paracalm', substitutionReason: 'In stock', customerDecision: 'pending' };
  let offer = { ...quotation, status: 'submitted', items: [line] };
  let accepted: unknown;
  handlers['GET /customer/requests/REQ'] = () =>
    reply({
      id: 'REQ', requestNumber: 'PC-261222-ABCDE', selectionMode: 'selected', status: 'quotation_pending_approval', statusLabel: 'Quotation ready for you',
      createdAt: '2026-12-22T10:00:00Z', items: [item], delivery: { address: 'Road 12', contactName: 'Asha', contactPhone: '+919000000001' },
      pharmacy: { id: 'SHOP', name: 'Asha Medicals', area: 'Ameerpet' }, quotation: offer, answerBefore: soon(), prescriptions: [], timeline: [], canCancel: true,
      canAddPrescription: false, canChangePharmacy: false, reviews: [], canReview: [],
    });
  handlers['POST /customer/quotations/QUOTE/substitutions/1'] = () => {
    offer = { ...offer, items: [{ ...line, customerDecision: 'approved' }] };
    return reply(offer);
  };
  handlers['POST /customer/quotations/QUOTE/accept'] = (config) => {
    accepted = JSON.parse(config.data as string);
    return failure(409, 'TOTAL_CHANGED', 'The total has changed');
  };
  open('/customer/requests/REQ', true);
  expect(await screen.findByRole('button', { name: 'Accept ₹143.10' })).toBeDisabled();
  press('Take this one');
  await waitFor(() => expect(screen.getByRole('button', { name: 'Accept ₹143.10' })).toBeEnabled());
  press('Accept ₹143.10');
  expect(await screen.findByText('The total has changed')).toBeInTheDocument();
  expect(accepted).toEqual({ expectedTotal: '143.10' });
});

it('lets an administrator approve only what the API allows, and asks for a reason to refuse', async () => {
  as('admin');
  const file = {
    profile: { ...business, verificationStatus: 'submitted' }, documents: [{ id: 'DOC', documentType: 'drug_licence_20', status: 'pending', isExpired: false }],
    completedOrders: 0, quoteAcceptancePercent: 0, expiredReservations: 0,
  };
  handlers['GET /admin/pharmacies/SHOP'] = () => reply(file);
  handlers['POST /admin/pharmacies/SHOP/decision'] = () =>
    failure(409, 'DOCUMENTS_NOT_APPROVED', 'Approve every required document first', [{ field: 'drug_licence_20', message: 'x' }]);
  open('/admin/pharmacies/SHOP', true);
  fireEvent.click(await screen.findByRole('button', { name: 'Approve pharmacy' }));
  expect(await screen.findByText('Approve first: Drug licence, Form 20')).toBeInTheDocument();
  press('Do not approve');
  const dialog = within(screen.getByRole('dialog'));
  fireEvent.click(dialog.getByRole('button', { name: 'Do not approve' }));
  expect(await dialog.findByText('Enter a reason')).toBeInTheDocument();
});
