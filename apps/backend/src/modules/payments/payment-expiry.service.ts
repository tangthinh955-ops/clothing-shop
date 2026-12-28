import { Inject, Injectable, Logger, type OnModuleDestroy, type OnModuleInit } from '@nestjs/common';
import { APP_CONFIG, type AppConfig } from '../../config/environment.js';
import { InventoryOperationsService } from '../inventory/inventory-operations.service.js';
import { OrderNotificationsService } from '../orders/order-notifications.service.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { PaymentsService } from './payments.service.js';

const SWEEP_INTERVAL_MS = 60_000;

@Injectable()
export class PaymentExpiryService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(PaymentExpiryService.name);
  private timer: NodeJS.Timeout | null = null;
  private running = false;

  constructor(
    @Inject(PrismaService) private readonly db: PrismaService,
    @Inject(InventoryOperationsService) private readonly inventory: InventoryOperationsService,
    @Inject(PaymentsService) private readonly payments: PaymentsService,
    @Inject(OrderNotificationsService) private readonly notifications: OrderNotificationsService,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
  ) {}

  onModuleInit(): void {
    if (this.config.nodeEnv === 'test') return;
    void this.safeSweep();
    this.timer = setInterval(() => {
      void this.safeSweep();
    }, SWEEP_INTERVAL_MS);
    this.timer.unref?.();
  }

  onModuleDestroy(): void {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
  }

  private async safeSweep(): Promise<void> {
    if (this.running) return;
    this.running = true;
    try {
      const count = await this.expireOverdueBankOrders(50);
      if (count > 0) {
        this.logger.log(`Expired ${count} overdue bank transfer order(s).`);
      }
    } catch (error) {
      this.logger.warn(`Failed to expire overdue bank orders: ${error instanceof Error ? error.message : 'unknown'}`);
    } finally {
      this.running = false;
    }
  }

  async expireOverdueBankOrders(limit = 50): Promise<number> {
    const nowRows = await this.db.$queryRaw<Array<{ now: Date }>>`SELECT now() AS now`;
    const now = nowRows[0]!.now;

    const candidates = await this.db.order.findMany({
      where: {
        method: 'BANK_TRANSFER',
        status: 'PENDING',
        bankDeadlineAt: { lte: now },
      },
      orderBy: { bankDeadlineAt: 'asc' },
      take: limit,
      select: { id: true },
    });

    let expiredCount = 0;

    for (const candidate of candidates) {
      let customerEmailCode: string | null = null;
      const didExpire = await this.db.$transaction(async (tx) => {
        const locked = await tx.$queryRaw<Array<{ id: string }>>`
          SELECT "id" FROM "orders" WHERE "id" = ${candidate.id}::uuid FOR UPDATE SKIP LOCKED`;
        if (locked.length === 0) return false;

        const txNowRows = await tx.$queryRaw<Array<{ now: Date }>>`SELECT now() AS now`;
        const txNow = txNowRows[0]!.now;

        const order = await tx.order.findUnique({
          where: { id: candidate.id },
          select: {
            id: true,
            code: true,
            email: true,
            method: true,
            status: true,
            totalVnd: true,
            bankDeadlineAt: true,
            version: true,
            items: { select: { variantId: true, quantity: true } },
          },
        });
        if (
          !order ||
          order.method !== 'BANK_TRANSFER' ||
          order.status !== 'PENDING' ||
          !order.bankDeadlineAt ||
          order.bankDeadlineAt.getTime() > txNow.getTime()
        ) {
          return false;
        }

        const allocatedVnd = await this.payments.getAllocatedVndInTx(tx, order.id);
        if (allocatedVnd >= Number(order.totalVnd)) {
          return false;
        }

        const nextVersion = order.version + 1;
        await tx.order.update({
          where: { id: order.id },
          data: {
            status: 'CANCELLED',
            cancelledAt: txNow,
            cancelReason: 'PAYMENT_EXPIRED',
            version: nextVersion,
          },
        });

        await tx.orderStatusHistory.create({
          data: {
            orderId: order.id,
            fromStatus: 'PENDING',
            toStatus: 'CANCELLED',
            actorType: 'SYSTEM',
            actorId: null,
            reason: 'PAYMENT_EXPIRED',
            version: nextVersion,
          },
        });

        await this.inventory.release(
          tx,
          `order:${order.id}:release`,
          order.items.map((item) => ({ variantId: item.variantId, quantity: item.quantity })),
          { type: 'SYSTEM' },
          `Hết hạn chuyển khoản đơn ${order.code}`,
        );

        await this.payments.createOrderCancellationObligationInTx(tx, order.id, null);

        if (order.email) {
          await this.notifications.enqueueCustomerEvent(tx, 'order.cancelled.customer', order.id, order.email);
          customerEmailCode = order.code;
        }

        return true;
      });

      if (didExpire) {
        expiredCount += 1;
        if (customerEmailCode) {
          void this.notifications.dispatchCustomerEvent(customerEmailCode, 'order.cancelled.customer');
        }
      }
    }

    return expiredCount;
  }
}
