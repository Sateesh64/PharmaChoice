import type { Quotation } from '../../types/customer';
import type { InboxItem, Listing, QuotationAnswer } from '../../types/pharmacy';
import { amountRule, countRule, percentRule } from '../../utils/validation';

/** What the pharmacist typed for one requested medicine. */
export interface Row {
  lineType: QuotationAnswer['lineType'];
  quantity: string;
  mrp: string;
  unitPrice: string;
  taxPercent: string;
  medicineId: string;
  substitutionReason: string;
}

export const pricesOf = (listing: Listing | undefined) => ({
  mrp: listing?.mrp ?? '',
  unitPrice: listing?.price ?? '',
  taxPercent: String(listing?.taxPercent ?? 5),
});

/** Starts from an earlier version, or from the pharmacy's own price list. Nothing is marked available without stock. */
export function startRow(item: InboxItem, earlier: Quotation | undefined): Row {
  const line = earlier?.items.find(({ requestItemId }) => requestItemId === item.id);
  if (line && line.lineType !== 'unavailable') {
    return {
      lineType: line.lineType,
      quantity: String(line.quantity),
      mrp: line.mrp,
      unitPrice: line.unitPrice,
      taxPercent: String(line.taxPercent),
      medicineId: line.medicineId ?? '',
      substitutionReason: line.substitutionReason ?? '',
    };
  }
  const isOut = line !== undefined || item.listing?.stock === 0 || item.prescriptionRule === 'prohibited';
  return {
    lineType: isOut ? 'unavailable' : 'requested',
    quantity: String(item.listing?.stock ? Math.min(item.quantity, item.listing.stock) : item.quantity),
    ...pricesOf(item.listing),
    medicineId: '',
    substitutionReason: '',
  };
}

export type RowErrors = Partial<Record<keyof Row, string>>;

/** Quick feedback. The API checks everything again, also against the request itself. */
export function checkRow(row: Row, item: InboxItem): RowErrors {
  if (row.lineType === 'unavailable') return {};
  const errors: RowErrors = {};
  const check = (field: 'quantity' | 'mrp' | 'unitPrice' | 'taxPercent', rule: typeof countRule | typeof amountRule) => {
    const result = rule.safeParse(row[field]);
    if (!result.success) errors[field] = result.error.issues[0]?.message ?? 'Check this';
  };
  check('quantity', countRule);
  check('mrp', amountRule);
  check('unitPrice', amountRule);
  check('taxPercent', percentRule);
  if (!errors.quantity && Number(row.quantity) < 1) errors.quantity = 'Enter at least 1';
  if (!errors.quantity && row.lineType === 'requested' && Number(row.quantity) > item.quantity) errors.quantity = `At most ${item.quantity}`;
  if (!errors.unitPrice && !errors.mrp && Number(row.unitPrice) > Number(row.mrp)) errors.unitPrice = 'Above the MRP';
  if (row.lineType === 'substitute') {
    if (!row.medicineId) errors.medicineId = 'Choose the substitute';
    if (!row.substitutionReason.trim()) errors.substitutionReason = 'Tell the customer why';
  }
  return errors;
}

export function toAnswer(row: Row, requestItemId: string): QuotationAnswer {
  if (row.lineType === 'unavailable') return { lineType: 'unavailable', requestItemId };
  const offer = { requestItemId, quantity: Number(row.quantity), mrp: row.mrp, unitPrice: row.unitPrice, taxPercent: Number(row.taxPercent) };
  if (row.lineType === 'requested') return { lineType: 'requested', ...offer };
  return { lineType: 'substitute', ...offer, medicineId: row.medicineId, substitutionReason: row.substitutionReason.trim() };
}
