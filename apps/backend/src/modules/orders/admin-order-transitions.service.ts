import { BadRequestException, Inject, Injectable } from '@nestjs/common';
import { conflict } from '../../common/database-errors.js';
import { InventoryOperationsService } from '../inventory/inventory-operations.service.js';
import { PaymentsService } from '../payments/payments.service.js';
import { OrderCancellationRequestsService } from './order-cancellation-requests.service.js';
import { OrderNotificationsService } from './order-notifications.service.js';
import { OrderTransitionRunner, type TransitionRequest, type TransitionRule } from './order-transition-runner.service.js';

const MINUTE_MS = 60000;
// An admin device whose clock runs slightly ahead must not turn a delivery recorded just now into "the future".
const CLOCK_SKEW_MS = 5 * MINUTE_MS;

function refuseDeliveryTime(message: string): never {
  throw new BadRequestException({ code: 'VALIDATION_ERROR', message });
}

const CONFIRM: TransitionRule = {
  from: ['PENDING'],
  to: 'CONFIRMED',
};

const PACK: TransitionRule = {
  from: ['CONFIRMED'],
  to: 'PACKING',
};

const SHIP: TransitionRule = {
  from: ['PACKING'],
  to: 'SHIPPED',
};

// COD stays uncollected here: delivery is not proof of money, which is reconciled in M4.6.4.
const DELIVER: TransitionRule = {
  from: ['SHIPPED'],
  to: 'DELIVERED',
};

// Refund obligations for money already collected arrive with the payment ledger in M4.6.2.
const CANCEL: TransitionRule = {
  from: ['PENDING', 'CONFIRMED', 'PACKING'],
  to: 'CANCELLED',
};

// Recording a failed delivery does not restock yet; stock is only adjusted upon physical return receipt.
const FAIL_DELIVERY: TransitionRule = {
  from: ['SHIPPED'],
  to: 'DELIVERY_FAILED',
};

const RECEIVE_RETURN: TransitionRule = {
  from: ['DELIVERY_FAILED'],
  to: 'RETURNED_TO_SHOP',
};

export interface ReturnReceiptItemInput {
  variantId: string;
  receivedQuantity: number;
  restockableQuantity: number;
}

type AdminCommand = Pick<TransitionRequest, 'orderId' | 'key' | 'expectedVersion' | 'details' | 'reason' | 'effect'>;

/** The admin's steps on an order: what each one requires and what it does beyond changing the status. */
@Injectable()
export class AdminOrderTransitionsService {
  constructor(
    @Inject(OrderTransitionRunner) private readonly runner: OrderTransitionRunner,
    @Inject(InventoryOperationsService) private readonly inventory: InventoryOperationsService,
    @Inject(OrderCancellationRequestsService) private readonly cancellationRequests: OrderCancellationRequestsService,
    @Inject(OrderNotificationsService) private readonly notifications: OrderNotificationsService,
    @Inject(PaymentsService) private readonly payments: PaymentsService,
  ) {}

  async confirm(actorId: string, orderId: string, key: string | undefined, expectedVersion: number) {
    let customerCode: string | null = null;
    const result = await this.apply('confirm', CONFIRM, actorId, { orderId, key, expectedVersion, effect: async (tx, order) => {
      if (order.method === 'BANK_TRANSFER') {
        const nowRows = await tx.$queryRaw<Array<{ now: Date }>>`SELECT now() AS now`;
        const now = nowRows[0]!.now;
        if (order.bankDeadlineAt && order.bankDeadlineAt.getTime() <= now.getTime()) {
          conflict('Đơn chuyển khoản đã quá hạn thanh toán.');
        }
        const allocatedVnd = await this.payments.getAllocatedVndInTx(tx, orderId);
        if (allocatedVnd < Number(order.totalVnd)) {
          conflict('Đơn chuyển khoản chỉ xác nhận được khi đã nhận đủ tiền.');
        }
      }
      if (order.email) {
        await this.notifications.enqueueCustomerEvent(tx, 'order.confirmed.customer', orderId, order.email);
        customerCode = order.code;
      }
    } });
    if (customerCode) void this.notifications.dispatchCustomerEvent(customerCode, 'order.confirmed.customer');
    return result;
  }

