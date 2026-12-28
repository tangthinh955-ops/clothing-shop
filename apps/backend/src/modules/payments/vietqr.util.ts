import QRCode from 'qrcode';

export interface VietQrPayloadInput {
  bankBin: string;
  bankAccountNumber: string;
  amountVnd: number;
  content: string;
}

function tlv(id: string, value: string): string {
  const len = value.length.toString().padStart(2, '0');
  return `${id}${len}${value}`;
}

/**
 * Strips Vietnamese diacritics and non-ASCII characters so Vietnamese banking apps parse
 * field 62/08 reliably. Truncated to 25 characters per NAPAS 247 VietQR recommendations.
 */
export function sanitizeVietQrContent(raw: string): string {
  return raw
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D')
    .replace(/[^A-Za-z0-9 -]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 25)
    .trim();
}

/** CRC-16/CCITT-FALSE (poly 0x1021, init 0xFFFF, no reflection, no xorout). */
export function crc16CcittFalse(input: string): string {
  let crc = 0xffff;
  for (let i = 0; i < input.length; i += 1) {
    crc ^= input.charCodeAt(i) << 8;
    for (let bit = 0; bit < 8; bit += 1) {
      if ((crc & 0x8000) !== 0) {
        crc = ((crc << 1) ^ 0x1021) & 0xffff;
      } else {
        crc = (crc << 1) & 0xffff;
      }
    }
  }
  return crc.toString(16).toUpperCase().padStart(4, '0');
}

/**
 * Builds an EMVCo / NAPAS 247 dynamic VietQR payload string.
 * 100% local and deterministic — no external QR API calls.
 */
export function buildVietQrPayload(input: VietQrPayloadInput): string {
  const bin = input.bankBin.trim();
  const account = input.bankAccountNumber.trim();
  const merchantSub = tlv('00', 'A000000727')
    + tlv('01', tlv('00', bin) + tlv('01', account))
    + tlv('02', 'QRIBFTTA');

  const parts = [
    tlv('00', '01'),
    tlv('01', '12'),
    tlv('38', merchantSub),
    tlv('53', '704'),
  ];

  const roundedAmount = Math.round(input.amountVnd);
  if (roundedAmount > 0) {
    parts.push(tlv('54', String(roundedAmount)));
  }

  parts.push(tlv('58', 'VN'));

  const cleanContent = sanitizeVietQrContent(input.content);
  if (cleanContent.length > 0) {
    parts.push(tlv('62', tlv('08', cleanContent)));
  }

  const body = `${parts.join('')}6304`;
  return `${body}${crc16CcittFalse(body)}`;
}

/**
 * Renders a QR payload to an SVG data URL locally using `qrcode` (ISO/IEC 18004).
 */
export async function generateVietQrSvgDataUrl(payload: string): Promise<string> {
  const svg = await QRCode.toString(payload, {
    type: 'svg',
    errorCorrectionLevel: 'M',
    margin: 2,
    width: 240,
  });
  return `data:image/svg+xml;utf8,${encodeURIComponent(svg)}`;
}
