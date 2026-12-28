import type { Payment, Refund } from './finance';
import type { OpeningHours } from './pharmacy';

export type PrescriptionRule = 'not_required' | 'required' | 'prohibited';

export interface Medicine {
  id: string;
  brandName: string;
  genericName: string;
  manufacturer: string;
  dosageForm: string;
  strength: string;
  packSize: string;
  description?: string;
  /** The address of its picture. Open to everyone. */
  imageUrl?: string;
  prescriptionRule: PrescriptionRule;
  /** A pharmacy lists it. Only a quotation confirms stock. */
  listedNearby: boolean;
}

export interface Suggestion {
  id: string;
  brandName: string;
  label: string;
}

export interface Category {
  slug: string;
  name: string;
}

export interface ServiceArea {
  name: string;
  state: string;
  districts: string[];
  latitude: number;
  longitude: number;
  radiusKm: number;
}

export interface AddressDetails {
  label: 'home' | 'office' | 'other';
  contactName: string;
  contactPhone: string;
  line1: string;
  line2?: string | undefined;
  landmark?: string | undefined;
  city: string;
  district: string;
  state: string;
  pincode: string;
  latitude: number;
  longitude: number;
  isDefault: boolean;
}

export interface Address extends AddressDetails {
  id: string;
}

export interface Pharmacy {
  id: string;
  name: string;
  area: string;
  distanceMeters: number;
  isOpen: boolean;
  ratingAverage: number;
  ratingCount: number;
  listedItems?: number;
}

export interface Review {
  subject: 'pharmacy' | 'rider';
  rating: number;
  comment?: string;
  createdAt: string;
}

/** A pharmacy as customers see it. Its reviews carry no names. */
export interface PharmacyProfile {
  id: string;
  name: string;
  address: string;
  licenceNumbers: string[];
  pharmacistName: string;
  openingHours: OpeningHours;
  isOpen: boolean;
  ratingAverage: number;
  ratingCount: number;
  reviews: Review[];
}

export interface RequestItem {
  medicineId?: string;
  medicineName: string;
  strength?: string;
  dosageForm?: string;
  quantity: number;
  unit: string;
  notes?: string;
  allowSubstitute: boolean;
  referenceFileId?: string;
}

export interface Prescription {
  fileId: string;
  patientName: string;
  prescriberName?: string | null;
  issuedOn?: string | null;
}

export interface RequestSummary {
  id: string;
  requestNumber: string;
  selectionMode: 'nearby' | 'selected';
  status: string;
  statusLabel: string;
  items: (RequestItem & { id: string })[];
  createdAt: string;
}

export type QuotationStatus = 'draft' | 'submitted' | 'accepted' | 'rejected' | 'expired' | 'superseded' | 'withdrawn';

export interface QuotationLine {
  id: string;
  requestItemId: string;
  lineType: 'requested' | 'substitute' | 'unavailable';
  requestedName: string;
  requestedQuantity: number;
  medicineId?: string;
  medicineName: string;
  strength?: string;
  quantity: number;
  unit: string;
  mrp: string;
  unitPrice: string;
  taxPercent: number;
  lineTotal: string;
  substitutionReason?: string;
  customerDecision: 'not_needed' | 'pending' | 'approved' | 'rejected';
}

export interface Quotation {
  id: string;
  requestId: string;
  requestNumber: string;
  pharmacyName: string;
  version: number;
  status: QuotationStatus;
  items: QuotationLine[];
  medicineTotal: string;
  discount: string;
  deliveryFee: string;
  platformFee: string;
  serviceTax: string;
  grandTotal: string;
  notes?: string;
  revisionReason?: string;
  rejectionReason?: string;
  submittedAt?: string;
  validUntil?: string;
}

export interface RequestDetails extends RequestSummary {
  instructions?: string;
  delivery: { address: string; contactName: string; contactPhone: string; addressId?: string };
  pharmacy?: { id: string; name: string; area: string };
  /** The quotation to answer, or the accepted one. */
  quotation?: Quotation;
  /** When the current step runs out. */
  answerBefore?: string;
  /** Why the last pharmacy did not go on. */
  statusNote?: string;
  /** While nearby pharmacies are being asked. */
  search?: { radiusKm: number; pharmaciesAsked: number };
  prescriptions: Prescription[];
  timeline: { status: string; label: string; at: string }[];
  payment?: Payment;
  refunds?: Refund[];
  billNumber?: string;
  cancellationReason?: string;
  /** What the customer has rated, and what they still can. */
  reviews: Review[];
  canReview: Review['subject'][];
  canCancel: boolean;
  canRequestRefund: boolean;
  canAddPrescription: boolean;
  canChangePharmacy: boolean;
}

export type PharmacyChoice = { selectionMode: 'nearby' } | { selectionMode: 'selected'; pharmacyId: string };

export type NewRequest = PharmacyChoice & {
  addressId: string;
  items: RequestItem[];
  prescriptions: Prescription[];
  instructions: string;
};

export interface ReorderDraft {
  items: (RequestItem & { prescriptionRule: PrescriptionRule })[];
  skippedNames: string[];
  prescriptionNeeded: boolean;
}

export interface Page<T> {
  items: T[];
  nextCursor: string | null;
}