  pack(actorId: string, orderId: string, key: string | undefined, expectedVersion: number) {
    return this.apply('pack', PACK, actorId, { orderId, key, expectedVersion });
  }

  async ship(actorId: string, orderId: string, key: string | undefined, expectedVersion: number, trackingNumber: string) {
    let customerCode: string | null = null;
    const result = await this.apply('ship', SHIP, actorId, { orderId, key, expectedVersion, details: [trackingNumber], effect: async (tx, order) => {
      await this.inventory.ship(tx, `order:${orderId}:ship`, await this.runner.linesOf(tx, orderId), { type: 'ADMIN', id: actorId }, `Bàn giao đơn ${order.code}`);
      // Handing over while a customer waits is the shop's refusal: the goods have left.
      await this.cancellationRequests.closePending(tx, orderId, 'REJECTED', actorId);
      if (order.email) {
        await this.notifications.enqueueCustomerEvent(tx, 'order.shipped.customer', orderId, order.email);
        customerCode = order.code;
      }
      return { trackingNumber };
    } });
    if (customerCode) void this.notifications.dispatchCustomerEvent(customerCode, 'order.shipped.customer');
    return result;
  }

  async deliver(actorId: string, orderId: string, key: string | undefined, expectedVersion: number, deliveredAt: string) {
    const at = new Date(deliveredAt);
    let customerCode: string | null = null;
    const result = await this.apply('deliver', DELIVER, actorId, { orderId, key, expectedVersion, details: [at.toISOString()], effect: async (tx, order) => {
      if (at.getTime() > Date.now() + CLOCK_SKEW_MS) refuseDeliveryTime('Thời điểm giao không được ở tương lai.');
      const handover = await tx.orderStatusHistory.findFirst({ where: { orderId, toStatus: 'SHIPPED' }, orderBy: { version: 'desc' }, select: { createdAt: true } });
      // The admin's field has no seconds, so the handover's own minute must still count as after it.
      if (handover && at.getTime() < Math.floor(handover.createdAt.getTime() / MINUTE_MS) * MINUTE_MS) {
        refuseDeliveryTime('Thời điểm giao không được trước lúc bàn giao.');
      }
      if (order.email) {
        await this.notifications.enqueueCustomerEvent(tx, 'order.delivered.customer', orderId, order.email);
        customerCode = order.code;
      }
      return { deliveredAt: at };
    } });
    if (customerCode) void this.notifications.dispatchCustomerEvent(customerCode, 'order.delivered.customer');
    return result;
  }

  async cancel(actorId: string, orderId: string, key: string | undefined, expectedVersion: number, reason: string) {
    let customerCode: string | null = null;
    const result = await this.apply('cancel', CANCEL, actorId, { orderId, key, expectedVersion, details: [reason], reason, effect: async (tx, order) => {
      // The movement carries a fixed reason: what the admin typed belongs to the order, not the stock log.
      await this.inventory.release(tx, `order:${orderId}:release`, await this.runner.linesOf(tx, orderId), { type: 'ADMIN', id: actorId }, `Hủy đơn ${order.code}`);
      await this.cancellationRequests.closePending(tx, orderId, 'APPROVED', actorId);
      await this.payments.createOrderCancellationObligationInTx(tx, orderId, actorId);
      if (order.email) {
        await this.notifications.enqueueCustomerEvent(tx, 'order.cancelled.customer', orderId, order.email);
        customerCode = order.code;
      }
      return { cancelledAt: new Date(), cancelReason: reason };
    } });
    if (customerCode) void this.notifications.dispatchCustomerEvent(customerCode, 'order.cancelled.customer');
    return result;
  }

