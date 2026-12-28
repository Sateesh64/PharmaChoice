import { describe, expect, it } from 'vitest';
import { maskContact, normalizeEmail, normalizePhone } from '../../src/utils/contact.js';

describe('contacts', () => {
  it('reads Indian mobile numbers in common forms', () => {
    for (const typed of ['9876543210', '98765 43210', '+91 98765-43210', '09876543210', '919876543210']) {
      expect(normalizePhone(typed)).toBe('+919876543210');
    }
  });

  it('refuses anything else', () => {
    for (const typed of ['5876543210', '987654321', '98765432101', '+1 9876543210', 'abc', '']) expect(normalizePhone(typed)).toBeUndefined();
    for (const typed of ['a@b', 'a b@c.in', '@c.in', 'a@@c.in']) expect(normalizeEmail(typed)).toBeUndefined();
  });

  it('ignores capitals in an email and hides most of a contact', () => {
    expect(normalizeEmail(' Asha@Example.COM ')).toBe('asha@example.com');
    expect(maskContact({ channel: 'sms', value: '+919876543210' })).toBe('+91 ••••••3210');
    expect(maskContact({ channel: 'email', value: 'asha@example.com' })).toBe('a•••@example.com');
  });
});
