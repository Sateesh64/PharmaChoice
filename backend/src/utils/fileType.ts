import type { AllowedMimeType } from '../config/filePolicy.js';

const signatures: [AllowedMimeType, number[]][] = [
  ['image/jpeg', [0xff, 0xd8, 0xff]],
  ['image/png', [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]],
  ['application/pdf', [0x25, 0x50, 0x44, 0x46, 0x2d]],
];

/** Reads the real type from the first bytes. The name and declared type can be anything the sender likes. */
export const detectMimeType = (firstBytes: Buffer): AllowedMimeType | undefined =>
  signatures.find(([, bytes]) => bytes.every((byte, index) => firstBytes[index] === byte))?.[0];
