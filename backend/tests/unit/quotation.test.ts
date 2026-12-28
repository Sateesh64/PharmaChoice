import { describe, expect, it } from 'vitest';
import { toRupees } from '../../src/utils/money.js';
import { amountsOf, deliveryFeeOf } from '../../src/utils/quotationMath.js';
import { quotationBody } from '../../src/validators/pharmacy.validator.js';

const rule = { id: 1, baseFee: '40.00', includedKm: '3.00', perKmFee: '10.00', platformFee: '5.00', serviceTaxPercent: '18.00' };

describe('quotation sums', () => {
  it('matches the worked example in the design', () => {
    const lines = [{ quantity: 2, unitPrice: '45.00' }, { quantity: 3, unitPrice: '33.00' }];
    expect(amountsOf(lines, '0.00', rule, 5_500)).toEqual({
      medicineTotal: '189.00', discount: '0.00', deliveryFee: '70.00', platformFee: '5.00', serviceTax: '13.50',
    });
  });

  it('charges each started kilometre beyond the included ones', () => {
    const fees = [0, 3_000, 3_001, 4_000, 4_001].map((meters) => toRupees(deliveryFeeOf(rule, meters)));
    expect(fees).toEqual(['40.00', '40.00', '50.00', '50.00', '60.00']);
  });

  it('adds prices that floating point would get wrong', () => {
    expect(amountsOf([{ quantity: 3, unitPrice: '0.10' }, { quantity: 1, unitPrice: '1.05' }], '0.00', rule, 0).medicineTotal).toBe('1.35');
  });

  it('refuses amounts that are not money', () => {
    const line = { lineType: 'requested', requestItemId: '1', quantity: 1, mrp: '10', taxPercent: 5 };
    for (const unitPrice of ['0', '-5', '1.234', '1e3', '', 5]) {
      expect(quotationBody.safeParse({ items: [{ ...line, unitPrice }] }).success, String(unitPrice)).toBe(false);
    }
    expect(quotationBody.parse({ items: [{ ...line, unitPrice: '9.5' }] }).items[0]).toMatchObject({ mrp: '10.00', unitPrice: '9.50', taxPercent: '5.00' });
  });
});
