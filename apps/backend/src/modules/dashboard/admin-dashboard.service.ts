import { Inject, Injectable } from '@nestjs/common';
import type { OrderStatus } from '../../generated/prisma/enums.js';
import { PrismaService } from '../prisma/prisma.service.js';
import type { DashboardRange } from './dto/dashboard-query.dto.js';

const VN_OFFSET_MS = 7 * 60 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;
const LOW_STOCK_THRESHOLD = 3;
const LOW_STOCK_LIMIT = 6;
const RECENT_ORDERS_LIMIT = 5;
const IN_PROGRESS_STATUSES: readonly OrderStatus[] = ['PENDING', 'CONFIRMED', 'PACKING', 'SHIPPED'];

function vnDayKey(date: Date): string {
  return new Date(date.getTime() + VN_OFFSET_MS).toISOString().slice(0, 10);
}

function vnStartOfToday(now: Date): Date {
  const shifted = new Date(now.getTime() + VN_OFFSET_MS);
  const utcMidnightOfVnDay = Date.UTC(shifted.getUTCFullYear(), shifted.getUTCMonth(), shifted.getUTCDate());
  return new Date(utcMidnightOfVnDay - VN_OFFSET_MS);
}

@Injectable()
export class AdminDashboardService {
  constructor(@Inject(PrismaService) private readonly db: PrismaService) {}

