import { Inject, Injectable, NotFoundException, Optional } from '@nestjs/common';
import type { Prisma } from '../../generated/prisma/client.js';
import { PaymentsService } from '../payments/payments.service.js';
import type { OrderPaymentSummary, VietQrView } from '../payments/payments.types.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { lookupTokenHash } from './order-command.js';

/**
 * One failure shape for every access failure (m4-contract §5 Xem đơn): unknown code, missing,
 * malformed or foreign token all answer the same 404 — nothing reveals which part was wrong.
 */
export const ORDER_ACCESS_NOT_FOUND = 'Không tìm thấy đơn hàng. Kiểm tra lại mã đơn hoặc đường dẫn đã nhận từ shop.';

export const orderAccessNotFound = (): NotFoundException =>
  new NotFoundException({ code: 'NOT_FOUND', message: ORDER_ACCESS_NOT_FOUND });

/** URL-parameter shape guard only: orders.code is VARCHAR(24) with no pattern CHECK — real codes
 * come from generateOrderCode, but fixture codes with other letters are deliberately accepted, so
 * "plausible" means bounded length with no control characters. PostgreSQL refuses NUL inside text
 * values, so /orders/%00 must answer the uniform 404 before the query, not a database error.
 * The lookup DTO (M4.4.2) reuses this same rule instead of growing a second one. */
export const INVALID_CODE_SHAPE = (value: string): boolean =>
  value.length === 0 || value.length > 24 || /[\u0000-\u001f\u007f]/.test(value);

const ACTOR_LABELS: Record<'ADMIN' | 'GUEST' | 'SYSTEM', string> = {
  ADMIN: 'Cửa hàng', // Staff names stay internal; the guest timeline shows the role only (M4.4.1 scope).
  GUEST: 'Khách đặt hàng',
  SYSTEM: 'Hệ thống',
};

export interface OrderDetailItemView {
  variantId: string; productName: string; sku: string; size: string; color: string;
  unitPriceVnd: number; quantity: number; lineTotalVnd: number;
}

export interface OrderDetailRecipientView {
  name: string; phone: string; email: string | null;
  province: string; district: string; ward: string; addressLine: string; note: string | null;
}

export type CustomerOrderStatus = 'PENDING' | 'CONFIRMED' | 'PACKING' | 'SHIPPED' | 'DELIVERED'
  | 'CANCELLED' | 'DELIVERY_FAILED' | 'RETURNED_TO_SHOP';

export interface OrderDetailView {
  code: string; status: CustomerOrderStatus; method: 'COD' | 'BANK_TRANSFER'; currency: 'VND'; createdAt: string;
  bankDeadlineAt: string | null;
  items: OrderDetailItemView[]; subtotal: number; shippingFee: number; total: number;
  recipient: OrderDetailRecipientView; trackingNumber: string | null; deliveredAt: string | null;
  cancellationRequest: { status: 'PENDING'; reason: string; createdAt: string } | null;
  // The latest refusal, only while it is still the order's current state (M4.5.8): packing, no newer ask.
  cancellationDecision: { status: 'REJECTED'; reason: string; decidedAt: string } | null;
  paymentSummary?: OrderPaymentSummary;
  vietQr?: VietQrView | null;
}

export interface OrderDetailTimelineView {
  fromStatus: CustomerOrderStatus | null; toStatus: CustomerOrderStatus;
  actorLabel: string; reason: string | null; version: number; at: string;
}

export interface OrderDetailResult { order: OrderDetailView; timeline: OrderDetailTimelineView[]; }

/** One canonical select for every guest read: allowlisted columns only, snapshot plus timeline. */
const ORDER_DETAIL_SELECT = {
  id: true, code: true, status: true, method: true, currency: true, createdAt: true, bankDeadlineAt: true,
  recipientName: true, phone: true, email: true, province: true, district: true, ward: true,
  addressLine: true, note: true,
  subtotalVnd: true, shippingFeeVnd: true, totalVnd: true, trackingNumber: true, deliveredAt: true,
  lookupTokenHash: true,
  items: { select: { variantId: true, productName: true, sku: true, size: true, color: true,
    unitPriceVnd: true, quantity: true, lineTotalVnd: true } },
  history: { select: { fromStatus: true, toStatus: true, actorType: true, reason: true, version: true,
    createdAt: true }, orderBy: [{ version: 'asc' }, { createdAt: 'asc' } as const] },
  // The waiting request while there is one, plus the rows needed to find the latest refusal (M4.5.8);
  // decided rows carry no staff data here — only the customer-facing reason and time are projected.
  cancellationRequests: { select: { status: true, reason: true, decisionReason: true, createdAt: true, decidedAt: true },
    orderBy: [{ createdAt: 'asc' }, { id: 'asc' }] },
} satisfies Prisma.OrderSelect;

