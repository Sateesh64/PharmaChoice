import type { ApiSuccess } from '../types/api';
import type { Decision } from '../types/admin';
import type { PayoutAccount, Payouts, Settlement } from '../types/finance';
import type * as T from '../types/rider';
import { api, toApiError } from './apiClient';
import { get, getPage, post } from './customer.service';

type Signal = AbortSignal | undefined;
interface Cursor {
  cursor?: string;
  limit?: string;
}
const put = async <R>(path: string, body: object): Promise<R> => (await api.put<ApiSuccess<R>>(path, body)).data.data;

// Registration
/** Null until the rider has filled in the form for the first time. */
export async function getRiderProfile(signal?: Signal): Promise<T.Rider | null> {
  try {
    return await get<T.Rider>('/rider/profile', undefined, signal);
  } catch (error) {
    if (toApiError(error).code === 'NO_PROFILE') return null;
    throw error;
  }
}
export const saveRiderProfile = (body: T.RiderDetails) => put<T.Rider>('/rider/profile', body);
export const getRiderDocuments = (signal?: Signal) => get<T.RiderDocument[]>('/rider/documents', undefined, signal);
export const addRiderDocument = (body: { documentType: T.RiderDocumentType; fileId: string; expiresOn?: string }) => post<T.RiderDocument>('/rider/documents', body);
export const submitRider = () => post<T.Rider>('/rider/submit');

// Work
export const getRiderDashboard = (signal?: Signal) => get<T.RiderDashboard>('/rider/dashboard', undefined, signal);
export const goOnline = (place: T.Point) => put<T.Rider>('/rider/availability', { online: true, ...place });
export const goOffline = () => put<T.Rider>('/rider/availability', { online: false });
export const sendPositions = (points: T.SentPoint[]) => post<{ accepted: number }>('/rider/locations', { points });
export const acceptOffer = (id: string) => post<T.Delivery>(`/rider/offers/${id}/accept`);
export const rejectOffer = (id: string) => post<unknown>(`/rider/offers/${id}/reject`, {});
export const getDeliveries = (filter: Cursor & { status?: string }, signal?: Signal) => getPage<T.Delivery>('/rider/deliveries', filter, signal);
export const getDelivery = (id: string, signal?: Signal) => get<T.Delivery>(`/rider/deliveries/${id}`, undefined, signal);
/** One step of a delivery. The API checks every step again, whatever the page shows. */
export const deliveryStep = (id: string, step: 'start' | 'collect' | 'depart' | 'near') => post<T.Delivery>(`/rider/deliveries/${id}/${step}`);
export const arriveAtPharmacy = (id: string, place: T.Point) => post<T.Delivery>(`/rider/deliveries/${id}/arrive`, place);
export const scanPharmacy = (id: string, qrToken: string, place: T.Point) => post<T.Delivery>(`/rider/deliveries/${id}/scan`, { qrToken, ...place });
export const deliver = (id: string, code: string, place?: T.Point) => post<T.Delivery>(`/rider/deliveries/${id}/deliver`, { code, ...place });
export const failDelivery = (id: string, reason: string) => post<T.Delivery>(`/rider/deliveries/${id}/fail`, { reason });
export const releaseDelivery = (id: string, reason: string) => post<unknown>(`/rider/deliveries/${id}/release`, { reason });
export const getEarnings = (signal?: Signal) => get<Payouts>('/rider/earnings', undefined, signal);
export const getRiderSettlements = (filter: Cursor & { status?: string }, signal?: Signal) => getPage<Settlement>('/rider/settlements', filter, signal);
export const saveRiderAccount = (body: { accountHolder: string; accountNumber: string; ifsc: string }) => put<PayoutAccount[]>('/rider/payout-account', body);

// Customer
export const getTracking = (requestId: string, signal?: Signal) => get<T.Tracking>(`/customer/requests/${requestId}/tracking`, undefined, signal);
export const getDeliveryCode = (requestId: string, signal?: Signal) => get<T.DeliveryCode>(`/customer/requests/${requestId}/delivery-code`, undefined, signal);

// Pharmacy
export const getRiderCard = (requestId: string, signal?: Signal) => get<T.RiderCard>(`/pharmacy/orders/${requestId}/rider`, undefined, signal);
export const confirmHandover = (requestId: string) => post<unknown>(`/pharmacy/orders/${requestId}/handover`);
export const confirmReturned = (requestId: string) => post<unknown>(`/pharmacy/orders/${requestId}/returned`);
export const getPharmacyQr = (signal?: Signal) => get<T.PharmacyQr>('/pharmacy/qr', undefined, signal);
export const reissuePharmacyQr = (reason: string) => post<T.PharmacyQr>('/pharmacy/qr/reissue', { reason });

// Administrators
export const getRiders = (filter: Cursor & { q?: string; status?: string }, signal?: Signal) => getPage<T.Rider>('/admin/riders', filter, signal);
export const getRider = (id: string, signal?: Signal) => get<T.RiderFile>(`/admin/riders/${id}`, undefined, signal);
export const decideRider = (id: string, decision: Decision, reason?: string) =>
  post<T.Rider>(`/admin/riders/${id}/decision`, { decision, ...(reason ? { reason } : {}) });
export const reviewRiderDocument = (id: string, decision: 'approved' | 'rejected', reason?: string) =>
  post<T.RiderDocument>(`/admin/documents/rider/${id}/review`, { decision, ...(reason ? { reason } : {}) });
export const setRiderCapacity = async (id: string, maxActiveDeliveries: number) =>
  (await api.patch<ApiSuccess<T.Rider>>(`/admin/riders/${id}`, { maxActiveDeliveries })).data.data;
export const getAdminDeliveries = (signal?: Signal) => get<{ waiting: T.WaitingOrder[]; active: T.AdminDelivery[] }>('/admin/deliveries', undefined, signal);
export const getLiveRiders = (signal?: Signal) => get<T.LiveRider[]>('/admin/riders/live', undefined, signal);
export const assignRider = (requestId: string, riderId: string, reason: string) => post<T.AdminDelivery>(`/admin/requests/${requestId}/assign-rider`, { riderId, reason });
export const verifyPharmacyVisit = (requestId: string, reason: string) => post<T.AdminDelivery>(`/admin/requests/${requestId}/verify-pharmacy`, { reason });
export const completeDelivery = (requestId: string, reason: string, proofFileId: string) =>
  post<T.AdminDelivery>(`/admin/requests/${requestId}/complete-delivery`, { reason, proofFileId });
export const confirmReturnByAdmin = (requestId: string, reason: string) => post<T.AdminDelivery>(`/admin/requests/${requestId}/confirm-return`, { reason });
export const getPharmacyCodes = (pharmacyId: string, signal?: Signal) => get<T.AdminQrCode[]>(`/admin/pharmacies/${pharmacyId}/qr`, undefined, signal);
export const reissueCodeByAdmin = (pharmacyId: string, reason: string) => post<T.AdminQrCode[]>(`/admin/pharmacies/${pharmacyId}/qr`, { reason });
/** A scan has no id of its own, so the page counts them. */
export async function getQrScans(filter: Cursor & { result?: string }, signal?: Signal) {
  const page = await getPage<T.QrScan>('/admin/qr-scans', filter, signal);
  return { ...page, items: page.items.map((scan, index) => ({ ...scan, id: `${scan.at}-${index}` })) };
}
