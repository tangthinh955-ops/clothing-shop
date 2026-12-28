import type {
  OrderMethod,
  PaymentExceptionKind,
  RefundObligationReason,
  RefundObligationStatus,
  RefundStatus,
} from '../../generated/prisma/enums.js';

export type OrderPaymentStatus = 'UNPAID' | 'PARTIALLY_PAID' | 'PAID';

export interface OrderPaymentSummary {
  paymentStatus: OrderPaymentStatus;
  totalVnd: number;
  allocatedVnd: number;
  receivedVnd: number;
  remainingVnd: number;
  refundObligationVnd: number;
  refundedVnd: number;
  openRefundObligationVnd: number;
  hasExceptions: boolean;
}

export interface VietQrView {
  payload: string;
  svgDataUrl: string;
  bankName: string;
  bankBin: string;
  bankAccountNumber: string;
  bankAccountName: string;
  amountVnd: number;
  content: string;
  deadlineAt: string | null;
}

export interface AdminPaymentEntryView {
  id: string;
  method: OrderMethod;
  amountVnd: number;
  allocatedVnd: number;
  receivingAccount: string;
  reference: string;
  normalizedReference: string;
  receivedAt: string;
  confirmedByName: string;
  note: string | null;
  exceptionKind: PaymentExceptionKind;
  createdAt: string;
}

export interface AdminRefundEntryView {
  id: string;
  obligationId: string;
  amountVnd: number;
  status: RefundStatus;
  reference: string | null;
  note: string | null;
  recordedByName: string;
  refundedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface AdminRefundObligationView {
  id: string;
  orderId: string;
  paymentId: string | null;
  reason: RefundObligationReason;
  amountVnd: number;
  status: RefundObligationStatus;
  refundedVnd: number;
  reservedVnd: number;
  remainingVnd: number;
  note: string | null;
  voidedReason: string | null;
  createdByName: string | null;
  createdAt: string;
  updatedAt: string;
  refunds: AdminRefundEntryView[];
}

export interface AdminOrderLedgerView {
  summary: OrderPaymentSummary;
  vietQr: VietQrView | null;
  payments: AdminPaymentEntryView[];
  obligations: AdminRefundObligationView[];
}
