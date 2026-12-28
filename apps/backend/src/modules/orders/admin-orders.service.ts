import { BadRequestException, Inject, Injectable, NotFoundException, Optional } from '@nestjs/common';
import type { Prisma } from '../../generated/prisma/client.js';
import type { ActorType, OrderStatus } from '../../generated/prisma/enums.js';
import { PaymentsService } from '../payments/payments.service.js';
import { PrismaService } from '../prisma/prisma.service.js';
import type { AdminOrdersQuery } from './dto/admin-orders-query.dto.js';
import { normalizeVietnamesePhone } from './order-command.js';

// Guest and system effects have no user row; an admin entry always names its user.
const ACTOR_FALLBACK_NAMES: Record<ActorType, string> = { ADMIN: 'Quản trị viên', GUEST: 'Khách đặt hàng', SYSTEM: 'Hệ thống' };
const DAY_MS = 86_400_000;

function parseVnDate(value: string): Date {
  const [year, month, day] = value.split('-').map(Number);
  const check = new Date(Date.UTC(year!, month! - 1, day!));
  if (check.getUTCFullYear() !== year || check.getUTCMonth() !== month! - 1 || check.getUTCDate() !== day) {
    throw new BadRequestException({ code: 'VALIDATION_ERROR', message: 'Khoảng ngày lọc không hợp lệ.' });
  }
  return new Date(`${value}T00:00:00.000+07:00`);
}

/** Read side of the admin order pages (M4.5.1): no address, email, note or token hash in a list. */
@Injectable()
export class AdminOrdersService {
  constructor(
    @Inject(PrismaService) private readonly db: PrismaService,
    @Optional() @Inject(PaymentsService) private readonly payments?: PaymentsService,
  ) {}

  async list(query: AdminOrdersQuery) {
    const where = this.filter(query);
    const [orders, total, groupedStatuses, pendingCancelRequests] = await Promise.all([
      this.db.order.findMany({
        where,
        select: { id: true, code: true, status: true, source: true, method: true, totalVnd: true, recipientName: true,
          phone: true, createdAt: true, items: { select: { quantity: true } },
          cancellationRequests: { where: { status: 'PENDING' }, select: { id: true }, take: 1 } },
        orderBy: [{ createdAt: 'desc' }, { id: 'asc' }],
        skip: (query.page - 1) * query.pageSize,
        take: query.pageSize,
      }),
      this.db.order.count({ where }),
      this.db.order.groupBy({ by: ['status'], _count: { _all: true } }),
      this.db.cancellationRequest.count({ where: { status: 'PENDING', order: { status: 'PACKING' } } }),
    ]);
    const counts: Record<OrderStatus, number> = {
      PENDING: 0,
      CONFIRMED: 0,
      PACKING: 0,
      SHIPPED: 0,
      DELIVERED: 0,
      CANCELLED: 0,
      DELIVERY_FAILED: 0,
      RETURNED_TO_SHOP: 0,
    };
    let all = 0;
    for (const row of groupedStatuses) {
      counts[row.status] = row._count._all;
      all += row._count._all;
    }
    return {
      items: orders.map(({ items, totalVnd, cancellationRequests, ...order }) => ({
        ...order,
        totalVnd: Number(totalVnd),
        itemCount: items.reduce((sum, item) => sum + item.quantity, 0),
        hasPendingCancellationRequest: cancellationRequests.length > 0,
      })),
      total,
      page: query.page,
      pageSize: query.pageSize,
      statusCounts: {
        all,
        ...counts,
        pendingCancelRequests,
      },
    };
  }

