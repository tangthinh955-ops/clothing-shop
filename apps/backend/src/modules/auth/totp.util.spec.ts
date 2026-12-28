import { describe, expect, it } from 'vitest';
import {
  buildOtpAuthUri,
  decryptTotpSecret,
  encryptTotpSecret,
  generateBackupCodes,
  generateTotpCode,
  generateTotpSecret,
  hashBackupCode,
  verifyTotpCode,
} from './totp.util.js';

const testAppSecret = 'unit-test-app-secret-with-at-least-32-bytes-entropy';

describe('totp.util', () => {
  it('generates a 32-char unpadded Base32 secret', () => {
    const secret = generateTotpSecret();
    expect(secret).toMatch(/^[A-Z2-7]{32}$/);
    expect(generateTotpSecret()).not.toBe(secret);
  });

  it('builds a valid otpauth URI', () => {
    const secret = 'JBSWY3DPEHPK3PXP';
    const uri = buildOtpAuthUri('admin@example.test', secret);
    expect(uri).toBe(
      `otpauth://totp/ADECY:admin%40example.test?secret=${secret}&issuer=ADECY&algorithm=SHA1&digits=6&period=30`,
    );
  });

  it('matches RFC 6238 SHA-1 test vectors (mod 10^6)', () => {
    // RFC 6238 Appendix B secret: "12345678901234567890" -> Base32 GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ
    const secret = 'GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ';
    // T = 59s -> 94287082 -> 287082
    expect(generateTotpCode(secret, 59_000)).toBe('287082');
    // T = 1111111109s -> 07081804 -> 081804
    expect(generateTotpCode(secret, 1_111_111_109_000)).toBe('081804');
    // T = 1234567890s -> 89005924 -> 005924
    expect(generateTotpCode(secret, 1_234_567_890_000)).toBe('005924');
  });

  it('verifies codes within [-1, 0, +1] steps, strips spaces, and blocks replay', () => {
    const secret = generateTotpSecret();
    const baseTime = 1_700_000_000_000;
    const baseStep = Math.floor(baseTime / 1000 / 30);

    const prevCode = generateTotpCode(secret, (baseStep - 1) * 30_000);
    const currCode = generateTotpCode(secret, baseStep * 30_000);
    const nextCode = generateTotpCode(secret, (baseStep + 1) * 30_000);
    const tooOldCode = generateTotpCode(secret, (baseStep - 2) * 30_000);

    const spaced = `${currCode.slice(0, 3)} ${currCode.slice(3)}`;
    expect(verifyTotpCode(secret, spaced, null, baseTime)).toEqual({ valid: true, step: baseStep });
    expect(verifyTotpCode(secret, prevCode, null, baseTime)).toEqual({ valid: true, step: baseStep - 1 });
    expect(verifyTotpCode(secret, nextCode, null, baseTime)).toEqual({ valid: true, step: baseStep + 1 });
    expect(verifyTotpCode(secret, tooOldCode, null, baseTime)).toEqual({ valid: false });
    expect(verifyTotpCode(secret, 'abcdef', null, baseTime)).toEqual({ valid: false });

    // Replay protection
    expect(verifyTotpCode(secret, currCode, baseStep, baseTime)).toEqual({ valid: false });
    expect(verifyTotpCode(secret, prevCode, baseStep, baseTime)).toEqual({ valid: false });
    expect(verifyTotpCode(secret, nextCode, baseStep, baseTime)).toEqual({ valid: true, step: baseStep + 1 });
  });

  it('encrypts and decrypts secrets with AES-256-GCM and rejects tampering', () => {
    const secret = generateTotpSecret();
    const encrypted = encryptTotpSecret(secret, testAppSecret);
    expect(encrypted).toMatch(/^v1:[0-9a-f]{24}:[0-9a-f]{32}:[0-9a-f]+$/);
    expect(encryptTotpSecret(secret, testAppSecret)).not.toBe(encrypted);
    expect(decryptTotpSecret(encrypted, testAppSecret)).toBe(secret);

    expect(() => decryptTotpSecret(encrypted, 'different-secret-that-must-fail-decryption')).toThrow();
    const tampered = `${encrypted.slice(0, -1)}${encrypted.endsWith('0') ? '1' : '0'}`;
    expect(() => decryptTotpSecret(tampered, testAppSecret)).toThrow();
  });

  it('generates 8 backup codes without confusing chars and hashes normalized form', () => {
    const { plain, hashes } = generateBackupCodes();
    expect(plain).toHaveLength(8);
    expect(hashes).toHaveLength(8);
    for (let i = 0; i < plain.length; i += 1) {
      expect(plain[i]).toMatch(/^[ABCDEFGHJKLMNPQRSTUVWXYZ23456789]{4}-[ABCDEFGHJKLMNPQRSTUVWXYZ23456789]{4}$/);
      expect(hashes[i]).toMatch(/^[0-9a-f]{64}$/);
      const lowerNoHyphen = plain[i]!.replace('-', '').toLowerCase();
      expect(hashBackupCode(lowerNoHyphen)).toBe(hashes[i]);
    }
  });
});
