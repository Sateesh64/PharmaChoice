import type { ApiSuccess } from '../types/api';
import type { RequestDetails } from '../types/customer';
import type * as T from '../types/finance';
import type { InboxDetails } from '../types/pharmacy';
import { api } from './apiClient';
import { get, getPage, post } from './customer.service';

type Signal = AbortSignal | undefined;
interface Cursor {
  cursor?: string;
  limit?: number;
}

// Customer
export const startPayment = (requestId: string) => post<T.StartedPayment>(`/customer/requests/${requestId}/payments`);
/** Has the API ask the payment gateway. The website never decides by itself that something is paid. */
export const checkPayment = (id: string) => post<T.PaymentWithAttempts>(`/customer/payments/${id}/check`);
export const getPayments = (filter: Cursor, signal?: Signal) => getPage<T.PaymentWithAttempts>('/customer/payments', filter, signal);
export const getRefunds = (filter: Cursor, signal?: Signal) => getPage<T.Refund>('/customer/refunds', filter, signal);
export const requestRefund = (requestId: string, body: { reason: string; itemIds: string[] }) =>
  post<T.Refund>(`/customer/requests/${requestId}/refund-requests`, body);
export const getCustomerBill = async (requestId: string) => (await get<{ url: string }>(`/customer/requests/${requestId}/bill`)).url;

// Pharmacy
const order = (requestId: string, step: string, body?: object) => post<InboxDetails>(`/pharmacy/orders/${requestId}/${step}`, body);
export const startPreparing = (requestId: string) => order(requestId, 'prepare');
export const markReady = (requestId: string) => order(requestId, 'ready');
export const cannotSupply = (requestId: string, reason: string) => order(requestId, 'cannot-fulfil', { reason });
export const createBill = (requestId: string, lines: (T.PackedBatch & { quotationItemId: string })[]) =>
  post<NonNullable<T.PaidOrder['bill']>>(`/pharmacy/orders/${requestId}/bill`, { lines });
export const getPharmacyBill = async (requestId: string) => (await get<{ url: string }>(`/pharmacy/orders/${requestId}/bill`)).url;
export const getPayouts = (signal?: Signal) => get<T.Payouts>('/pharmacy/payouts', undefined, signal);
export const getOwnSettlements = (filter: Cursor & { status?: string }, signal?: Signal) => getPage<T.Settlement>('/pharmacy/settlements', filter, signal);
export const savePayoutAccount = async (body: { accountHolder: string; accountNumber: string; ifsc: string }) =>
  (await api.put<ApiSuccess<T.PayoutAccount[]>>('/pharmacy/payout-account', body)).data.data;

// Administrators
export const getAllPayments = (filter: Cursor & { status?: string; from?: string; to?: string }, signal?: Signal) =>
  getPage<T.AdminPayment>('/admin/payments', filter, signal);
export const recheckPayment = (id: string) => post<T.PaymentWithAttempts>(`/admin/payments/${id}/recheck`);
export const cancelOrder = (requestId: string, reason: string) => post<Pick<RequestDetails, 'id' | 'status'>>(`/admin/requests/${requestId}/cancel`, { reason });
export const getAllRefunds = (filter: Cursor & { status?: string }, signal?: Signal) => getPage<T.AdminRefund>('/admin/refunds', filter, signal);
export const raiseRefund = (body: { paymentId: string; medicineAmount: string; serviceAmount: string; borneBy: T.Bearer; reason: string }) =>
  post<T.AdminRefund>('/admin/refunds', body);
export const decideRefund = (id: string, body: { decision: 'approve' | 'reject'; reason: string; borneBy?: T.Bearer }) =>
  post<T.AdminRefund>(`/admin/refunds/${id}/decision`, body);
export const getSettlements = (filter: Cursor & { status?: string; payee?: string }, signal?: Signal) =>
  getPage<T.Settlement>('/admin/settlements', filter, signal);
export const markPaid = (body: { settlementIds: string[]; bankReference: string; paidOn: string; expectedTotal: string }) =>
  post<T.Settlement[]>('/admin/settlements/mark-paid', body);
export interface Payee {
  role: 'pharmacy' | 'rider';
  id: string;
}
const accountsOf = ({ role, id }: Payee) => `/admin/${role === 'pharmacy' ? 'pharmacies' : 'riders'}/${id}/payout-accounts`;
export const getPayoutAccounts = (payee: Payee, signal?: Signal) => get<T.PayoutAccount[]>(accountsOf(payee), undefined, signal);
export const decidePayoutAccount = (payee: Payee, decision: 'approve' | 'reject', accountLast4: string) =>
  post<T.PayoutAccount[]>(`${accountsOf(payee)}/decision`, { decision, accountLast4 });
export const getFeeRules = (signal?: Signal) => get<T.FeeRule[]>('/admin/delivery-fee-rules', undefined, signal);
export const addFeeRule = (body: T.FeeRuleValues & { effectiveFrom: string }) => post<T.FeeRule>('/admin/delivery-fee-rules', body);
export const getCommissionRules = (signal?: Signal) => get<T.CommissionRule[]>('/admin/commission-rules', undefined, signal);
export const addCommissionRule = (body: { pharmacyId?: string; commissionPercent: number; commissionTaxPercent: number; effectiveFrom: string }) =>
  post<T.CommissionRule>('/admin/commission-rules', body);