type OrderDetailRow = Prisma.OrderGetPayload<{ select: typeof ORDER_DETAIL_SELECT }>;

/** Explicit allowlist projection (m4-contract §5): item/recipient/money snapshots from the order
 * row, never product names, stock, settings or the internal identifiers. */
function projectOrderDetail(order: OrderDetailRow): OrderDetailResult {
  const waiting = order.cancellationRequests.findLast((request) => request.status === 'PENDING') ?? null;
  // The refusal is only the order's current state while it still packs and no newer ask replaced it;
  // legacy rows decided before M4.5.8 carry no reason and are left out rather than shown half-answered.
  const refusal = order.cancellationRequests.findLast((request) =>
    request.status === 'REJECTED' && request.decisionReason !== null && request.decidedAt !== null) ?? null;
  return {
    order: {
      code: order.code, status: order.status as CustomerOrderStatus,
      method: order.method as 'COD' | 'BANK_TRANSFER', currency: 'VND',
      createdAt: order.createdAt.toISOString(),
      bankDeadlineAt: order.bankDeadlineAt?.toISOString() ?? null,
      items: order.items.map((item) => ({ variantId: item.variantId, productName: item.productName, sku: item.sku,
        size: item.size, color: item.color, unitPriceVnd: Number(item.unitPriceVnd), quantity: item.quantity,
        lineTotalVnd: Number(item.lineTotalVnd) })),
      subtotal: Number(order.subtotalVnd), shippingFee: Number(order.shippingFeeVnd), total: Number(order.totalVnd),
      recipient: { name: order.recipientName, phone: order.phone, email: order.email, province: order.province,
        district: order.district, ward: order.ward, addressLine: order.addressLine, note: order.note },
      trackingNumber: order.trackingNumber, deliveredAt: order.deliveredAt?.toISOString() ?? null,
      cancellationRequest: waiting ? { status: 'PENDING', reason: waiting.reason, createdAt: waiting.createdAt.toISOString() } : null,
      cancellationDecision: order.status === 'PACKING' && !waiting && refusal
        ? { status: 'REJECTED', reason: refusal.decisionReason!, decidedAt: refusal.decidedAt!.toISOString() }
        : null,
    },
    timeline: order.history.map((row) => ({ fromStatus: row.fromStatus as CustomerOrderStatus | null,
      toStatus: row.toStatus as CustomerOrderStatus, actorLabel: ACTOR_LABELS[row.actorType],
      reason: row.reason, version: row.version, at: row.createdAt.toISOString() })),
  };
}

/**
 * Guest order access (m4-contract §8): the fragment token is verified against the stored SHA-256
 * and the response is the explicit allowlist view. Reading never writes.
 */
@Injectable()
export class OrderAccessService {
  constructor(
    @Inject(PrismaService) private readonly db: PrismaService,
    @Optional() @Inject(PaymentsService) private readonly payments?: PaymentsService,
  ) {}

  async view(code: string, token: string): Promise<OrderDetailResult> {
    if (INVALID_CODE_SHAPE(code)) throw orderAccessNotFound();
    const order = await this.fetch(code, this.db);
    const storedHash = order?.lookupTokenHash;
    if (!order || !storedHash || lookupTokenHash(token) !== storedHash) throw orderAccessNotFound();
    return this.enrich(order, this.db);
  }

  /** The same canonical read for a caller that has already verified access its own way — used by
   * the M4.4.2 lookup inside its verification transaction. Unknown code answers the uniform 404. */
  async snapshot(code: string, tx: Prisma.TransactionClient): Promise<OrderDetailResult> {
    if (INVALID_CODE_SHAPE(code)) throw orderAccessNotFound();
    const order = await this.fetch(code, tx);
    if (!order) throw orderAccessNotFound();
    return this.enrich(order, tx);
  }

  private async enrich(order: OrderDetailRow, client: PrismaService | Prisma.TransactionClient): Promise<OrderDetailResult> {
    const result = projectOrderDetail(order);
    if (!this.payments) return result;
    const paymentSummary = await this.payments.getOrderPaymentSummary(client, order);
    const vietQr = await this.payments.buildVietQrForOrder(client, order, paymentSummary.remainingVnd);
    return {
      ...result,
      order: {
        ...result.order,
        paymentSummary,
        vietQr,
      },
    };
  }

  private fetch(code: string, client: PrismaService | Prisma.TransactionClient) {
    return client.order.findUnique({ where: { code }, select: ORDER_DETAIL_SELECT });
  }
}
