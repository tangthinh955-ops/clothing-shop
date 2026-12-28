import { request } from '../../../../shared/api/client';
import type { OrderStatus, PaymentSummaryView, VietQrView } from '../../../orders/api/orders.api';

export interface AdminOrderRow {
  id: string;
  code: string;
  status: OrderStatus;
  source: 'WEB' | 'INSTAGRAM';
  method: 'COD' | 'BANK_TRANSFER';
  totalVnd: number;
  recipientName: string;
  phone: string;
  itemCount: number;
  createdAt: string;
  hasPendingCancellationRequest: boolean;
}

export interface AdminOrderList {
  items: AdminOrderRow[];
  total: number;
  page: number;
  pageSize: number;
  statusCounts?: Record<OrderStatus, number> & { all: number; pendingCancelRequests: number };
}

export interface AdminOrderFilters {
  status: string;
  q: string;
  page: number;
  from?: string;
  to?: string;
  hasCancelRequest?: boolean;
}

export interface AdminOrderItem {
  variantId: string;
  productName: string;
  sku: string;
  size: string;
  color: string;
  unitPriceVnd: number;
  quantity: number;
  lineTotalVnd: number;
  thumbnailUrl?: string | null;
}

export interface AdminOrderHistoryEntry {
  id: string;
  fromStatus: OrderStatus | null;
  toStatus: OrderStatus;
  actorName: string;
  reason: string | null;
  version: number;
  createdAt: string;
}

export interface AdminOrderNote {
  id: string;
  body: string;
  authorName: string;
  createdAt: string;
}

export interface AdminCancellationRequest {
  id: string;
  status: 'PENDING' | 'APPROVED' | 'REJECTED';
  reason: string;
  createdAt: string;
  decidedAt: string | null;
  // M4.5.8: the shop's refusal carries its reason and decider; staff identity stays admin-only.
  decisionReason: string | null;
  decidedById: string | null;
  decidedByName: string | null;
}

export interface AdminOrderDetail {
  id: string;
  code: string;
  status: OrderStatus;
  source: AdminOrderRow['source'];
  method: AdminOrderRow['method'];
  currency: string;
  version: number;
  createdAt: string;
  bankDeadlineAt: string | null;
  trackingNumber: string | null;
  deliveredAt: string | null;
  cancelledAt: string | null;
  cancelReason: string | null;
  recipient: { name: string; phone: string; email: string | null };
  address: { province: string; district: string; ward: string; addressLine: string };
  customerNote: string | null;
  subtotalVnd: number;
  shippingFeeVnd: number;
  totalVnd: number;
  items: AdminOrderItem[];
  history: AdminOrderHistoryEntry[];
  notes: AdminOrderNote[];
  cancellationRequests: AdminCancellationRequest[];
  paymentSummary?: PaymentSummaryView;
  vietQr?: VietQrView | null;
}

export interface AdminOrderTransition {
  id: string;
  code: string;
  status: OrderStatus;
  version: number;
}

export interface ReturnReceiptItemInput {
  variantId: string;
  receivedQuantity: number;
  restockableQuantity: number;
}

// M4.5.8: refusing a request never moves the status, so the answer names the request and the
// order's new version instead of a transition view.
export interface AdminCancellationDecision {
  requestId: string;
  decision: 'REJECTED';
  decidedAt: string;
  order: { id: string; code: string; status: OrderStatus; version: number };
}

export interface AdminInstagramOrderInput {
  method: 'COD' | 'BANK_TRANSFER';
  items: Array<{ variantId: string; quantity: number }>;
  contact: { name: string; phone: string; email?: string };
  address: { province: string; district?: string; ward: string; addressLine: string };
  note?: string;
  internalNote?: string;
}

export interface AdminInstagramOrderCreated {
  id: string;
  code: string;
  status: 'PENDING';
  source: 'INSTAGRAM';
  method: 'COD' | 'BANK_TRANSFER';
  subtotalVnd: number;
  shippingFeeVnd: number;
  totalVnd: number;
  lookupToken?: string;
  vietQr?: VietQrView | null;
}

export const ADMIN_ORDERS_PAGE_SIZE = 20;
export const adminOrdersKey = ['admin-orders'] as const;
export const adminOrderDetailKey = (orderId: string) => [...adminOrdersKey, 'detail', orderId] as const;

