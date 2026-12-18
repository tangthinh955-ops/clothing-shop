import { Chip } from '@mui/material';
import { adminPalette } from '../../../../theme/adminTheme';
import type { OrderStatus } from '../../../orders/api/orders.api';
import { ORDER_STATUS_LABELS } from '../../../orders/orderStatusLabels';

const STATUS_TONES: Record<OrderStatus, { bg: string; color: string; border: string }> = {
  PENDING: { bg: adminPalette.warningSoft, color: adminPalette.warning, border: '#f5d08a' },
  CONFIRMED: { bg: adminPalette.infoSoft, color: adminPalette.info, border: '#bfdbfe' },
  PACKING: { bg: adminPalette.primarySoft, color: adminPalette.primary, border: '#b8d4d7' },
  SHIPPED: { bg: adminPalette.infoSoft, color: adminPalette.info, border: '#bfdbfe' },
  DELIVERED: { bg: adminPalette.successSoft, color: adminPalette.success, border: '#b7e4c7' },
  CANCELLED: { bg: adminPalette.errorSoft, color: adminPalette.error, border: '#f5c2c7' },
  DELIVERY_FAILED: { bg: adminPalette.errorSoft, color: adminPalette.error, border: '#f5c2c7' },
  RETURNED_TO_SHOP: { bg: adminPalette.canvas, color: adminPalette.inkMuted, border: adminPalette.borderStrong },
};

export function OrderStatusChip({ status }: { status: OrderStatus }) {
  const tone = STATUS_TONES[status];
  return <Chip
    size="small"
    label={ORDER_STATUS_LABELS[status]}
    sx={{
      bgcolor: tone.bg,
      color: tone.color,
      border: `1px solid ${tone.border}`,
      fontWeight: 600,
    }}
  />;
}
