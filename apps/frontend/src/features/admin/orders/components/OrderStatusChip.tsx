import type { OrderStatus } from '../../../orders/api/orders.api';
import { ORDER_STATUS_LABELS } from '../../../orders/orderStatusLabels';
import { StatusBadge, type StatusTone } from '../../shared/components/StatusBadge';

const STATUS_TONES: Record<OrderStatus, StatusTone> = {
  PENDING: 'warning',
  CONFIRMED: 'info',
  PACKING: 'primary',
  SHIPPED: 'info',
  DELIVERED: 'success',
  CANCELLED: 'error',
  DELIVERY_FAILED: 'error',
  RETURNED_TO_SHOP: 'neutral',
};

export function OrderStatusChip({ status }: { status: OrderStatus }) {
  return <StatusBadge label={ORDER_STATUS_LABELS[status]} tone={STATUS_TONES[status]} />;
}
