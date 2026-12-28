import axios from 'axios';
import type { ApiSuccess } from '../types/api';
import type * as T from '../types/customer';
import { api, ApiError } from './apiClient';

type Signal = AbortSignal | undefined;
export const get = async <R>(path: string, params?: object, signal?: Signal): Promise<R> =>
  (await api.get<ApiSuccess<R>>(path, { params, signal })).data.data;
export const getPage = async <R>(path: string, params: object, signal?: Signal): Promise<T.Page<R>> => {
  const { data } = await api.get<ApiSuccess<R[]> & { meta: { nextCursor?: string | null } }>(path, { params, signal });
  return { items: data.data, nextCursor: data.meta.nextCursor ?? null };
};
export const patch = async <R>(path: string, body: object): Promise<R> => (await api.patch<ApiSuccess<R>>(path, body)).data.data;
export const post = async <R>(path: string, body?: object, headers?: Record<string, string>): Promise<R> =>
  (await api.post<ApiSuccess<R>>(path, body, { headers })).data.data;

// Medicines
export const searchMedicines = (filter: { q?: string; category?: string; cursor?: string }, signal?: Signal) =>
  getPage<T.Medicine>('/medicines', filter, signal);
export const suggestMedicines = (q: string, signal?: Signal) => get<T.Suggestion[]>('/medicines/suggestions', { q }, signal);
export const getMedicine = (id: string, signal?: Signal) => get<T.Medicine>(`/medicines/${id}`, undefined, signal);
export const getAlternatives = (id: string, signal?: Signal) => get<T.Medicine[]>(`/medicines/${id}/alternatives`, undefined, signal);
export const getCategories = (signal?: Signal) => get<T.Category[]>('/medicine-categories', undefined, signal);
export const getServiceAreas = (signal?: Signal) => get<T.ServiceArea[]>('/service-areas', undefined, signal);

// Addresses
export const getAddresses = (signal?: Signal) => get<T.Address[]>('/customer/addresses', undefined, signal);
export const addAddress = (body: T.AddressDetails) => post<T.Address>('/customer/addresses', body);
export const editAddress = async (id: string, body: Partial<T.AddressDetails>) =>
  (await api.patch<ApiSuccess<T.Address>>(`/customer/addresses/${id}`, body)).data.data;
export const removeAddress = (id: string) => api.delete(`/customer/addresses/${id}`);

// Pharmacies and requests
export const getPharmacies = (filter: { addressId: string; q?: string; medicineIds?: string; cursor?: string }, signal?: Signal) =>
  getPage<T.Pharmacy>('/pharmacies', filter, signal);
/** The key stays the same when a request is repeated, so pressing twice or losing the connection never makes two orders. */
export const sendRequest = (key: string, body: T.NewRequest) => post<T.RequestDetails>('/customer/requests', body, { 'Idempotency-Key': key });
export const getRequests = (filter: { status?: 'active' | 'finished'; cursor?: string; limit?: number }, signal?: Signal) =>
  getPage<T.RequestSummary>('/customer/requests', filter, signal);
export const getRequest = (id: string, signal?: Signal) => get<T.RequestDetails>(`/customer/requests/${id}`, undefined, signal);
export const cancelRequest = (id: string, reason: string) => post<T.RequestDetails>(`/customer/requests/${id}/cancel`, { reason });
export const addPrescription = (id: string, body: T.Prescription) => post<T.RequestDetails>(`/customer/requests/${id}/prescriptions`, body);
export const changePharmacy = (id: string, body: T.PharmacyChoice) => post<T.RequestDetails>(`/customer/requests/${id}/change-pharmacy`, body);
/** The total on the screen is sent along, so nobody accepts a price they have not seen. */
export const acceptQuotation = (id: string, expectedTotal: string) => post<T.Quotation>(`/customer/quotations/${id}/accept`, { expectedTotal });
export const rejectQuotation = (id: string, reason: string) => post<T.RequestDetails>(`/customer/quotations/${id}/reject`, { reason });
export const decideSubstitute = (id: string, itemId: string, decision: 'approved' | 'rejected') =>
  post<T.Quotation>(`/customer/quotations/${id}/substitutions/${itemId}`, { decision });
export const reviewOrder = (id: string, body: { subject: T.Review['subject']; rating: number; comment: string }) =>
  post<T.Review>(`/customer/requests/${id}/reviews`, body);
export const getPharmacyProfile = (id: string, signal?: Signal) => get<T.PharmacyProfile>(`/pharmacies/${id}`, undefined, signal);
export const getReorderDraft = (id: string) => post<T.ReorderDraft>(`/customer/requests/${id}/reorder`);

// Files
export type FilePurpose = 'prescription' | 'reference' | 'pharmacy_document' | 'rider_document' | 'proof' | 'complaint' | 'medicine_image' | 'chat';
const MAX_BYTES = 10 * 1024 * 1024;
export const acceptedFiles = 'image/jpeg,image/png,application/pdf';

/** Asks for an upload link, sends the file straight to private storage, then has the API check it. */
export async function uploadFile(file: File, purpose: FilePurpose, onProgress: (percent: number) => void): Promise<string> {
  if (!acceptedFiles.split(',').includes(file.type)) throw new ApiError('Use a JPG, PNG or PDF file', { code: 'FILE_TYPE' });
  if (file.size > MAX_BYTES) throw new ApiError('This file is larger than 10 MB', { code: 'FILE_SIZE' });
  const link = await post<{ fileId: string; uploadUrl: string }>('/files', { purpose, mimeType: file.type, sizeBytes: file.size });
  try {
    // Plain axios, so our access token is never sent to the storage service.
    await axios.put(link.uploadUrl, file, {
      headers: { 'Content-Type': file.type },
      onUploadProgress: ({ progress }) => onProgress(Math.round((progress ?? 0) * 100)),
    });
  } catch {
    throw new ApiError('The upload did not finish. Check your connection and try again', { code: 'UPLOAD_FAILED' });
  }
  await post(`/files/${link.fileId}/complete`);
  return link.fileId;
}
export const getFileLink = async (id: string) => (await get<{ url: string }>(`/files/${id}/link`)).url;
