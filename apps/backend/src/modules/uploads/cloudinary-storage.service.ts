import { Inject, Injectable, InternalServerErrorException, Logger, NotFoundException } from '@nestjs/common';
import { createHash } from 'node:crypto';
import { APP_CONFIG, type AppConfig } from '../../config/environment.js';

export const CLOUDINARY_KEY_PREFIX = 'cld:';
const PUBLIC_ID_PATTERN = /^[A-Za-z0-9/_-]{1,76}$/;

/**
 * Signs Cloudinary Admin/Upload API parameters using SHA-1 per Cloudinary's REST specification:
 * sort non-empty keys alphabetically, join `key=value` with `&`, append `apiSecret`, then SHA-1 hex.
 */
export function signCloudinaryParams(params: Record<string, string | number>, apiSecret: string): string {
  const payload = Object.entries(params)
    .filter(([, value]) => value !== '' && value !== undefined)
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
    .map(([key, value]) => `${key}=${String(value)}`)
    .join('&');
  return createHash('sha1').update(`${payload}${apiSecret}`).digest('hex');
}

export function extractCloudinaryPublicId(storageKey: string): string | null {
  if (!storageKey.startsWith(CLOUDINARY_KEY_PREFIX)) return null;
  const publicId = storageKey.slice(CLOUDINARY_KEY_PREFIX.length);
  return PUBLIC_ID_PATTERN.test(publicId) ? publicId : null;
}

@Injectable()
export class CloudinaryStorageService {
  private readonly logger = new Logger(CloudinaryStorageService.name);

  constructor(@Inject(APP_CONFIG) private readonly config: AppConfig) {}

  isEnabled(): boolean {
    return this.config.uploadStorage === 'cloudinary';
  }

  async uploadWebp(id: string, data: Buffer): Promise<string> {
    if (!this.isEnabled()) {
      throw new InternalServerErrorException({ code: 'STORAGE_NOT_CONFIGURED', message: 'Cloudinary chưa được cấu hình.' });
    }
    const timestamp = Math.floor(Date.now() / 1000);
    const folder = this.config.cloudinaryFolder;
    const signature = signCloudinaryParams({ folder, public_id: id, timestamp }, this.config.cloudinaryApiSecret);

    const form = new FormData();
    form.append('file', new Blob([new Uint8Array(data)], { type: 'image/webp' }), `${id}.webp`);
    form.append('folder', folder);
    form.append('public_id', id);
    form.append('timestamp', String(timestamp));
    form.append('api_key', this.config.cloudinaryApiKey);
    form.append('signature', signature);

    const endpoint = `https://api.cloudinary.com/v1_1/${this.config.cloudinaryCloudName}/image/upload`;
    const response = await fetch(endpoint, { method: 'POST', body: form });
    if (!response.ok) {
      this.logger.warn(`CLOUDINARY_UPLOAD_FAILED status=${response.status}`);
      throw new InternalServerErrorException({ code: 'UPLOAD_STORAGE_FAILED', message: 'Không thể lưu ảnh lên kho lưu trữ.' });
    }
    const body = (await response.json()) as { public_id?: unknown };
    const publicId = typeof body.public_id === 'string' && PUBLIC_ID_PATTERN.test(body.public_id)
      ? body.public_id
      : `${folder}/${id}`;
    return `${CLOUDINARY_KEY_PREFIX}${publicId}`;
  }

  async readWebp(storageKey: string): Promise<Buffer> {
    const publicId = extractCloudinaryPublicId(storageKey);
    if (!publicId || !this.config.cloudinaryCloudName) throw new NotFoundException();
    const url = `https://res.cloudinary.com/${this.config.cloudinaryCloudName}/image/upload/${publicId}.webp`;
    const response = await fetch(url);
    if (!response.ok) throw new NotFoundException();
    return Buffer.from(await response.arrayBuffer());
  }

  async destroy(storageKey: string): Promise<void> {
    const publicId = extractCloudinaryPublicId(storageKey);
    if (!publicId || !this.isEnabled()) return;
    const timestamp = Math.floor(Date.now() / 1000);
    const signature = signCloudinaryParams({ public_id: publicId, timestamp }, this.config.cloudinaryApiSecret);

    const form = new FormData();
    form.append('public_id', publicId);
    form.append('timestamp', String(timestamp));
    form.append('api_key', this.config.cloudinaryApiKey);
    form.append('signature', signature);

    const endpoint = `https://api.cloudinary.com/v1_1/${this.config.cloudinaryCloudName}/image/destroy`;
    const response = await fetch(endpoint, { method: 'POST', body: form });
    if (!response.ok) {
      this.logger.warn(`CLOUDINARY_DESTROY_FAILED status=${response.status}`);
    }
  }
}
