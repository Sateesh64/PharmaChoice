import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { beforeEach, expect, it } from 'vitest';
import { calls, failure, handlers, ok, open, press, session, type } from './testing/network';

const reply = (data: unknown) => ({ status: 200, data: ok(data) });
const list = (items: unknown[]) => ({ status: 200, data: { ...ok(items), meta: { requestId: 'req_1', nextCursor: null } } });
const body = (config: { data?: unknown }) => JSON.parse(String(config.data)) as unknown;
const as = (role: 'customer' | 'pharmacy' | 'admin') => {
  handlers['POST /auth/refresh'] = () => reply(session(role));
};
const at = '2026-12-22T10:00:00Z';

const overview = {
  from: '2026-11-23', to: '2026-12-22', includesTestPayments: true, customers: 12, pharmacies: 7, riders: 3, ridersOnline: 1, activeOrders: 4, requests: 20, completedOrders: 9, cancelledOrders: 2,
  transactionValue: '1200.00', platformRevenue: '150.70', pendingPharmacies: 0, pendingRiders: 0, pendingDocuments: 0, pendingMedicines: 0, pendingRefunds: 0, failedRefunds: 0, duePayouts: 2, openComplaints: 1,
  urgentComplaints: 0, ordersNeedingAttention: 1,
};
const failedPay = {
  key: 'rider.failed_delivery_pay_percent', group: 'Riders and deliveries', label: 'Pay for a failed delivery', value: 100, updatedAt: at,
  rule: { kind: 'number', min: 0, max: 100, unit: '% of the earning' },
};
const complaint = {
  id: 'COMPLAINT', category: 'late', subject: 'It came late', priority: 'normal', status: 'open', createdAt: at, updatedAt: at, canReply: true,
  raisedBy: { name: 'Asha Rao', role: 'customer', phone: '+919000000001', email: null },
  messages: [{ id: '1', senderRole: 'customer', senderName: 'Asha Rao', body: 'Two hours', createdAt: at }],
};
const report = {
  report: 'revenue', from: '2026-12-21', to: '2026-12-22', groupBy: 'day', includesTestPayments: true,
  columns: [{ key: 'period', label: 'From', kind: 'date' }, { key: 'orders', label: 'Finished orders', kind: 'count' }, { key: 'platformRevenue', label: 'Platform revenue', kind: 'money' }],
  rows: [{ period: '2026-12-22', orders: 2, platformRevenue: '50.70' }, { period: '2026-12-21', orders: 1, platformRevenue: '-9.00' }],
  totals: { orders: 3, platformRevenue: '41.70' },
};

beforeEach(() => as('admin'));

it('shows only the work that waits, each with a link to it', async () => {
  handlers['GET /admin/dashboard'] = () => reply(overview);
  open('/admin/dashboard', true);
  expect(await screen.findByRole('link', { name: '1 order needs help' })).toHaveAttribute('href', expect.stringContaining('/admin/orders'));
  expect(screen.getByRole('link', { name: '1 complaint to answer' })).toBeInTheDocument();
  expect(screen.queryByText(/refund.* to/)).not.toBeInTheDocument();
  expect(screen.getByText(/test payments/)).toBeInTheDocument();
});

it('changes a setting only with a number and a reason', async () => {
  let current = failedPay;
  let sent: unknown;
  handlers['GET /admin/settings'] = () => reply([current]);
  handlers[`PATCH /admin/settings/${failedPay.key}`] = (config) => {
    sent = body(config);
    current = { ...failedPay, value: 50 };
    return reply(current);
  };
  open('/admin/settings', true);
  fireEvent.click(await screen.findByRole('button', { name: 'Change: Pay for a failed delivery' }));
  type('New value', 'half');
  fireEvent.click(screen.getByRole('button', { name: 'Save', hidden: true }));
  expect(await screen.findByText('Enter a number')).toBeInTheDocument();
  expect(screen.getByText('Enter a reason')).toBeInTheDocument();
  expect(sent).toBeUndefined();
  type('New value', '50');
  type('Reason, for the log', 'Agreed with the riders');
  fireEvent.click(screen.getByRole('button', { name: 'Save', hidden: true }));
  expect(await screen.findByText('50 % of the earning')).toBeInTheDocument();
  expect(sent).toEqual({ value: 50, reason: 'Agreed with the riders' });
});