export const adminOrdersApi = {
  // GET /api/v1/admin/orders — ADMIN only; newest first, filtered by delivery status and code/phone/name.
  list({ status, q, page, from, to, hasCancelRequest }: AdminOrderFilters) {
    const search = new URLSearchParams();
    if (status) search.set('status', status);
    if (q) search.set('q', q);
    if (from) search.set('from', from);
    if (to) search.set('to', to);
    if (hasCancelRequest) search.set('hasCancelRequest', 'true');
    search.set('page', String(page));
    search.set('pageSize', String(ADMIN_ORDERS_PAGE_SIZE));
    return request<AdminOrderList>(`/admin/orders?${search.toString()}`);
  },
  // GET /api/v1/admin/orders/:id — snapshot, status history and internal notes of one order.
  detail(id: string) {
    return request<AdminOrderDetail>(`/admin/orders/${encodeURIComponent(id)}`);
  },
  // POST /api/v1/admin/orders/:id/confirm — PENDING to CONFIRMED; a stale version or wrong status answers 409.
  confirm(id: string, expectedVersion: number, idempotencyKey: string) {
    return request<AdminOrderTransition>(`/admin/orders/${encodeURIComponent(id)}/confirm`,
      { method: 'POST', body: { expectedVersion }, idempotencyKey });
  },
  // POST /api/v1/admin/orders/:id/pack — CONFIRMED to PACKING; stock and money do not change.
  pack(id: string, expectedVersion: number, idempotencyKey: string) {
    return request<AdminOrderTransition>(`/admin/orders/${encodeURIComponent(id)}/pack`,
      { method: 'POST', body: { expectedVersion }, idempotencyKey });
  },
  // POST /api/v1/admin/orders/:id/ship — PACKING to SHIPPED; takes the goods out of stock once; the customer sees the number.
  ship(id: string, expectedVersion: number, trackingNumber: string, idempotencyKey: string) {
    return request<AdminOrderTransition>(`/admin/orders/${encodeURIComponent(id)}/ship`,
      { method: 'POST', body: { expectedVersion, trackingNumber }, idempotencyKey });
  },
  // POST /api/v1/admin/orders/:id/deliver — SHIPPED to DELIVERED at the real delivery time; stock and money do not change.
  deliver(id: string, expectedVersion: number, deliveredAt: string, idempotencyKey: string) {
    return request<AdminOrderTransition>(`/admin/orders/${encodeURIComponent(id)}/deliver`,
      { method: 'POST', body: { expectedVersion, deliveredAt }, idempotencyKey });
  },
  // POST /api/v1/admin/orders/:id/delivery-failure — SHIPPED to DELIVERY_FAILED; stock does not change yet.
  failDelivery(id: string, expectedVersion: number, reason: string, idempotencyKey: string) {
    return request<AdminOrderTransition>(`/admin/orders/${encodeURIComponent(id)}/delivery-failure`,
      { method: 'POST', body: { expectedVersion, reason }, idempotencyKey });
  },
  // POST /api/v1/admin/orders/:id/return-receipt — DELIVERY_FAILED to RETURNED_TO_SHOP; restocks verified return items once.
  receiveReturn(id: string, expectedVersion: number, reason: string, items: ReturnReceiptItemInput[], idempotencyKey: string) {
    return request<AdminOrderTransition>(`/admin/orders/${encodeURIComponent(id)}/return-receipt`,
      { method: 'POST', body: { expectedVersion, reason, items }, idempotencyKey });
  },
  // POST /api/v1/admin/orders/:id/cancel — before handover only; releases held stock once; the customer sees the reason.
  cancel(id: string, expectedVersion: number, reason: string, idempotencyKey: string) {
    return request<AdminOrderTransition>(`/admin/orders/${encodeURIComponent(id)}/cancel`,
      { method: 'POST', body: { expectedVersion, reason }, idempotencyKey });
  },
  // POST /api/v1/admin/orders/:id/cancellation-decisions — refuse the waiting request: the order stays
  // PACKING, the customer reads the reason, and a stale version or decided request answers 409.
  rejectCancellationRequest(id: string, requestId: string, expectedVersion: number, reason: string, idempotencyKey: string) {
    return request<AdminCancellationDecision>(`/admin/orders/${encodeURIComponent(id)}/cancellation-decisions`,
      { method: 'POST', body: { requestId, expectedVersion, decision: 'REJECTED', reason }, idempotencyKey });
  },
  // POST /api/v1/admin/orders/:id/notes — append-only internal note; the key makes a resend safe.
  addNote(id: string, body: string, idempotencyKey: string) {
    return request<AdminOrderNote>(`/admin/orders/${encodeURIComponent(id)}/notes`, { method: 'POST', body: { body }, idempotencyKey });
  },
  // POST /api/v1/admin/orders/instagram — create an Instagram COD order and reserve stock once.
  createInstagramOrder(input: AdminInstagramOrderInput, idempotencyKey: string) {
    return request<AdminInstagramOrderCreated>('/admin/orders/instagram', {
      method: 'POST',
      body: input,
      idempotencyKey,
    });
  },
};
