import { describe, expect, it } from 'vitest';
import { financialYear } from '../../src/services/order.service.js';
import { taxInside } from '../../src/utils/billPdf.js';
import { decrypt, encrypt } from '../../src/utils/encryption.js';
import { partOf, scaleShare, shareOf, subtractShare } from '../../src/utils/settlementMath.js';

describe('the share of a pharmacy', () => {
  const rates = { commissionPercent: '10.00', commissionTaxPercent: '18.00', statutoryPercent: '0.00' };

  it('matches the example in the design: 189.00 leaves 166.70', () => {
    const share = shareOf(18_900n, rates);
    expect(share).toEqual({ gross: '189.00', commission: '18.90', commissionTax: '3.40', statutoryDeductions: '0.00' });
  });

  it('splits without losing a paisa', () => {
    const share = shareOf(10_001n, rates);
    const part = scaleShare(share, 3_333n);
    const rest = subtractShare(share, part);
    expect(part.gross).toBe('33.33');
    expect(rest.gross).toBe('66.68');
    expect(Number(part.commission) + Number(rest.commission)).toBeCloseTo(Number(share.commission), 5);
    expect(partOf(100n, 1n, 3n)).toBe(33n);
    expect(partOf(100n, 2n, 3n)).toBe(67n);
  });
});

it('finds the GST inside prices, for each rate and after the discount', () => {
  const lines = [{ lineTotal: '105.00', taxPercent: '5.00' }, { lineTotal: '112.00', taxPercent: '12.00' }];
  expect(taxInside(lines, '217.00')).toEqual([{ percent: '5.00', tax: '5.00' }, { percent: '12.00', tax: '12.00' }]);
  expect(taxInside(lines, '108.50').map(({ tax }) => tax)).toEqual(['2.50', '6.00']);
});

it('numbers bills by the Indian financial year', () => {
  expect([financialYear('2027-03-31'), financialYear('2027-04-01'), financialYear('2099-12-01')]).toEqual(['2627', '2728', '9900']);
});

it('encrypts differently each time, and only for one owner', () => {
  const [one, two] = [encrypt('123456789012', 'pharmacy:1'), encrypt('123456789012', 'pharmacy:1')];
  expect(one.equals(two)).toBe(false);
  expect(decrypt(one, 'pharmacy:1')).toBe('123456789012');
  expect(() => decrypt(one, 'pharmacy:2')).toThrow();
  one[one.length - 1]! ^= 1;
  expect(() => decrypt(one, 'pharmacy:1')).toThrow();
});