  async overview(range: DashboardRange) {
    const now = new Date();
    const todayStart = vnStartOfToday(now);
    const seriesDays = range === '7d' ? 7 : 30;
    const seriesStart = new Date(todayStart.getTime() - (seriesDays - 1) * DAY_MS);
    const rangeStart = range === 'all' ? null : seriesStart;

    const [
      deliveredOrders,
      createdRangeOrders,
      seriesOrders,
      pendingOrdersCount,
      packingOrdersCount,
      pendingCancellationRequestsCount,
      failedEmailDeliveriesCount,
      openRefundObligationsCount,
      publishedProductsCount,
      draftProductsCount,
      activeCategoriesCount,
      publishedVariants,
      urgentCancelOrders,
      latestOrders,
    ] = await Promise.all([
      this.db.order.findMany({
        where: {
          status: 'DELIVERED',
          ...(rangeStart ? { OR: [{ deliveredAt: { gte: rangeStart } }, { deliveredAt: null, createdAt: { gte: rangeStart } }] } : {}),
        },
        select: { subtotalVnd: true, shippingFeeVnd: true, totalVnd: true, deliveredAt: true, createdAt: true },
      }),
      this.db.order.findMany({
        ...(rangeStart ? { where: { createdAt: { gte: rangeStart } } } : {}),
        select: { status: true, totalVnd: true },
      }),
      this.db.order.findMany({
        where: {
          OR: [
            { createdAt: { gte: seriesStart } },
            { status: 'DELIVERED', deliveredAt: { gte: seriesStart } },
          ],
        },
        select: { status: true, totalVnd: true, createdAt: true, deliveredAt: true },
      }),
      this.db.order.count({ where: { status: 'PENDING' } }),
      this.db.order.count({ where: { status: 'PACKING' } }),
      this.db.cancellationRequest.count({ where: { status: 'PENDING', order: { status: 'PACKING' } } }),
      this.db.notificationDelivery.count({ where: { status: 'FAILED', nextAttemptAt: null } }),
      this.db.refundObligation.count({ where: { status: { in: ['OPEN', 'PARTIALLY_REFUNDED'] } } }),
      this.db.product.count({ where: { status: 'PUBLISHED' } }),
      this.db.product.count({ where: { status: 'DRAFT' } }),
      this.db.category.count({ where: { active: true } }),
      this.db.variant.findMany({
        where: { active: true, product: { status: 'PUBLISHED' } },
        select: {
          id: true, sku: true, size: true, color: true,
          product: { select: { id: true, name: true } },
          inventory: { select: { onHand: true, reserved: true } },
        },
      }),
      this.db.order.findMany({
        where: { status: 'PACKING', cancellationRequests: { some: { status: 'PENDING' } } },
        select: {
          id: true, code: true, status: true, recipientName: true, totalVnd: true, createdAt: true,
          items: { select: { quantity: true } },
        },
        orderBy: [{ createdAt: 'desc' }, { id: 'asc' }],
        take: RECENT_ORDERS_LIMIT,
      }),
      this.db.order.findMany({
        where: { status: { in: [...IN_PROGRESS_STATUSES] } },
        select: {
          id: true, code: true, status: true, recipientName: true, totalVnd: true, createdAt: true,
          items: { select: { quantity: true } },
          cancellationRequests: { where: { status: 'PENDING' }, select: { id: true }, take: 1 },
        },
        orderBy: [{ createdAt: 'desc' }, { id: 'asc' }],
        take: RECENT_ORDERS_LIMIT,
      }),
    ]);

    const deliveredRevenueVnd = deliveredOrders.reduce((sum, order) => sum + Number(order.totalVnd), 0);
    const deliveredGoodsRevenueVnd = deliveredOrders.reduce((sum, order) => sum + Number(order.subtotalVnd), 0);
    const deliveredShippingFeeVnd = deliveredOrders.reduce((sum, order) => sum + Number(order.shippingFeeVnd), 0);
    const inProgressOrders = createdRangeOrders.filter((order) => IN_PROGRESS_STATUSES.includes(order.status));
    const inProgressValueVnd = inProgressOrders.reduce((sum, order) => sum + Number(order.totalVnd), 0);
    const cancelledOrdersCount = createdRangeOrders.filter((order) => order.status === 'CANCELLED').length;

    const bucketMap = new Map<string, { date: string; deliveredRevenueVnd: number; orderValueVnd: number; ordersCount: number }>();
    for (let offset = seriesDays - 1; offset >= 0; offset -= 1) {
      const date = vnDayKey(new Date(todayStart.getTime() - offset * DAY_MS));
      bucketMap.set(date, { date, deliveredRevenueVnd: 0, orderValueVnd: 0, ordersCount: 0 });
    }
    for (const order of seriesOrders) {
      const amount = Number(order.totalVnd);
      if (order.status === 'DELIVERED') {
        const deliveredBucket = bucketMap.get(vnDayKey(order.deliveredAt ?? order.createdAt));
        if (deliveredBucket) deliveredBucket.deliveredRevenueVnd += amount;
      }
      if (order.status !== 'CANCELLED') {
        const createdBucket = bucketMap.get(vnDayKey(order.createdAt));
        if (createdBucket) {
          createdBucket.orderValueVnd += amount;
          createdBucket.ordersCount += 1;
        }
      }
    }

    const lowStockAll = publishedVariants
      .map((variant) => {
        const onHand = variant.inventory?.onHand ?? 0;
        const reserved = variant.inventory?.reserved ?? 0;
        return {
          variantId: variant.id,
          productId: variant.product.id,
          productName: variant.product.name,
          sku: variant.sku,
          size: variant.size,
          color: variant.color,
          onHand,
          reserved,
          available: onHand - reserved,
        };
      })
      .filter((item) => item.available <= LOW_STOCK_THRESHOLD)
      .sort((a, b) => a.available - b.available || a.sku.localeCompare(b.sku));

    const seenOrderIds = new Set<string>();
    const recentOrders: Array<{
      id: string;
      code: string;
      status: OrderStatus;
      recipientName: string;
      totalVnd: number;
      itemCount: number;
      hasPendingCancellationRequest: boolean;
      createdAt: string;
    }> = [];

    for (const order of urgentCancelOrders) {
      seenOrderIds.add(order.id);
      recentOrders.push({
        id: order.id,
        code: order.code,
        status: order.status,
        recipientName: order.recipientName,
        totalVnd: Number(order.totalVnd),
        itemCount: order.items.reduce((sum, item) => sum + item.quantity, 0),
        hasPendingCancellationRequest: true,
        createdAt: order.createdAt.toISOString(),
      });
    }
    for (const order of latestOrders) {
      if (seenOrderIds.has(order.id) || recentOrders.length >= RECENT_ORDERS_LIMIT) continue;
      seenOrderIds.add(order.id);
      recentOrders.push({
        id: order.id,
        code: order.code,
        status: order.status,
        recipientName: order.recipientName,
        totalVnd: Number(order.totalVnd),
        itemCount: order.items.reduce((sum, item) => sum + item.quantity, 0),
        hasPendingCancellationRequest: order.cancellationRequests.length > 0,
        createdAt: order.createdAt.toISOString(),
      });
    }

    return {
      range,
      generatedAt: now.toISOString(),
      summary: {
        deliveredRevenueVnd,
        deliveredGoodsRevenueVnd,
        deliveredShippingFeeVnd,
        deliveredOrdersCount: deliveredOrders.length,
        inProgressValueVnd,
        inProgressOrdersCount: inProgressOrders.length,
        cancelledOrdersCount,
        totalOrdersCount: createdRangeOrders.length,
      },
      attention: {
        pendingOrdersCount,
        packingOrdersCount,
        pendingCancellationRequestsCount,
        failedEmailDeliveriesCount,
        openRefundObligationsCount,
        lowStockVariantsCount: lowStockAll.length,
        outOfStockVariantsCount: lowStockAll.filter((item) => item.available <= 0).length,
      },
      catalog: {
        publishedProductsCount,
        draftProductsCount,
        activeCategoriesCount,
      },
      revenueSeries: [...bucketMap.values()],
      recentOrders,
      lowStockItems: lowStockAll.slice(0, LOW_STOCK_LIMIT),
    };
  }
}
