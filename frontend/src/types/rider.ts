import type { BusinessDocument, VerificationStatus } from './pharmacy';

export const vehicleNames = { bicycle: 'Bicycle', motorcycle: 'Motorcycle', scooter: 'Scooter', electric: 'Electric vehicle' };
export type VehicleType = keyof typeof vehicleNames;

export const riderDocumentNames = {
  identity_proof: 'Identity proof',
  photo: 'Photo of the face',
  driving_licence: 'Driving licence',
  vehicle_registration: 'Vehicle registration (RC)',
  vehicle_insurance: 'Vehicle insurance',
  pan: 'PAN card',
};
export type RiderDocumentType = keyof typeof riderDocumentNames;
export type RiderDocument = Omit<BusinessDocument, 'documentType' | 'documentNumber'> & { documentType: RiderDocumentType; numberLast4?: string };

export interface RiderDetails {
  areaName: string;
  address: string;
  vehicleType: VehicleType;
  vehicleNumber?: string;
  /** Only the last 4 characters are ever sent or stored. */
  licenceLast4?: string;
  licenceExpiresOn?: string;
}

export interface Rider extends RiderDetails {
  id: string;
  fullName: string;
  phone?: string;
  email?: string;
  maxActiveDeliveries: number;
  verificationStatus: VerificationStatus;
  statusReason?: string;
  isLicenceCurrent: boolean;
  isOnline: boolean;
  offersReceived: number;
  offersAccepted: number;
  requiredDocuments: RiderDocumentType[];
}

export interface Point {
  latitude: number;
  longitude: number;
}
export interface SentPoint extends Point {
  accuracyMeters: number;
  recordedAt: string;
}

export type NextStep = 'start' | 'arrive' | 'scan' | 'wait_for_handover' | 'collect' | 'depart' | 'deliver' | 'return';

/** An offer or a delivery, as its rider sees it. The API leaves out what the rider may not know yet. */
export interface Delivery {
  id: string;
  /** Missing in an offer. */
  requestId?: string;
  requestNumber: string;
  status: 'offered' | 'accepted' | 'rejected' | 'expired' | 'withdrawn' | 'released' | 'completed';
  orderStatus?: string;
  orderStatusLabel?: string;
  nextStep?: NextStep;
  pharmacy: Point & { name: string; address: string; phone?: string };
  distanceMeters?: number;
  dropArea: string;
  tripMeters: number;
  /** Only while the package is with the rider. */
  dropoff?: Point & { address: string; contactName: string; contactPhone: string };
  earning: string;
  isPacked: boolean;
  expiresAt?: string;
  collectedAt?: string;
  endedAt?: string;
  reason?: string;
  createdAt: string;
}

export interface RiderWork {
  completedToday: number;
  earnedToday: string;
  completed: number;
  cancelled: number;
}
export interface RiderDashboard extends RiderWork {
  isOnline: boolean;
  verificationStatus: VerificationStatus;
  offers: Delivery[];
  active: Delivery[];
  pendingSettlement: { onHold: string; eligible: string };
}

export interface LivePosition extends Point {
  recordedAt: string;
  /** Too old to be shown as "here now". */
  isStale: boolean;
}

/** What a customer sees of the rider. */
export interface Tracking {
  rider: { name: string; vehicleType: VehicleType; vehicleNumber?: string; phone?: string };
  pharmacy: Point & { name: string };
  destination: Point;
  headingTo: 'pharmacy' | 'customer';
  position?: LivePosition;
  /** A rough estimate, not a route from a map service. */
  etaMinutes?: number;
}
export interface DeliveryCode {
  code: string;
  expiresAt: string;
  isLocked: boolean;
}

/** What a pharmacy sees of the rider at its counter. */
export interface RiderCard {
  name: string;
  vehicleType: VehicleType;
  vehicleNumber?: string;
  photoUrl?: string;
  phone?: string;
  arrivedAt?: string;
  verifiedAt?: string;
  handedOverAt?: string;
  collectedAt?: string;
}
export interface PharmacyQr {
  imageUrl: string;
  issuedAt: string;
  expiresAt: string;
  isExpired: boolean;
}

// Administrators

export interface AdminDelivery {
  id: string;
  requestId: string;
  requestNumber: string;
  status: Delivery['status'];
  orderStatus: string;
  orderStatusLabel: string;
  strategy: 'offer' | 'auto' | 'manual';
  riderId: string;
  riderName: string;
  riderPhone?: string;
  pharmacyName: string;
  pharmacyPhone: string;
  dropArea: string;
  tripMeters: number;
  earning: string;
  isHandedOver: boolean;
  createdAt: string;
  endedAt?: string;
  reason?: string;
}
export interface RiderFile {
  profile: Rider;
  documents: RiderDocument[];
  work: RiderWork;
  active: AdminDelivery[];
  completed: AdminDelivery[];
  cancelled: AdminDelivery[];
}
export interface WaitingOrder {
  requestId: string;
  requestNumber: string;
  pharmacyName: string;
  area: string;
  paidAt: string;
  /** Every rider nearby was asked, and nobody accepted. */
  needsAttention: boolean;
  openOffers: number;
}
export interface LiveRider {
  requestId: string;
  requestNumber: string;
  riderName: string;
  position?: LivePosition;
}
export interface AdminQrCode {
  status: 'active' | 'expired' | 'revoked';
  issuedAt: string;
  expiresAt: string;
  revokedAt?: string;
  revokedReason?: string;
}
export interface QrScan {
  result: string;
  riderName: string;
  pharmacyName?: string;
  requestNumber?: string;
  distanceMeters?: number;
  at: string;
}
