import type * as T from '../types/admin';
import type { User } from '../types/auth';
import type { Report, ReportFilter } from '../types/report';
import { api } from './apiClient';
import { get, getPage, patch, post } from './customer.service';

type Signal = AbortSignal | undefined;
type Filter = Record<string, string>;

export const getOverview = (period: { from?: string; to?: string }, signal?: Signal) => get<T.Overview>('/admin/dashboard', period, signal);

// People
export const getCustomers = (filter: Filter, signal?: Signal) => getPage<User>('/admin/customers', filter, signal);
export const getCustomer = (id: string, signal?: Signal) => get<T.CustomerFile>(`/admin/customers/${id}`, undefined, signal);
export const setUserStatus = (id: string, status: 'active' | 'suspended', reason: string) => patch<User>(`/admin/users/${id}/status`, { status, reason });
export const getAdmins = (filter: Filter, signal?: Signal) => getPage<User>('/admin/admins', filter, signal);
export const inviteAdmin = (body: { fullName: string; email: string; phone: string; currentPassword: string }) => post<User>('/admin/admins', body);
export const withdrawInvitation = (id: string) => api.delete(`/admin/admins/${id}/invitation`);
export const acceptInvitation = (token: string, newPassword: string) => post('/auth/admin-invite', { token, newPassword });
export const getWaitingDocuments = (filter: Filter, signal?: Signal) => getPage<T.WaitingDocument>('/admin/documents', filter, signal);

// Orders
export const getOrders = (filter: Filter, signal?: Signal) => getPage<T.OrderSummary>('/admin/requests', filter, signal);
export const getOrder = (id: string, signal?: Signal) => get<T.OrderFile>(`/admin/requests/${id}`, undefined, signal);
export const releaseReservation = (id: string, reason: string) => post(`/admin/requests/${id}/release-reservation`, { reason });

// Catalogue
export const addMedicine = (body: T.MedicineBody) => post<T.CatalogueMedicine>('/admin/medicines', body);
export const getAllCategories = (signal?: Signal) => get<T.AdminCategory[]>('/admin/medicine-categories', undefined, signal);
export const addCategory = (body: { name: string; parentId: number | null; sortOrder: number }) => post<T.AdminCategory>('/admin/medicine-categories', body);
export const editCategory = (id: number, body: Partial<Pick<T.AdminCategory, 'name' | 'sortOrder' | 'isActive'>>) =>
  patch<T.AdminCategory>(`/admin/medicine-categories/${id}`, body);

// Settings, reviews and the log
export const getSettings = (signal?: Signal) => get<T.Setting[]>('/admin/settings', undefined, signal);
export const changeSetting = (key: string, value: T.SettingValue, reason: string) => patch<T.Setting>(`/admin/settings/${key}`, { value, reason });
export const getReviews = (filter: Filter, signal?: Signal) => getPage<T.AdminReview>('/admin/reviews', filter, signal);
export const hideReview = (id: string, isHidden: boolean, reason: string) => patch<T.AdminReview>(`/admin/reviews/${id}`, { isHidden, reason });
export const getAudit = (filter: Filter, signal?: Signal) => getPage<T.AuditEntry>('/admin/audit-logs', filter, signal);

// Reports, for administrators and for one pharmacy
export type ReportOwner = 'admin' | 'pharmacy';
export const getReport = (owner: ReportOwner, name: string, filter: ReportFilter, signal?: Signal) => get<Report>(`/${owner}/reports/${name}`, filter, signal);

/** The address needs our access token, so a plain link would not work. */
export async function downloadReport(owner: ReportOwner, name: string, filter: ReportFilter): Promise<void> {
  const { data } = await api.get<Blob>(`/${owner}/reports/${name}`, { params: { ...filter, format: 'csv' }, responseType: 'blob' });
  const url = URL.createObjectURL(data);
  const link = document.createElement('a');
  link.href = url;
  link.download = `pharmachoice-${name}-${filter.from}-to-${filter.to}.csv`;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}
