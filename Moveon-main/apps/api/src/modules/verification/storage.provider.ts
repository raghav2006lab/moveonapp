import { Logger } from '@nestjs/common';
import { randomUUID } from 'crypto';

export interface StorageProvider {
  check?(key:string, limits:Record<string,number>): Promise<void>;
  /** Short-lived URL the client uploads a file to. Key is chosen by the server, never by the client. */
  presignUpload(p: { key: string; contentType: string; maxBytes: number }): Promise<{ uploadUrl: string; headers?: Record<string, string> }>;
  /** Short-lived URL for staff to view a private document. */
  presignDownload(key: string): Promise<string>;
}
export const STORAGE_PROVIDER = 'STORAGE_PROVIDER';

/**
 * DEV STUB — does not store anything. Replace with an S3 implementation (private bucket, SSE encryption,
 * presigned PUT with content-length-range, presigned GET with short expiry).
 */
export class DevStorageProvider implements StorageProvider {
  private log = new Logger('Storage');
  constructor() { if (process.env.NODE_ENV === 'production') throw new Error('Configure a real StorageProvider (S3) for production'); }
  async presignUpload(p: { key: string }) { this.log.warn(`DEV upload stub for ${p.key}`); return { uploadUrl: `http://localhost/dev-upload/${p.key}-${randomUUID()}` }; }
  async presignDownload(key: string) { return `http://localhost/dev-download/${key}`; }
}
