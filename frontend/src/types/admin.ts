import type { Medicine, Quotation, RequestDetails, Review } from './customer';
import type { User } from './auth';
import type { AdminRefund, PaymentWithAttempts, Settlement } from './finance';
import type { Business, BusinessDocument } from './pharmacy';
import type { AdminDelivery } from './rider';
import type { AdminComplaintSummary } from './support';

export interface PharmacyFile {
  profile: Business;
  documents: BusinessDocument[];
  completedOrders: number;
  quoteAcceptancePercent: number;
  expiredReservations: number;
}

export type Decision = 'approve' | 'reject' | 'suspend' | 'restore';
export type MedicineStatus = 'pending_review' | 'active' | 'archived';
export type DrugSchedule = 'none' | 'G' | 'H' | 'H1' | 'X' | 'narcotic';

export interface CatalogueMedicine extends Medicine {
  categorySlug: string;
  drugSchedule: DrugSchedule;
  status: MedicineStatus;
  imageFileId?: string;
}
export interface MedicineBody {
  categoryId: number;
  brandName: string;
  genericName: string;
  manufacturer: string;
  dosageForm: string;
  strength: string;
  packSize: string;
  description: string;
  drugSchedule: DrugSchedule;
  prescriptionRule: Medicine['prescriptionRule'];
  /** null removes the picture. */
  imageFileId?: string | null;
}
export interface AdminCategory {
  id: number;
  name: string;
  slug: string;
  parentId?: number;
  sortOrder: number;
  isActive: boolean;
  medicineCount: number;
}

// ---------------------------------------------------------------- Overview

/** The first five and everything that waits are as of now. The rest is for the period. */
export interface Overview {
  from: string;
  to: string;
  includesTestPayments: boolean;
  customers: number;
  pharmacies: number;
  riders: number;
  ridersOnline: number;
  activeOrders: number;
  requests: number;
  completedOrders: number;
  cancelledOrders: number;
  transactionValue: string;
  platformRevenue: string;
  pendingPharmacies: number;
  pendingRiders: number;
  pendingDocuments: number;
  pendingMedicines: number;
  pendingRefunds: number;
  failedRefunds: number;
  duePayouts: number;
  openComplaints: number;
  urgentComplaints: number;
  ordersNeedingAttention: number;
}

// ---------------------------------------------------------------- Orders and customers

export interface OrderSummary {
  id: string;
  requestNumber: string;
  status: string;
  statusLabel: string;
  selectionMode: 'selected' | 'nearby';
  district: string;
  customerName: string;
  pharmacyName?: string;
  total?: string;
  needsAttention: boolean;
  createdAt: string;
  statusChangedAt: string;
}

export interface OrderFile {
  request: Omit<RequestDetails, 'prescriptions' | 'timeline' | 'quotation' | 'payment' | 'refunds' | 'canCancel'>;
  customer: { id: string; name: string };
  /** Only the pharmacy that holds the order can open them. */
  prescriptionCount: number;
  needsAttention: boolean;
  asked: { pharmacyName: string; round: number; distanceMeters: number; status: string; reason?: string; viewedAt?: string }[];
  reservations: {
    id: string;
    pharmacyId: string;
    pharmacyName: string;
    attemptNumber: number;
    status: string;
    createdAt: string;
    expiresAt?: string;
    closedAt?: string;
    closeReason?: string;
  }[];
  quotations: Quotation[];
  payments: PaymentWithAttempts[];
  refunds: AdminRefund[];
  settlements: Settlement[];
  assignments: AdminDelivery[];
  complaints: AdminComplaintSummary[];
  timeline: { status: string; label: string; actorRole: string; actorName?: string; reason?: string; at: string }[];
  canRelease: boolean;
  canCancel: boolean;
}

export interface CustomerFile {
  user: User;
  totals: { requests: number; delivered: number; cancelled: number; paid: string; refunded: string; complaints: number };
  requests: OrderSummary[];
}

export interface WaitingDocument {
  id: string;
  owner: 'pharmacy' | 'rider';
  ownerId: string;
  ownerName: string;
  documentType: string;
  createdAt: string;
}

export interface AdminReview extends Review {
  id: string;
  subjectName: string;
  requestId: string;
  requestNumber: string;
  isHidden: boolean;
  hiddenReason?: string;
}

// ---------------------------------------------------------------- Settings and the log

export type SettingValue = number | boolean | string | number[];
export interface Setting {
  key: string;
  value: SettingValue;
  group: string;
  label: string;
  rule:
    | { kind: 'number'; min: number; max: number; unit: string }
    | { kind: 'boolean' }
    | { kind: 'choice'; choices: Record<string, string> }
    | { kind: 'distances'; max: number; unit: string };
  updatedAt: string;
  updatedBy?: string;
}

export interface AuditEntry {
  id: string;
  actorName: string;
  actorId?: string;
  action: string;
  entityType: string;
  entityName?: string;
  before?: Record<string, unknown>;
  after?: Record<string, unknown>;
  ip?: string;
  at: string;
}
