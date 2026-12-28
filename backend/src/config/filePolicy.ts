const MB = 1024 * 1024;

export const allowedMimeTypes = ['image/jpeg', 'image/png', 'application/pdf'] as const;
export type AllowedMimeType = (typeof allowedMimeTypes)[number];

/** What people may upload. */
export const filePolicy = {
  maxBytes: 10 * MB,
  purposes: ['prescription', 'reference', 'pharmacy_document', 'rider_document', 'proof', 'complaint', 'medicine_image', 'chat'],
  uploadLinkSeconds: 600,
  viewLinkSeconds: 120,
  uploadsPerHour: 60,
} as const;

export type FilePurpose = (typeof filePolicy.purposes)[number];
