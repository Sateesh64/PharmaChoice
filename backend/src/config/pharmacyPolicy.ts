/** Rules for a pharmacy's registration and stock. Time limits of orders are in the platform_settings table. */
export const pharmacyPolicy = {
  documentTypes: ['drug_licence_20', 'drug_licence_21', 'pharmacist_registration', 'gst_certificate', 'pan', 'shop_licence', 'bank_proof'],
  /** Batches that expire within this many days are shown as "expiring soon". */
  expiringSoonDays: 60,
  maxBatchQuantity: 100_000,
  /** Medicines one pharmacy may propose for the catalogue in a day. */
  proposalsPerDay: 20,
} as const;

export type DocumentType = (typeof pharmacyPolicy.documentTypes)[number];
export type DocumentStatus = 'pending' | 'approved' | 'rejected' | 'superseded';
export type VerificationStatus = 'draft' | 'submitted' | 'approved' | 'rejected' | 'suspended';
