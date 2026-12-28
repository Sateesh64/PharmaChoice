import { env } from '../../../config/env.js';
import type { StorageProvider } from './interface.js';
import { localFiles } from './local.js';
import { createS3Storage } from './s3.js';

export const createStorage = (): StorageProvider =>
  env.STORAGE_PROVIDER === 's3' ? createS3Storage({ bucket: env.S3_BUCKET, region: env.S3_REGION, endpoint: env.S3_ENDPOINT || undefined }) : localFiles;