  failDelivery(actorId: string, orderId: string, key: string | undefined, expectedVersion: number, reason: string) {
    return this.apply('delivery-failure', FAIL_DELIVERY, actorId, { orderId, key, expectedVersion, details: [reason], reason });
  }

  receiveReturn(actorId: string, orderId: string, key: string | undefined, expectedVersion: number, reason: string, items: ReturnReceiptItemInput[]) {
    const sortedItems = [...items]
      .map((item) => ({ variantId: item.variantId, receivedQuantity: item.receivedQuantity, restockableQuantity: item.restockableQuantity }))
      .sort((left, right) => (left.variantId < right.variantId ? -1 : left.variantId > right.variantId ? 1 : 0));
    return this.apply('return-receipt', RECEIVE_RETURN, actorId, {
      orderId,
      key,
      expectedVersion,
      details: [reason, JSON.stringify(sortedItems)],
      reason,
      effect: async (tx, order) => {
        const seen = new Set<string>();
        for (const item of sortedItems) {
          if (seen.has(item.variantId)) {
            throw new BadRequestException({ code: 'VALIDATION_ERROR', message: 'Biến thể bị trùng lặp trong phiếu nhận lại hàng hoàn.' });
          }
          seen.add(item.variantId);
        }
        const orderedLines = await this.runner.linesOf(tx, orderId);
        if (orderedLines.length !== sortedItems.length) {
          throw new BadRequestException({ code: 'VALIDATION_ERROR', message: 'Danh sách biến thể phải khớp đầy đủ với đơn hàng.' });
        }
        const orderedByVariant = new Map(orderedLines.map((line) => [line.variantId, line.quantity]));
        for (const item of sortedItems) {
          const orderedQuantity = orderedByVariant.get(item.variantId);
          if (orderedQuantity === undefined) {
            throw new BadRequestException({ code: 'VALIDATION_ERROR', message: 'Có biến thể không thuộc đơn hàng này.' });
          }
          if (item.receivedQuantity < 0 || item.receivedQuantity > orderedQuantity) {
            throw new BadRequestException({ code: 'VALIDATION_ERROR', message: 'Số lượng thực nhận không được vượt quá số lượng đã đặt.' });
          }
          if (item.restockableQuantity < 0 || item.restockableQuantity > item.receivedQuantity) {
            throw new BadRequestException({ code: 'VALIDATION_ERROR', message: 'Số lượng nhập lại kho không được vượt quá số lượng thực nhận.' });
          }
        }
        const restockLines = sortedItems
          .filter((item) => item.restockableQuantity > 0)
          .map((item) => ({ variantId: item.variantId, quantity: item.restockableQuantity }));
        if (restockLines.length > 0) {
          await this.inventory.restock(
            tx,
            `order:${orderId}:return-restock`,
            restockLines,
            { type: 'ADMIN', id: actorId },
            `Nhận lại hàng hoàn đơn ${order.code}`,
          );
        }
        if (order.method === 'BANK_TRANSFER') {
          const orderItems = await tx.orderItem.findMany({
            where: { orderId },
            select: { variantId: true, unitPriceVnd: true },
          });
          const priceByVariant = new Map(orderItems.map((item) => [item.variantId, Number(item.unitPriceVnd)]));
          const goodsValueVnd = sortedItems.reduce((sum, item) => {
            const unitPrice = priceByVariant.get(item.variantId) ?? 0;
            return sum + unitPrice * item.receivedQuantity;
          }, 0);
          await this.payments.createReturnReceiptObligationInTx(tx, orderId, goodsValueVnd, actorId);
        }
      },
    });
  }

  private apply(action: string, rule: TransitionRule, actorId: string, command: AdminCommand) {
    return this.runner.run({ ...command, rule, scope: `orders.transition:${action}`, identity: `admin:${actorId}`, actor: { type: 'ADMIN', id: actorId } });
  }
}
