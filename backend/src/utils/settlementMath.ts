import type { Share } from '../repositories/settlement.repository.js';
import { percentOf, toPaise, toRupees } from './money.js';

/** What a pharmacy earns from a sale: the medicines, less the commission, the tax on that commission and any legal deduction. */
export function shareOf(gross: bigint, rates: { commissionPercent: string; commissionTaxPercent: string; statutoryPercent: string }): Share {
  const commission = percentOf(gross, rates.commissionPercent);
  return {
    gross: toRupees(gross),
    commission: toRupees(commission),
    commissionTax: toRupees(percentOf(commission, rates.commissionTaxPercent)),
    statutoryDeductions: toRupees(percentOf(gross, rates.statutoryPercent)),
  };
}

/** Multiplies by part/whole and rounds half a paisa up. Both must be positive. */
export const partOf = (paise: bigint, part: bigint, whole: bigint): bigint => (paise * part * 2n + whole) / (whole * 2n);

/** The same share for a part of the sale, so a refund takes back the same rates that applied on the day of the sale. */
export function scaleShare(share: Share, part: bigint): Share {
  const whole = toPaise(share.gross);
  const scaled = (amount: string) => toRupees(partOf(toPaise(amount), part, whole));
  return {
    gross: toRupees(part),
    commission: scaled(share.commission),
    commissionTax: scaled(share.commissionTax),
    statutoryDeductions: scaled(share.statutoryDeductions),
  };
}

export const subtractShare = (from: Share, take: Share): Share => {
  const less = (a: string, b: string) => toRupees(toPaise(a) - toPaise(b));
  return {
    gross: less(from.gross, take.gross),
    commission: less(from.commission, take.commission),
    commissionTax: less(from.commissionTax, take.commissionTax),
    statutoryDeductions: less(from.statutoryDeductions, take.statutoryDeductions),
  };
};
export const nothing: Share = { gross: '0.00', commission: '0.00', commissionTax: '0.00', statutoryDeductions: '0.00' };
