import { NotFoundException } from '@nestjs/common';
import { createHash } from 'node:crypto';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { AppConfig } from '../../config/environment.js';
import {
  CloudinaryStorageService,
  extractCloudinaryPublicId,
  signCloudinaryParams,
} from './cloudinary-storage.service.js';

function makeConfig(overrides: Partial<AppConfig> = {}): AppConfig {
  return {
    nodeEnv: 'test',
    host: '127.0.0.1',
    port: 3000,
    databaseUrl: 'postgresql://test:test@localhost:5433/clothing_test',
    appOrigin: 'https://adecy.vercel.app',
    sessionSecret: 'a'.repeat(48),
    trustProxyHops: 2,
    uploadStorage: 'cloudinary',
    uploadsDir: '/tmp/uploads',
    cloudinaryCloudName: 'demo_cloud',
    cloudinaryApiKey: 'key_123',
    cloudinaryApiSecret: 'secret_abc',
    cloudinaryFolder: 'adecy-products',
    swaggerEnabled: false,
    mailMode: 'preview',
    mailPreviewDir: '../../.local/mailbox',
    resendApiKey: '',
    mailFrom: '',
    ...overrides,
  };
}

describe('CloudinaryStorageService', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('signs parameters alphabetically with SHA-1 per Cloudinary spec', () => {
    const sig = signCloudinaryParams(
      { timestamp: 1315060510, public_id: 'sample_image', folder: 'adecy-products', ignored: '' },
      'abcd',
    );
    const expected = createHash('sha1')
      .update('folder=adecy-products&public_id=sample_image&timestamp=1315060510abcd')
      .digest('hex');
    expect(sig).toBe(expected);
  });

  it('extracts valid cloudinary public ids and rejects malformed keys', () => {
    expect(extractCloudinaryPublicId('cld:adecy-products/550e8400-e29b-41d4-a716-446655440000'))
      .toBe('adecy-products/550e8400-e29b-41d4-a716-446655440000');
    expect(extractCloudinaryPublicId('550e8400-e29b-41d4-a716-446655440000.webp')).toBeNull();
    expect(extractCloudinaryPublicId('cld:../etc/passwd')).toBeNull();
  });

  it('uploads WebP buffer and returns cld: storage key', async () => {
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(JSON.stringify({ public_id: 'adecy-products/asset-1' }), { status: 200 }),
    );
    const service = new CloudinaryStorageService(makeConfig());
    const key = await service.uploadWebp('asset-1', Buffer.from('webp-bytes'));
    expect(key).toBe('cld:adecy-products/asset-1');
    expect(fetchMock).toHaveBeenCalledWith(
      'https://api.cloudinary.com/v1_1/demo_cloud/image/upload',
      expect.objectContaining({ method: 'POST' }),
    );
  });

  it('reads WebP bytes from Cloudinary delivery URL and throws NotFoundException on 404', async () => {
    vi.spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(new Response(new Uint8Array([1, 2, 3, 4]), { status: 200 }))
      .mockResolvedValueOnce(new Response('not found', { status: 404 }));

    const service = new CloudinaryStorageService(makeConfig());
    const buf = await service.readWebp('cld:adecy-products/asset-1');
    expect(buf).toEqual(Buffer.from([1, 2, 3, 4]));
    await expect(service.readWebp('cld:adecy-products/missing')).rejects.toThrow(NotFoundException);
  });

  it('sends signed destroy request for cleanup', async () => {
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(JSON.stringify({ result: 'ok' }), { status: 200 }),
    );
    const service = new CloudinaryStorageService(makeConfig());
    await service.destroy('cld:adecy-products/asset-1');
    expect(fetchMock).toHaveBeenCalledWith(
      'https://api.cloudinary.com/v1_1/demo_cloud/image/destroy',
      expect.objectContaining({ method: 'POST' }),
    );
  });
});
