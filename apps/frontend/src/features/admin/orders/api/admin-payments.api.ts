import { request } from '../../../../shared/api/client';
import type { PaymentSummaryView } from '../../../orders/api/orders.api';

export type PaymentSummary = PaymentSummaryView;

export type PaymentExceptionKind =
  | 'NONE'
  | 'OVERPAYMENT'
  | 'LATE_PAYMENT'
  | 'PAYMENT_AFTER_CANCELLATION';

export type RefundStatus = 'PENDING' | 'PROCESSING' | 'SUCCEEDED' | 'FAILED';

export type RefundObligationReason =
  | 'ORDER_CANCELLED'
  | 'OVERPAYMENT'
  | 'LATE_PAYMENT'
  | 'PAYMENT_AFTER_CANCELLATION'
  | 'RETURN_RECEIPT';

export type RefundObligationStatus = 'OPEN' | 'PARTIALLY_REFUNDED' | 'FULFILLED' | 'VOIDED';

export interface AdminPaymentRow {
  id: string;
  method: 'COD' | 'BANK_TRANSFER';
  amountVnd: number;
  receivingAccount: string;
  reference: string;
  receivedAt: string;
  note: string | null;
  exceptionKind: PaymentExceptionKind;
  confirmedByName: string;
  createdAt: string;
}

export interface AdminRefundRow {
  id: string;
  obligationId: string;
  amountVnd: number;
  status: RefundStatus;
  reference: string | null;
  note: string | null;
  refundedAt: string | null;
  recordedByName: string;
  createdAt: string;
}

export interface AdminRefundObligationRow {
  id: string;
  reason: RefundObligationReason;
  amountVnd: number;
  status: RefundObligationStatus;
  note: string | null;
  voidedReason: string | null;
  createdAt: string;
  refunds: AdminRefundRow[];
}

export interface AdminOrderPaymentsLedger {
  summary: PaymentSummary;
  payments: AdminPaymentRow[];
  obligations: AdminRefundObligationRow[];
}

export interface RecordPaymentInput {
  amountVnd: number;
  reference: string;
  receivedAt?: string;
  note?: string;
}

export interface CreateRefundInput {
  obligationId: string;
  amountVnd: number;
  reference?: string;
  note?: string;
}

export interface UpdateRefundStatusInput {
  status: 'PROCESSING' | 'SUCCEEDED' | 'FAILED';
  reference?: string;
  note?: string;
}

export interface VoidObligationInput {
  reason: string;
}

export const adminOrderPaymentsKey = (orderId: string) => ['admin-orders', 'payments', orderId] as const;

export const adminPaymentsApi = {
  getLedger(orderId: string) {
    return request<AdminOrderPaymentsLedger>(`/admin/orders/${encodeURIComponent(orderId)}/payments`);
  },
  recordPayment(orderId: string, body: RecordPaymentInput) {
    return request<AdminOrderPaymentsLedger>(`/admin/orders/${encodeURIComponent(orderId)}/payments`, {
      method: 'POST',
      body,
    });
  },
  createRefund(body: CreateRefundInput) {
    return request<AdminOrderPaymentsLedger>('/admin/refunds', {
      method: 'POST',
      body,
    });
  },
  updateRefundStatus(refundId: string, body: UpdateRefundStatusInput) {
    return request<AdminOrderPaymentsLedger>(`/admin/refunds/${encodeURIComponent(refundId)}/status`, {
      method: 'PATCH',
      body,
    });
  },
  voidObligation(obligationId: string, body: VoidObligationInput) {
    return request<AdminOrderPaymentsLedger>(`/admin/refund-obligations/${encodeURIComponent(obligationId)}/void`, {
      method: 'POST',
      body,
    });
  },
};
