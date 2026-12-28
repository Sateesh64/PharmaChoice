import type { ApiSuccess } from '../types/api';
import type { Quotation } from '../types/customer';
import type * as T from '../types/pharmacy';
import { api, toApiError } from './apiClient';
import { get, getPage, post } from './customer.service';

type Signal = AbortSignal | undefined;
const put = async <R>(path: string, body: object): Promise<R> => (await api.put<ApiSuccess<R>>(path, body)).data.data;

// Business
/** Null until the owner has filled in the form for the first time. */
export async function getProfile(signal?: Signal): Promise<T.Business | null> {
  try {
    return await get<T.Business>('/pharmacy/profile', undefined, signal);
  } catch (error) {
    if (toApiError(error).code === 'NO_PROFILE') return null;
    throw error;
  }
}
export const saveProfile = (body: object) => put<T.Business>('/pharmacy/profile', body);
export const getDocuments = (signal?: Signal) => get<T.BusinessDocument[]>('/pharmacy/documents', undefined, signal);
export const addDocument = (body: { documentType: T.DocumentType; fileId: string; expiresOn?: string }) =>
  post<T.BusinessDocument>('/pharmacy/documents', body);
export const submitForApproval = () => post<T.Business>('/pharmacy/submit');
export const setAccepting = (accepting: boolean) => put<T.Business>('/pharmacy/accepting-requests', { accepting });
export const getDashboard = (signal?: Signal) => get<T.Dashboard>('/pharmacy/dashboard', undefined, signal);

// Stock
export const getStock = (filter: { q?: string; category?: string; filter?: string; cursor?: string }, signal?: Signal) =>
  getPage<T.StockItem>('/pharmacy/inventory', filter, signal);
export const addStock = (body: T.Prices & { medicineId: string; batches: Omit<T.Batch, 'isExpired'>[] }) => post<T.StockItem>('/pharmacy/inventory', body);
export const editStock = async (id: string, body: Partial<T.Prices>) =>
  (await api.patch<ApiSuccess<T.StockItem>>(`/pharmacy/inventory/${id}`, body)).data.data;
export const removeStock = (id: string) => api.delete(`/pharmacy/inventory/${id}`);
export const saveBatch = (id: string, body: Omit<T.Batch, 'isExpired'>) => put<T.StockItem>(`/pharmacy/inventory/${id}/batches`, body);
export const proposeMedicine = (body: T.Proposal) => post<unknown>('/pharmacy/medicines', body);

// Requests
export const getInbox = (filter: { tab: T.InboxTab; cursor?: string; limit?: number }, signal?: Signal) =>
  getPage<T.InboxSummary>('/pharmacy/requests', filter, signal);
export const getInboxRequest = (id: string, signal?: Signal) => get<T.InboxDetails>(`/pharmacy/requests/${id}`, undefined, signal);
/** Accepting is final for other pharmacies. Starting the check right away tells the customer that work has begun. */
export async function acceptRequest(id: string): Promise<void> {
  const reservation = await post<T.Reservation>(`/pharmacy/requests/${id}/reserve`);
  await post(`/pharmacy/reservations/${reservation.id}/start-review`);
}
export const declineRequest = (id: string, reason: string) => post<unknown>(`/pharmacy/requests/${id}/decline`, { reason });
export const releaseReservation = (id: string, reason: string) => post<unknown>(`/pharmacy/reservations/${id}/release`, { reason });
export const reviewPrescription = (
  reservationId: string,
  prescriptionId: string,
  body: { decision: 'approved' | 'rejected'; pharmacistName: string; pharmacistRegistration: string; reason?: string },
) => post<T.Review>(`/pharmacy/reservations/${reservationId}/prescriptions/${prescriptionId}/review`, body);

// Quotations
export const createDraft = (reservationId: string, body: T.QuotationBody) =>
  post<Quotation>(`/pharmacy/reservations/${reservationId}/quotations`, body);
export const editDraft = (id: string, body: T.QuotationBody) => put<Quotation>(`/pharmacy/quotations/${id}`, body);
export const submitQuotation = (id: string) => post<Quotation>(`/pharmacy/quotations/${id}/submit`);
export const reviseQuotation = (id: string, body: T.QuotationBody & { reason: string }) => post<Quotation>(`/pharmacy/quotations/${id}/revise`, body);
export const getQuotations = (filter: { status?: string; cursor?: string }, signal?: Signal) =>
  getPage<Quotation>('/pharmacy/quotations', filter, signal);
