import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';
import { openPaymentPage } from './services/paymentPage';
import { calls, failure, handlers, ok, open, press, session, type } from './testing/network';
import { sumMoney } from './utils/money';

vi.mock('./services/paymentPage', () => ({ openPaymentPage: vi.fn(() => Promise.resolve()) }));

const reply = (data: unknown, status = 200) => ({ status, data: ok(data) });
const soon = () => new Date(Date.now() + 10 * 60_000).toISOString();
const at = '2026-12-22T10:00:00Z';
const as = (role: 'pharmacy' | 'admin' | 'customer') => {
  handlers['POST /auth/refresh'] = () => reply(session(role));
};
const line = {
  id: '1', requestItemId: '1', lineType: 'requested', requestedName: 'Demofen', requestedQuantity: 2, medicineName: 'Demofen', strength: '500 mg', quantity: 2,
  unit: 'strip of 10', mrp: '50.00', unitPrice: '45.00', taxPercent: 5, lineTotal: '90.00', customerDecision: 'not_needed',
};
const quotation = {
  id: 'QUOTE', requestId: 'REQ', requestNumber: 'PC-1', pharmacyName: 'Asha Medicals', version: 1, status: 'accepted', items: [line, { ...line, id: '2', medicineName: 'Gone', lineType: 'unavailable' }],
  medicineTotal: '90.00', discount: '0.00', deliveryFee: '40.00', platformFee: '5.00', serviceTax: '8.10', grandTotal: '143.10',
};
const request = {
  id: 'REQ', requestNumber: 'PC-1', selectionMode: 'nearby', status: 'payment_pending', statusLabel: 'Waiting for your payment', createdAt: at,
  items: [{ id: '1', medicineName: 'Demofen', quantity: 2, unit: 'strip of 10', allowSubstitute: false }], delivery: { address: 'Road 12', contactName: 'Asha', contactPhone: '+919000000001' },
  pharmacy: { id: 'SHOP', name: 'Asha Medicals', area: 'Ameerpet' }, quotation, answerBefore: soon(), prescriptions: [], timeline: [],
  canCancel: true, canAddPrescription: false, canChangePharmacy: false, reviews: [], canReview: [], canRequestRefund: false,
};
const payment = { id: 'PAY', requestId: 'REQ', requestNumber: 'PC-1', amount: '143.10', status: 'created', isTest: true, createdAt: at, expiresAt: soon(), attempts: [] as object[] };
const paid = { ...payment, status: 'captured', capturedAt: at };

beforeEach(() => {
  as('customer');
  vi.mocked(openPaymentPage).mockClear();
});

it('opens the payment page without telling the API an amount', async () => {
  let body: unknown;
  handlers['GET /customer/requests/REQ'] = () => reply(request);
  handlers['POST /customer/requests/REQ/payments'] = (config) => {
    body = config.data;
    return reply({ paymentId: 'PAY', provider: 'mock', isTest: true, amount: '143.10', providerSession: 'http://localhost:4000/dev-gateway/x' }, 201);
  };
  open('/customer/requests/REQ', true);
  fireEvent.click(await screen.findByRole('button', { name: 'Pay ₹143.10' }));
  await waitFor(() => expect(openPaymentPage).toHaveBeenCalledWith(expect.objectContaining({ paymentId: 'PAY' })));
  expect(body).toBeUndefined();
});

it('does not open a payment page when the API refuses', async () => {
  handlers['GET /customer/requests/REQ'] = () => reply(request);
  handlers['POST /customer/requests/REQ/payments'] = () => failure(410, 'PAYMENT_WINDOW_CLOSED', 'The time to pay ran out');
  open('/customer/requests/REQ', true);
  fireEvent.click(await screen.findByRole('button', { name: 'Pay ₹143.10' }));
  expect(await screen.findByText('The time to pay ran out')).toBeInTheDocument();
  expect(openPaymentPage).not.toHaveBeenCalled();
});

it('never says paid because of the address alone, only when the API says so', async () => {
  let current: object = payment;
  handlers['POST /customer/payments/PAY/check'] = () => reply(current);
  open('/customer/payments/PAY?status=success', true);
  expect(await screen.findByText(/We are asking the payment service/)).toBeInTheDocument();
  expect(screen.queryByText(/We received your payment/)).not.toBeInTheDocument();
  current = paid;
  expect(await screen.findByText(/We received your payment/, undefined, { timeout: 10_000 })).toBeInTheDocument();
  expect(screen.getByText('Test payment. No real money moved.')).toBeInTheDocument();
  expect(screen.queryByRole('button', { name: /^Pay/ })).not.toBeInTheDocument();
}, 15_000);

it('explains a failed payment and offers another try', async () => {
  handlers['POST /customer/payments/PAY/check'] = () => reply({ ...payment, status: 'pending', failureReason: 'Declined by the bank' });
  open('/customer/payments/PAY', true);
  expect(await screen.findByText(/Declined by the bank\. Nothing was taken/)).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Pay ₹143.10' })).toBeEnabled();
});

