import type * as T from '../types/support';
import { get, getPage, patch, post } from './customer.service';

type Signal = AbortSignal | undefined;
type Filter = Record<string, string>;

export const getOwnComplaints = (filter: Filter, signal?: Signal) => getPage<T.ComplaintSummary>('/complaints', filter, signal);
export const getComplaint = (id: string, signal?: Signal) => get<T.Complaint>(`/complaints/${id}`, undefined, signal);
export const raiseComplaint = (body: T.NewComplaint) => post<T.Complaint>('/complaints', body);
export const replyToComplaint = (id: string, body: { body: string; fileId?: string; isInternal?: boolean }) => post<T.Complaint>(`/complaints/${id}/messages`, body);

// Administrators
export const getComplaints = (filter: Filter, signal?: Signal) => getPage<T.AdminComplaintSummary>('/admin/complaints', filter, signal);
export const manageComplaint = (id: string, body: T.ComplaintChange) => patch<T.Complaint>(`/admin/complaints/${id}`, body);
