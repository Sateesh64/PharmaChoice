import { CopyObjectCommand, DeleteObjectCommand, GetObjectCommand, PutObjectCommand, S3Client } from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import { filePolicy } from '../../../config/filePolicy.js';
import type { StorageProvider } from './interface.js';

export interface S3Settings {
  bucket: string;
  region: string;
  /** Only for services that copy the S3 API. */
  endpoint?: string | undefined;
}

/** A private S3 bucket. Access keys come from the standard AWS variables, or from the server's own role. */
export function createS3Storage({ bucket, region, endpoint }: S3Settings): StorageProvider {
  const client = new S3Client({
    region,
    ...(endpoint ? { endpoint, forcePathStyle: true } : {}),
    requestChecksumCalculation: 'WHEN_REQUIRED', // a browser cannot add the checksum the SDK would otherwise sign
  });
  return {
    isTest: false,
    createUploadUrl: ({ key, mimeType, sizeBytes }) =>
      getSignedUrl(client, new PutObjectCommand({ Bucket: bucket, Key: key, ContentType: mimeType, ContentLength: sizeBytes }), {
        expiresIn: filePolicy.uploadLinkSeconds,
        signableHeaders: new Set(['content-type', 'content-length', 'host']),
      }),
    async move(from, to) {
      try {
        await client.send(new CopyObjectCommand({ Bucket: bucket, Key: to, CopySource: `${bucket}/${from}`, ServerSideEncryption: 'AES256' }));
      } catch (error) {
        if (['NoSuchKey', 'NotFound'].includes((error as Error).name)) return false;
        throw error;
      }
      await client.send(new DeleteObjectCommand({ Bucket: bucket, Key: from }));
      return true;
    },
    async inspect(key) {
      const object = await client.send(new GetObjectCommand({ Bucket: bucket, Key: key, Range: 'bytes=0-15' }));
      const firstBytes = Buffer.from((await object.Body?.transformToByteArray()) ?? []);
      return { sizeBytes: Number(object.ContentRange?.split('/')[1] ?? firstBytes.length), firstBytes };
    },
    async save(key, bytes, mimeType) {
      await client.send(new PutObjectCommand({ Bucket: bucket, Key: key, Body: bytes, ContentType: mimeType, ServerSideEncryption: 'AES256' }));
    },
    createViewUrl: (key, mimeType) =>
      getSignedUrl(
        client,
        new GetObjectCommand({ Bucket: bucket, Key: key, ResponseContentType: mimeType, ResponseCacheControl: 'private, no-store' }),
        { expiresIn: filePolicy.viewLinkSeconds },
      ),
    async remove(key) {
      await client.send(new DeleteObjectCommand({ Bucket: bucket, Key: key }));
    },
  };
}
