import { describe, expect, it } from 'vitest';
import { percentOf, toPaise, toRupees } from '../../src/utils/money.js';

describe('money', () => {
  it('converts between rupees and paise without rounding', () => {
    expect(toPaise('277.50')).toBe(27_750n);
    expect(toPaise('5')).toBe(500n);
    expect(toPaise('0.1') + toPaise('0.2')).toBe(toPaise('0.30'));
    expect(toRupees(5n)).toBe('0.05');
    expect(toRupees(-27_750n)).toBe('-277.50');
  });

  it('refuses anything that is not a plain amount', () => {
    for (const wrong of ['', '1.234', '1e3', '₹5', '1,000', ' 5']) expect(() => toPaise(wrong)).toThrow();
  });

  it('rounds half a paisa away from zero', () => {
    expect(percentOf(25n, '10.00')).toBe(3n);
    expect(percentOf(-25n, '10.00')).toBe(-3n);
    expect(percentOf(24n, '10.00')).toBe(2n);
  });

  it('matches the worked example in the design document', () => {
    const [medicines, delivery, platform] = [toPaise('189.00'), toPaise('70.00'), toPaise('5.00')];
    const tax = percentOf(delivery + platform, '18.00');
    const commission = percentOf(medicines, '10.00');
    expect(toRupees(medicines + delivery + platform + tax)).toBe('277.50');
    expect(toRupees(medicines - commission - percentOf(commission, '18.00'))).toBe('166.70');
    expect(toRupees(percentOf(delivery, '80.00'))).toBe('56.00');
  });
});
