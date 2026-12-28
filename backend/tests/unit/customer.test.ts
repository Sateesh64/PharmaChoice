import { describe, expect, it } from 'vitest';
import { detectMimeType } from '../../src/utils/fileType.js';
import { indianDate, isOpenAt } from '../../src/utils/openingHours.js';

describe('opening hours', () => {
  const hours = { mon: [['09:00', '21:00']], fri: [['20:00', '02:00']] } as Parameters<typeof isOpenAt>[0];
  it.each([
    ['2026-12-21T03:29:00Z', false], // Monday 8:59 in India
    ['2026-12-21T03:30:00Z', true], // Monday 9:00
    ['2026-12-21T15:30:00Z', false], // Monday 21:00
    ['2026-12-25T18:00:00Z', true], // Friday 23:30
    ['2026-12-25T20:00:00Z', true], // Saturday 1:30, still Friday's shift
    ['2026-12-25T20:30:00Z', false], // Saturday 2:00
  ])('at %s is open: %s', (at, expected) => expect(isOpenAt(hours, new Date(at))).toBe(expected));

  it('uses the date in India', () => expect(indianDate(new Date('2026-12-22T18:30:00Z'))).toBe('2026-12-23'));
});

it('finds the real type of a file', () => {
  expect(detectMimeType(Buffer.from('%PDF-1.7'))).toBe('application/pdf');
  expect(detectMimeType(Buffer.from([0xff, 0xd8, 0xff, 0xe0]))).toBe('image/jpeg');
  expect(detectMimeType(Buffer.from('<html>'))).toBeUndefined();
  expect(detectMimeType(Buffer.alloc(0))).toBeUndefined();
});
