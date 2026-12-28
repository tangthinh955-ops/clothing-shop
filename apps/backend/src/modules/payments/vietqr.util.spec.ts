import { describe, expect, it } from 'vitest';
import {
  buildVietQrPayload,
  crc16CcittFalse,
  generateVietQrSvgDataUrl,
  sanitizeVietQrContent,
} from './vietqr.util.js';

describe('vietqr.util', () => {
  it('computes standard CRC-16/CCITT-FALSE checksum', () => {
    // Well-known test vector: "123456789" -> 29B1
    expect(crc16CcittFalse('123456789')).toBe('29B1');
  });

  it('sanitizes Vietnamese content to ASCII and truncates to 25 chars', () => {
    expect(sanitizeVietQrContent('Đơn hàng #AB-1234 rất dài vượt quá hai mươi lăm')).toBe('Don hang AB-1234 rat dai');
    expect(sanitizeVietQrContent('  AB23CD45EF67  ')).toBe('AB23CD45EF67');
  });

  it('builds a valid EMVCo / NAPAS 247 dynamic VietQR TLV payload with matching CRC', () => {
    const payload = buildVietQrPayload({
      bankBin: '970436',
      bankAccountNumber: '001234567890',
      amountVnd: 150000,
      content: 'AB23CD45EF67',
    });

    expect(payload.startsWith('000201010212')).toBe(true);
    expect(payload).toContain('0010A000000727');
    expect(payload).toContain('00069704360112001234567890');
    expect(payload).toContain('0208QRIBFTTA');
    expect(payload).toContain('5303704');
    expect(payload).toContain('5406150000');
    expect(payload).toContain('5802VN');
    expect(payload).toContain('62160812AB23CD45EF67');

    const body = payload.slice(0, -4);
    const crc = payload.slice(-4);
    expect(body.endsWith('6304')).toBe(true);
    expect(crc).toMatch(/^[0-9A-F]{4}$/);
    expect(crc).toBe(crc16CcittFalse(body));
  });

  it('omits field 54 when amountVnd is 0', () => {
    const payload = buildVietQrPayload({
      bankBin: '970436',
      bankAccountNumber: '001234567890',
      amountVnd: 0,
      content: 'TEST',
    });
    expect(payload).not.toContain('54010');
    expect(payload.slice(-4)).toBe(crc16CcittFalse(payload.slice(0, -4)));
  });

  it('generates a local SVG data URL without any network call', async () => {
    const payload = buildVietQrPayload({
      bankBin: '970436',
      bankAccountNumber: '001234567890',
      amountVnd: 200000,
      content: 'ORDER123',
    });
    const url = await generateVietQrSvgDataUrl(payload);
    expect(url.startsWith('data:image/svg+xml;utf8,')).toBe(true);
    expect(decodeURIComponent(url)).toContain('<svg');
    expect(decodeURIComponent(url)).toContain('</svg>');
  });
});
