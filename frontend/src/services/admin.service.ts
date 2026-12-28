import type * as T from '../types/admin';
import type { Business, BusinessDocument } from '../types/pharmacy';
import { get, getPage, patch, post } from './customer.service';

type Signal = AbortSignal | undefined;

export const getPharmacies = (filter: { q?: string; status?: string; cursor?: string }, signal?: Signal) =>
  getPage<Business>('/admin/pharmacies', filter, signal);
export const getPharmacy = (id: string, signal?: Signal) => get<T.PharmacyFile>(`/admin/pharmacies/${id}`, undefined, signal);
export const decide = (id: string, decision: T.Decision, reason?: string) =>
  post<Business>(`/admin/pharmacies/${id}/decision`, { decision, ...(reason ? { reason } : {}) });
export const reviewDocument = (id: string, decision: 'approved' | 'rejected', reason?: string) =>
  post<BusinessDocument>(`/admin/documents/pharmacy/${id}/review`, { decision, ...(reason ? { reason } : {}) });

export const getCatalogue = (filter: { q?: string; status?: string; cursor?: string }, signal?: Signal) =>
  getPage<T.CatalogueMedicine>('/admin/medicines', filter, signal);
export const editMedicine = (id: string, body: Partial<T.MedicineBody> & { status?: 'active' | 'archived' }) => patch<T.CatalogueMedicine>(`/admin/medicines/${id}`, body);
