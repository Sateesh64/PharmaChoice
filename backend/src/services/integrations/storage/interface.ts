import type { AllowedMimeType } from '../../../config/filePolicy.js';

export interface UploadRequest {
  key: string;
  mimeType: AllowedMimeType;
  sizeBytes: number;
}

/** Private file storage. The browser uploads and downloads directly with short-lived links, so files do not pass through the API. */
export interface StorageProvider {
  /** True when files stay on this computer instead of in S3. */
  readonly isTest: boolean;
  /** A link that accepts exactly one kind and size of file, with PUT. */
  createUploadUrl(upload: UploadRequest): Promise<string>;
  /** Moves an upload to its final place. The upload link cannot reach that place, so the file can no longer be swapped. */
  move(from: string, to: string): Promise<boolean>;
  /** The real size and first bytes. */
  inspect(key: string): Promise<{ sizeBytes: number; firstBytes: Buffer }>;
  /** For files that this server makes itself, such as bills. */
  save(key: string, bytes: Buffer, mimeType: AllowedMimeType): Promise<void>;
  createViewUrl(key: string, mimeType: string): Promise<string>;
  remove(key: string): Promise<void>;
}
