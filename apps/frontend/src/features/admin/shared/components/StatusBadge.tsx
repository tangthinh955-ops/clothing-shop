import { Chip } from '@mui/material';
import { adminPalette } from '../../../../theme/adminTheme';

export type StatusTone = 'neutral' | 'primary' | 'success' | 'warning' | 'error' | 'info';

const TONE_STYLES: Record<StatusTone, { bg: string; color: string; border: string }> = {
  neutral: { bg: adminPalette.canvas, color: adminPalette.inkMuted, border: adminPalette.borderStrong },
  primary: { bg: adminPalette.primarySoft, color: adminPalette.primary, border: adminPalette.primaryBorder },
  success: { bg: adminPalette.successSoft, color: adminPalette.success, border: adminPalette.successBorder },
  warning: { bg: adminPalette.warningSoft, color: adminPalette.warning, border: adminPalette.warningBorder },
  error: { bg: adminPalette.errorSoft, color: adminPalette.error, border: adminPalette.errorBorder },
  info: { bg: adminPalette.infoSoft, color: adminPalette.info, border: adminPalette.infoBorder },
};

export function StatusBadge({ label, tone = 'neutral' }: { label: string; tone?: StatusTone }) {
  const style = TONE_STYLES[tone];
  return <Chip
    size="small"
    label={label}
    sx={{
      bgcolor: style.bg,
      color: style.color,
      border: `1px solid ${style.border}`,
      fontWeight: 600,
      fontVariantNumeric: 'tabular-nums',
    }}
  />;
}

export const PRODUCT_STATUS_LABELS: Record<'DRAFT' | 'PUBLISHED' | 'HIDDEN', string> = {
  DRAFT: 'Nháp',
  PUBLISHED: 'Đang bán',
  HIDDEN: 'Đã ẩn',
};

const PRODUCT_STATUS_TONES: Record<'DRAFT' | 'PUBLISHED' | 'HIDDEN', StatusTone> = {
  DRAFT: 'warning',
  PUBLISHED: 'success',
  HIDDEN: 'neutral',
};

export function ProductStatusChip({ status }: { status: 'DRAFT' | 'PUBLISHED' | 'HIDDEN' }) {
  return <StatusBadge label={PRODUCT_STATUS_LABELS[status]} tone={PRODUCT_STATUS_TONES[status]} />;
}

export function CancelRequestBadge({ label = 'Khách xin hủy' }: { label?: string }) {
  return <StatusBadge label={label} tone="error" />;
}

export function StockBadge({ available, label }: { available: number; label?: string }) {
  const tone: StatusTone = available <= 0 ? 'error' : available <= 3 ? 'warning' : 'success';
  return <StatusBadge label={label ?? String(available)} tone={tone} />;
}