it('asks for a refund only for medicines that were supplied', async () => {
  let body: unknown;
  handlers['GET /customer/requests/REQ'] = () => reply({ ...request, status: 'delivered', statusLabel: 'Delivered', answerBefore: undefined, canCancel: false, canRequestRefund: true, payment: paid, billNumber: '2627-00001' });
  handlers['POST /customer/requests/REQ/refund-requests'] = (config) => {
    body = JSON.parse(config.data as string);
    return reply({}, 201);
  };
  open('/customer/requests/REQ', true);
  fireEvent.click(await screen.findByRole('button', { name: 'Ask for a refund' }));
  expect(screen.getAllByRole('checkbox')).toHaveLength(1);
  press('Send');
  expect(await screen.findByText('Choose at least one medicine')).toBeInTheDocument();
  fireEvent.click(screen.getByRole('checkbox', { name: 'Demofen 500 mg' }));
  type('What was wrong?', 'Broken');
  press('Send');
  await waitFor(() => expect(body).toEqual({ reason: 'Broken', itemIds: ['1'] }));
});

it('makes the bill with the batches that were packed', async () => {
  as('pharmacy');
  let body: unknown;
  const order = { preparationStatus: 'preparing', isTest: true, paidAt: at, lines: [{ id: '1', medicineName: 'Demofen', unit: 'strip of 10', quantity: 2, batches: [{ batchNumber: 'B1', expiresOn: '2027-10-01', quantity: 1 }] }] };
  handlers['GET /pharmacy/requests/REQ'] = () =>
    reply({
      id: 'REQ', requestNumber: 'PC-1', tab: 'paid', status: 'paid', statusLabel: 'Paid', distanceMeters: 900, area: 'Hyderabad', createdAt: at, hasPrescription: false,
      items: [], reservation: { id: 'HOLD', attemptNumber: 1, status: 'converted' }, quotations: [], order,
    });
  handlers['POST /pharmacy/orders/REQ/bill'] = (config) => {
    body = JSON.parse(config.data as string);
    return failure(422, 'BATCHES_WRONG', 'Demofen: the batches add up to 3, but 2 were paid for');
  };
  open('/pharmacy/requests/REQ', true);
  expect(await screen.findByLabelText('Batch number')).toHaveValue('B1');
  press('Add another batch of Demofen');
  fireEvent.change(screen.getAllByLabelText('Batch number')[1]!, { target: { value: 'B2' } });
  fireEvent.change(screen.getAllByLabelText('Expiry date')[1]!, { target: { value: '2027-11-01' } });
  fireEvent.change(screen.getAllByLabelText('Quantity')[1]!, { target: { value: '2' } });
  press('Make the bill');
  expect(await screen.findByText(/add up to 3/)).toBeInTheDocument();
  expect(body).toEqual({
    lines: [
      { quotationItemId: '1', batchNumber: 'B1', expiresOn: '2027-10-01', quantity: 1 },
      { quotationItemId: '1', batchNumber: 'B2', expiresOn: '2027-11-01', quantity: 2 },
    ],
  });
});

it('shows an administrator who must decide about a refund', async () => {
  as('admin');
  handlers['GET /admin/refunds'] = () =>
    reply([{
      id: 'BACK', requestId: 'REQ', requestNumber: 'PC-1', amount: '45.00', medicineAmount: '45.00', serviceAmount: '0.00', borneBy: 'pharmacy', raisedBySystem: false,
      status: 'requested', isTest: true, reason: 'Broken', createdAt: at, steps: [{ action: 'refund.requested', at, by: 'Demo Admin' }],
    }]);
  handlers['POST /admin/refunds/BACK/decision'] = () => failure(422, 'SECOND_PERSON_NEEDED', 'Another administrator must decide');
  open('/admin/refunds', true);
  fireEvent.click(await screen.findByRole('button', { name: 'Approve the refund for PC-1' }));
  type('Reason', 'Seen the photo');
  press('Approve and send');
  expect(await screen.findByText('Another administrator must decide')).toBeInTheDocument();
});

it('records one bank transfer for one payee with the exact total', async () => {
  as('admin');
  let body: unknown;
  const row = { payeeId: 'SHOP', payeeName: 'Asha Medicals', payeeRole: 'pharmacy', kind: 'pharmacy_sale', grossAmount: '0', commission: '0', commissionTax: '0', statutoryDeductions: '0', status: 'eligible', isTest: true, createdAt: at };
  handlers['GET /admin/settlements'] = () =>
    reply([
      { ...row, id: 'A', requestNumber: 'PC-1', netAmount: '100.10' },
      { ...row, id: 'B', requestNumber: 'PC-2', netAmount: '-20.20', kind: 'adjustment' },
      { ...row, id: 'C', requestNumber: 'PC-3', netAmount: '5.00', payeeId: 'OTHER', payeeName: 'Ravi Medicals' },
    ]);
  handlers['GET /admin/pharmacies/SHOP/payout-accounts'] = () => reply([]);
  handlers['POST /admin/settlements/mark-paid'] = (config) => {
    body = JSON.parse(config.data as string);
    return reply([]);
  };
  open('/admin/payouts', true);
  await screen.findByRole('button', { name: 'Check and pay Asha Medicals' });
  expect(calls.some((call) => call.includes('payout-accounts'))).toBe(false);
  press('Check and pay Asha Medicals');
  const dialog = within(screen.getByRole('dialog'));
  expect(dialog.getByText('To transfer: ₹79.90')).toBeInTheDocument();
  type('Bank reference (UTR)', 'utr12345');
  press('Record as paid');
  await waitFor(() => expect(body).toMatchObject({ settlementIds: ['A', 'B'], bankReference: 'UTR12345', expectedTotal: '79.90' }));
});

it('adds money without rounding errors', () => {
  expect(sumMoney(['0.10', '0.20', '-0.30', '1234567.89'])).toBe('1234567.89');
});