it('sends a note for administrators as a note', async () => {
  let sent: unknown;
  handlers['GET /admin/admins'] = () => list([]);
  handlers['GET /complaints/COMPLAINT'] = () => reply(complaint);
  handlers['POST /complaints/COMPLAINT/messages'] = (config) => {
    sent = body(config);
    return reply({ ...complaint, messages: [...complaint.messages, { id: '2', senderRole: 'admin', senderName: 'Second Admin', body: 'Call the rider', createdAt: at, isInternal: true }] });
  };
  open('/admin/complaints/COMPLAINT', true);
  await screen.findByText('Two hours');
  type('Your message', 'Call the rider');
  fireEvent.click(screen.getByLabelText('Only a note for other administrators'));
  press('Send');
  expect(await screen.findByText('Second Admin (note, not shown to the person)')).toBeInTheDocument();
  expect(sent).toEqual({ body: 'Call the rider', isInternal: true });
});

it('shows the report that the address names, with its totals', async () => {
  let asked: unknown;
  handlers['GET /admin/reports/revenue'] = (config) => {
    asked = config.params;
    return reply(report);
  };
  open('/admin/reports?report=revenue&from=2026-12-21&to=2026-12-22', true);
  const table = await screen.findByRole('table');
  expect(asked).toEqual({ from: '2026-12-21', to: '2026-12-22', groupBy: 'day' });
  expect(within(table).getByText('₹41.70')).toBeInTheDocument();
  expect(screen.getByRole('img', { name: /^Platform revenue/ })).toBeInTheDocument();
  type('Show in the chart', 'orders');
  expect(await screen.findByRole('img', { name: /^Finished orders/ })).toBeInTheDocument();
  expect(window.location.search).toContain('measure=orders');
});

it('takes the used token out of the address', async () => {
  let sent: unknown;
  handlers['POST /auth/admin-invite'] = (config) => {
    sent = body(config);
    return reply({});
  };
  open('/admin-invitation#secret-token');
  await screen.findByText('Welcome to PharmaChoice');
  type('Password', 'short');
  press('Save and continue');
  await waitFor(() => expect(screen.getByLabelText('Password')).toHaveAttribute('aria-invalid', 'true'));
  expect(calls).not.toContain('POST /auth/admin-invite');
  type('Password', 'a-long-enough-word-9');
  press('Save and continue');
  expect(await screen.findByText(/Your account is ready/)).toBeInTheDocument();
  expect(sent).toEqual({ token: 'secret-token', newPassword: 'a-long-enough-word-9' });
  expect(window.location.hash).toBe('');
});

it('keeps the pages of administrators from everybody else', async () => {
  as('pharmacy');
  open('/admin/settings', true);
  expect(await screen.findByText('This area is not for your account')).toBeInTheDocument();
  expect(calls).not.toContain('GET /admin/settings');
});

it('sends the stars of a customer and shows a refusal', async () => {
  as('customer');
  let sent: unknown;
  handlers['GET /customer/requests/ORDER'] = () =>
    reply({
      id: 'ORDER', requestNumber: 'PC-1', selectionMode: 'nearby', status: 'delivered', statusLabel: 'Delivered', createdAt: at, items: [], prescriptions: [], refunds: [], timeline: [],
      delivery: { address: 'Road 12', contactName: 'Asha', contactPhone: '+919000000001' }, pharmacy: { id: 'SHOP', name: 'Asha Medicals', address: 'Road 1', phone: '+919000000003' },
      canCancel: false, canAddPrescription: false, canChangePharmacy: false, reviews: [], canReview: ['pharmacy'],
    });
  handlers['POST /customer/requests/ORDER/reviews'] = (config) => {
    sent = body(config);
    return failure(409, 'ALREADY_REVIEWED', 'You have rated this order');
  };
  open('/customer/requests/ORDER', true);
  fireEvent.click(await screen.findByRole('radio', { name: '4 of 5 stars, good' }));
  type('What should others know? (optional)', 'Quick');
  press('Send');
  expect(await screen.findByText('You have rated this order')).toBeInTheDocument();
  expect(sent).toEqual({ subject: 'pharmacy', rating: 4, comment: 'Quick' });
});