  /** The whole snapshot an admin works from; only the guest lookup-token hash stays out. */
  async detail(id: string) {
    const order = await this.db.order.findUnique({
      where: { id },
      select: {
        id: true, code: true, status: true, source: true, method: true, currency: true, version: true, createdAt: true,
        recipientName: true, phone: true, email: true, province: true, district: true, ward: true, addressLine: true, note: true,
        subtotalVnd: true, shippingFeeVnd: true, totalVnd: true, bankDeadlineAt: true, trackingNumber: true,
        deliveredAt: true, cancelledAt: true, cancelReason: true,
        items: { select: { variantId: true, productName: true, sku: true, size: true, color: true, unitPriceVnd: true,
          quantity: true, lineTotalVnd: true, variant: { select: { productId: true } } }, orderBy: { sku: 'asc' } },
        history: { select: { id: true, fromStatus: true, toStatus: true, actorType: true, reason: true, version: true, createdAt: true,
          actor: { select: { name: true } } }, orderBy: [{ createdAt: 'asc' }, { version: 'asc' }] },
        notes: { select: { id: true, body: true, createdAt: true, author: { select: { name: true } } },
          orderBy: [{ createdAt: 'asc' }, { id: 'asc' }] },
        cancellationRequests: { select: { id: true, status: true, reason: true, createdAt: true, decidedAt: true,
          decisionReason: true, decidedById: true, decidedBy: { select: { id: true, name: true } } },
          orderBy: [{ createdAt: 'asc' }, { id: 'asc' }] },
      },
    });
    if (!order) throw new NotFoundException({ code: 'NOT_FOUND', message: 'Không tìm thấy đơn hàng.' });
    const productIds = [...new Set(order.items.map((item) => item.variant?.productId).filter((pid): pid is string => Boolean(pid)))];
    const coverAssetByProductId = new Map<string, string>();
    if (productIds.length > 0) {
      const images = await this.db.productImage.findMany({
        where: { productId: { in: productIds } },
        orderBy: [{ productId: 'asc' }, { position: 'asc' }],
        select: { productId: true, assetId: true },
      });
      for (const image of images) {
        if (!coverAssetByProductId.has(image.productId)) {
          coverAssetByProductId.set(image.productId, image.assetId);
        }
      }
    }
    const paymentSummary = this.payments ? await this.payments.getOrderPaymentSummary(this.db, order) : undefined;
    const vietQr = this.payments && paymentSummary
      ? await this.payments.buildVietQrForOrder(this.db, order, paymentSummary.remainingVnd)
      : null;
    const { recipientName, phone, email, province, district, ward, addressLine, note, subtotalVnd, shippingFeeVnd, totalVnd,
      items, history, notes, cancellationRequests, ...rest } = order;
    return {
      ...rest,
      recipient: { name: recipientName, phone, email },
      address: { province, district, ward, addressLine },
      customerNote: note,
      subtotalVnd: Number(subtotalVnd),
      shippingFeeVnd: Number(shippingFeeVnd),
      totalVnd: Number(totalVnd),
      paymentSummary,
      vietQr,
      items: items.map(({ variant, ...item }) => {
        const assetId = variant?.productId ? coverAssetByProductId.get(variant.productId) : undefined;
        return {
          ...item,
          unitPriceVnd: Number(item.unitPriceVnd),
          lineTotalVnd: Number(item.lineTotalVnd),
          thumbnailUrl: assetId ? `/api/v1/admin/uploads/images/${assetId}` : null,
        };
      }),
      history: history.map(({ actor, actorType, ...entry }) => ({ ...entry, actorName: actor?.name ?? ACTOR_FALLBACK_NAMES[actorType] })),
      notes: notes.map(({ author, ...entry }) => ({ ...entry, authorName: author.name })),
      // Only the admin sees who decided a cancellation request; the customer view never carries this.
      cancellationRequests: cancellationRequests.map(({ decidedBy, ...request }) => ({
        ...request, decidedByName: decidedBy?.name ?? null })),
    };
  }

  private filter({ status, q, from, to, hasCancelRequest }: AdminOrdersQuery): Prisma.OrderWhereInput {
    const fromDate = from ? parseVnDate(from) : undefined;
    const toStartDate = to ? parseVnDate(to) : undefined;
    if (fromDate && toStartDate && fromDate.getTime() > toStartDate.getTime()) {
      throw new BadRequestException({ code: 'VALIDATION_ERROR', message: 'Khoảng ngày lọc không hợp lệ.' });
    }
    const toDate = toStartDate ? new Date(toStartDate.getTime() + DAY_MS) : undefined;
    return {
      ...(status ? { status } : {}),
      ...(fromDate || toDate ? { createdAt: { ...(fromDate ? { gte: fromDate } : {}), ...(toDate ? { lt: toDate } : {}) } } : {}),
      ...(hasCancelRequest === true
        ? { AND: [{ status: 'PACKING' }, { cancellationRequests: { some: { status: 'PENDING' } } }] }
        : {}),
      ...(q ? { OR: [
        { code: { contains: q, mode: 'insensitive' } },
        { recipientName: { contains: q, mode: 'insensitive' } },
        // Phones are stored normalized, so "+84 901 000 002" must search as "0901000002".
        { phone: { contains: normalizeVietnamesePhone(q) ?? q } },
      ] } : {}),
    };
  }
}
