import type { Medicine, Prescription, PrescriptionRule, Quotation } from './customer';
import type { PaidOrder } from './finance';

export type VerificationStatus = 'draft' | 'submitted' | 'approved' | 'rejected' | 'suspended';
export const documentNames = {
  drug_licence_20: 'Drug licence, Form 20',
  drug_licence_21: 'Drug licence, Form 21',
  pharmacist_registration: "Pharmacist's registration",
  gst_certificate: 'GST certificate',
  pan: 'PAN card',
  shop_licence: 'Shop licence',
  bank_proof: 'Bank proof',
};
export type DocumentType = keyof typeof documentNames;

export const days = { mon: 'Monday', tue: 'Tuesday', wed: 'Wednesday', thu: 'Thursday', fri: 'Friday', sat: 'Saturday', sun: 'Sunday' };
export type Day = keyof typeof days;
export type OpeningHours = Partial<Record<Day, [string, string][]>>;

export interface BusinessDetails {
  name: string;
  ownerName: string;
  contactPhone: string;
  contactEmail: string;
  gstin?: string;
  licenceNumber20?: string;
  licenceNumber21?: string;
  licenceExpiresOn: string;
  pharmacistName: string;
  pharmacistRegistration: string;
  line1: string;
  line2?: string;
  city: string;
  district: string;
  state: string;
  pincode: string;
  latitude: number;
  longitude: number;
  openingHours: OpeningHours;
}

export interface Business extends BusinessDetails {
  id: string;
  isAcceptingRequests: boolean;
  verificationStatus: VerificationStatus;
  statusReason?: string;
  isLicenceCurrent: boolean;
  requiredDocuments: DocumentType[];
}

export interface BusinessDocument {
  id: string;
  documentType: DocumentType;
  documentNumber?: string;
  expiresOn?: string;
  status: 'pending' | 'approved' | 'rejected' | 'superseded';
  rejectionReason?: string;
  isExpired: boolean;
}

export interface Dashboard {
  totalRequests: number;
  newRequests: number;
  accepted: number;
  pendingQuotations: number;
  customerApproved: number;
  paid: number;
  awaitingCollection: number;
  completed: number;
  rejected: number;
  revenue: string;
}

export interface Batch {
  batchNumber: string;
  expiresOn: string;
  quantity: number;
  isExpired: boolean;
}

export interface Prices {
  mrp: string;
  price: string;
  taxPercent: number;
  lowStockAt: number;
  isAvailable: boolean;
}

export interface StockItem extends Prices {
  id: string;
  medicine: Medicine;
  stock: number;
  batches: Batch[];
}

export interface Proposal {
  category: string;
  brandName: string;
  genericName: string;
  manufacturer: string;
  dosageForm: string;
  strength: string;
  packSize: string;
}

export const inboxTabs = { new: 'New', working: 'In work', accepted: 'Customer accepted', paid: 'Paid', completed: 'Completed', closed: 'Closed' };
export type InboxTab = keyof typeof inboxTabs;

interface InboxEntry {
  id: string;
  requestNumber: string;
  tab: InboxTab;
  status?: string;
  statusLabel: string;
  distanceMeters: number;
  area: string;
  createdAt: string;
  /** Why this pharmacy can no longer accept it. */
  closedReason?: string;
}

export interface InboxSummary extends InboxEntry {
  medicines: { medicineName: string; quantity: number }[];
  /** Only for paid orders. */
  preparationStatus?: PaidOrder['preparationStatus'];
}

/** The pharmacy's own price and stock of a medicine. */
export interface Listing {
  mrp: string;
  price: string;
  taxPercent: number;
  stock: number;
  isAvailable: boolean;
}

export interface Substitute {
  medicineId: string;
  medicineName: string;
  manufacturer: string;
  unit: string;
  listing?: Listing;
}

export interface InboxItem {
  id: string;
  medicineName: string;
  strength?: string;
  dosageForm?: string;
  genericName?: string;
  manufacturer?: string;
  quantity: number;
  unit: string;
  allowSubstitute: boolean;
  prescriptionRule: PrescriptionRule;
  listing?: Listing;
  notes?: string;
  referenceFileId?: string;
  substitutes?: Substitute[];
}

export interface Review {
  decision: 'approved' | 'rejected';
  pharmacistName: string;
  pharmacistRegistration: string;
  reason?: string;
  reviewedAt: string;
}

export interface Reservation {
  id: string;
  attemptNumber: number;
  status: 'active' | 'released' | 'expired' | 'quotation_rejected' | 'cancelled' | 'converted';
  expiresAt?: string;
  closeReason?: string;
}

export interface InboxDetails extends InboxEntry {
  hasPrescription: boolean;
  items: InboxItem[];
  reservation?: Reservation;
  quotations?: Quotation[];
  /** These three are present only while this pharmacy holds the request. */
  customerName?: string;
  instructions?: string;
  prescriptions?: (Prescription & { review?: Review })[];
  /** Present once the customer has paid. */
  order?: PaidOrder;
}

export type QuotationAnswer =
  | { lineType: 'unavailable'; requestItemId: string }
  | { lineType: 'requested'; requestItemId: string; quantity: number; mrp: string; unitPrice: string; taxPercent: number }
  | {
      lineType: 'substitute';
      requestItemId: string;
      quantity: number;
      mrp: string;
      unitPrice: string;
      taxPercent: number;
      medicineId: string;
      substitutionReason: string;
    };

export interface QuotationBody {
  items: QuotationAnswer[];
  discount: string;
  notes: string;
}
