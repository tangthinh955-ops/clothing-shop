import {
  createCipheriv,
  createDecipheriv,
  createHash,
  createHmac,
  hkdfSync,
  randomBytes,
  randomInt,
  timingSafeEqual,
} from 'node:crypto';

const BASE32_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
const BACKUP_CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const TOTP_PERIOD_SEC = 30;
const TOTP_KEY_SALT = 'adecy-totp-salt-v1';
const TOTP_KEY_INFO = 'admin-totp-secret-v1';
const ENCRYPTION_VERSION = 'v1';

export type TotpVerificationResult =
  | { valid: true; step: number }
  | { valid: false };

function base32Encode(buffer: Buffer): string {
  let bits = 0;
  let value = 0;
  let output = '';
  for (const byte of buffer) {
    value = (value << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      output += BASE32_ALPHABET[(value >>> (bits - 5)) & 31]!;
      bits -= 5;
    }
  }
  if (bits > 0) {
    output += BASE32_ALPHABET[(value << (5 - bits)) & 31]!;
  }
  return output;
}

function base32Decode(encoded: string): Buffer {
  const cleaned = encoded.replace(/[\s=]+/g, '').toUpperCase();
  let bits = 0;
  let value = 0;
  const bytes: number[] = [];
  for (const char of cleaned) {
    const index = BASE32_ALPHABET.indexOf(char);
    if (index === -1) throw new Error('Invalid Base32 character in TOTP secret');
    value = (value << 5) | index;
    bits += 5;
    if (bits >= 8) {
      bytes.push((value >>> (bits - 8)) & 255);
      bits -= 8;
    }
  }
  return Buffer.from(bytes);
}

function deriveTotpKey(appSecret: string): Buffer {
  return Buffer.from(
    hkdfSync(
      'sha256',
      Buffer.from(appSecret, 'utf8'),
      Buffer.from(TOTP_KEY_SALT, 'utf8'),
      Buffer.from(TOTP_KEY_INFO, 'utf8'),
      32,
    ),
  );
}

export function generateTotpSecret(): string {
  return base32Encode(randomBytes(20));
}

export function buildOtpAuthUri(email: string, secret: string, issuer = 'ADECY'): string {
  const encodedIssuer = encodeURIComponent(issuer);
  const encodedEmail = encodeURIComponent(email);
  return `otpauth://totp/${encodedIssuer}:${encodedEmail}?secret=${secret}&issuer=${encodedIssuer}&algorithm=SHA1&digits=6&period=${TOTP_PERIOD_SEC}`;
}

export function generateTotpCode(secret: string, timeMs = Date.now(), periodSec = TOTP_PERIOD_SEC): string {
  const key = base32Decode(secret);
  const step = Math.floor(timeMs / 1000 / periodSec);
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(step));
  const hmac = createHmac('sha1', key).update(counter).digest();
  const offset = hmac[hmac.length - 1]! & 0x0f;
  const binary =
    ((hmac[offset]! & 0x7f) << 24) |
    ((hmac[offset + 1]! & 0xff) << 16) |
    ((hmac[offset + 2]! & 0xff) << 8) |
    (hmac[offset + 3]! & 0xff);
  return String(binary % 1_000_000).padStart(6, '0');
}

export function verifyTotpCode(
  secret: string,
  code: string,
  lastUsedStep: number | null,
  timeMs = Date.now(),
): TotpVerificationResult {
  const normalized = code.replace(/\s+/g, '');
  if (!/^\d{6}$/.test(normalized)) return { valid: false };
  const inputBuf = Buffer.from(normalized, 'utf8');
  const currentStep = Math.floor(timeMs / 1000 / TOTP_PERIOD_SEC);
  let matchedStep: number | null = null;
  for (const offset of [-1, 0, 1]) {
    const step = currentStep + offset;
    if (step < 0) continue;
    const expected = generateTotpCode(secret, step * TOTP_PERIOD_SEC * 1000, TOTP_PERIOD_SEC);
    const expectedBuf = Buffer.from(expected, 'utf8');
    if (inputBuf.length === expectedBuf.length && timingSafeEqual(inputBuf, expectedBuf)) {
      if (matchedStep === null) matchedStep = step;
    }
  }
  if (matchedStep === null) return { valid: false };
  if (lastUsedStep !== null && matchedStep <= lastUsedStep) return { valid: false };
  return { valid: true, step: matchedStep };
}

export function encryptTotpSecret(secret: string, appSecret: string): string {
  const key = deriveTotpKey(appSecret);
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', key, iv);
  const encrypted = Buffer.concat([cipher.update(secret, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `${ENCRYPTION_VERSION}:${iv.toString('hex')}:${tag.toString('hex')}:${encrypted.toString('hex')}`;
}

export function decryptTotpSecret(payload: string, appSecret: string): string {
  const parts = payload.split(':');
  if (parts.length !== 4 || parts[0] !== ENCRYPTION_VERSION) {
    throw new Error('Invalid encrypted TOTP secret format');
  }
  const [, ivHex, tagHex, cipherHex] = parts;
  if (!ivHex || !tagHex || !cipherHex) {
    throw new Error('Invalid encrypted TOTP secret payload');
  }
  const key = deriveTotpKey(appSecret);
  const iv = Buffer.from(ivHex, 'hex');
  const tag = Buffer.from(tagHex, 'hex');
  const encrypted = Buffer.from(cipherHex, 'hex');
  const decipher = createDecipheriv('aes-256-gcm', key, iv);
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(encrypted), decipher.final()]).toString('utf8');
}

export function hashBackupCode(input: string): string {
  const normalized = input.replace(/[\s-]+/g, '').toUpperCase();
  return createHash('sha256').update(normalized, 'utf8').digest('hex');
}

export function generateBackupCodes(count = 8): { plain: string[]; hashes: string[] } {
  const plain: string[] = [];
  const hashes: string[] = [];
  const alphabetLen = BACKUP_CODE_ALPHABET.length;
  for (let i = 0; i < count; i += 1) {
    let raw = '';
    for (let j = 0; j < 8; j += 1) {
      raw += BACKUP_CODE_ALPHABET[randomInt(alphabetLen)]!;
    }
    const formatted = `${raw.slice(0, 4)}-${raw.slice(4)}`;
    plain.push(formatted);
    hashes.push(hashBackupCode(formatted));
  }
  return { plain, hashes };
}
