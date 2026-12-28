import type { Amounts, FeeRule } from '../repositories/quotation.repository.js';
import { percentOf, toPaise, toRupees } from './money.js';

interface PricedLine {
  quantity: number;
  unitPrice: string;
}

export const totalOf = (lines: PricedLine[]): bigint => lines.reduce((sum, line) => sum + BigInt(line.quantity) * toPaise(line.unitPrice), 0n);

/** The base fee covers the first kilometres. Each started kilometre after that adds the per-kilometre fee. */
export function deliveryFeeOf(rule: FeeRule, distanceMeters: number): bigint {
  const includedMeters = Math.round(Number(rule.includedKm) * 1000);
  const extraKm = Math.max(0, Math.ceil((distanceMeters - includedMeters) / 1000));
  return toPaise(rule.baseFee) + BigInt(extraKm) * toPaise(rule.perKmFee);
}

/** Medicine prices already include their tax. Service tax is added to the delivery and platform fees only. */
export function amountsOf(lines: PricedLine[], discount: string, rule: FeeRule, distanceMeters: number): Amounts {
  const deliveryFee = deliveryFeeOf(rule, distanceMeters);
  const platformFee = toPaise(rule.platformFee);
  return {
    medicineTotal: toRupees(totalOf(lines)),
    discount: toRupees(toPaise(discount)),
    deliveryFee: toRupees(deliveryFee),
    platformFee: toRupees(platformFee),
    serviceTax: toRupees(percentOf(deliveryFee + platformFee, rule.serviceTaxPercent)),
  };
}
