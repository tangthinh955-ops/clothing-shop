import { BadRequestException, ConflictException, Inject, Injectable, NotFoundException } from '@nestjs/common';
import type { Prisma } from '../../generated/prisma/client.js';
import type {
  OrderMethod,
  OrderStatus,
  PaymentExceptionKind,
  RefundObligationStatus,
  RefundStatus,
} from '../../generated/prisma/enums.js';
import { databaseError } from '../../common/database-errors.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { SettingsService } from '../settings/settings.service.js';
import type { CreateRefundDto, RecordPaymentDto, UpdateRefundStatusDto } from './dto/payments.dto.js';
import type {
  AdminOrderLedgerView,
  OrderPaymentStatus,
  OrderPaymentSummary,
  VietQrView,
} from './payments.types.js';
import { buildVietQrPayload, generateVietQrSvgDataUrl } from './vietqr.util.js';

type DbClient = PrismaService | Prisma.TransactionClient;

export interface OrderPaymentTarget {
  id: string;
  code: string;
  method: OrderMethod;
  status: OrderStatus;
  totalVnd: Prisma.Decimal | number;
  bankDeadlineAt: Date | null;
}

export function normalizePaymentReference(reference: string): string {
  return reference.trim().toUpperCase().replace(/\s+/g, ' ');
}

function isDuplicateRefError(error: unknown): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    'code' in error &&
    (error as { code?: string }).code === 'P2002' &&
    JSON.stringify((error as { meta?: { target?: unknown } }).meta ?? {}).includes('receivingAccount')
  );
}

const ALLOWED_REFUND_TRANSITIONS: Record<RefundStatus, readonly RefundStatus[]> = {
  PENDING: ['PROCESSING'],
  PROCESSING: ['SUCCEEDED', 'FAILED'],
  SUCCEEDED: [],
  FAILED: [],
};

@Injectable()
export class PaymentsService {
  constructor(
    @Inject(PrismaService) private readonly db: PrismaService,
    @Inject(SettingsService) private readonly settings: SettingsService,
  ) {}

  async getOrderPaymentSummary(client: DbClient, order: Pick<OrderPaymentTarget, 'id' | 'totalVnd'>): Promise<OrderPaymentSummary> {
    const totalVnd = Number(order.totalVnd);
    const [allocAgg, receivedAgg, obligations, exceptionCount] = await Promise.all([
      client.paymentAllocation.aggregate({
        where: { orderId: order.id },
        _sum: { amountVnd: true },
      }),
      client.payment.aggregate({
        where: { orderId: order.id },
        _sum: { amountVnd: true },
      }),
      client.refundObligation.findMany({
        where: { orderId: order.id, status: { not: 'VOIDED' } },
        select: {
          amountVnd: true,
          refunds: {
            where: { status: 'SUCCEEDED' },
            select: { amountVnd: true },
          },
        },
      }),
      client.payment.count({
        where: { orderId: order.id, exceptionKind: { not: 'NONE' } },
      }),
    ]);

    const allocatedVnd = Number(allocAgg._sum.amountVnd ?? 0);
    const receivedVnd = Number(receivedAgg._sum.amountVnd ?? 0);
    const remainingVnd = Math.max(0, totalVnd - allocatedVnd);

    let refundObligationVnd = 0;
    let refundedVnd = 0;
    let openRefundObligationVnd = 0;

    for (const ob of obligations) {
      const obAmount = Number(ob.amountVnd);
      const obSucceeded = ob.refunds.reduce((sum, r) => sum + Number(r.amountVnd), 0);
      refundObligationVnd += obAmount;
      refundedVnd += obSucceeded;
      openRefundObligationVnd += Math.max(0, obAmount - obSucceeded);
    }

    const paymentStatus: OrderPaymentStatus =
      allocatedVnd <= 0 ? 'UNPAID' : allocatedVnd >= totalVnd ? 'PAID' : 'PARTIALLY_PAID';

    return {
      paymentStatus,
      totalVnd,
      allocatedVnd,
      receivedVnd,
      remainingVnd,
      refundObligationVnd,
      refundedVnd,
      openRefundObligationVnd,
      hasExceptions: exceptionCount > 0 || openRefundObligationVnd > 0,
    };
  }

  async getAllocatedVndInTx(tx: Prisma.TransactionClient, orderId: string): Promise<number> {
    const agg = await tx.paymentAllocation.aggregate({
      where: { orderId },
      _sum: { amountVnd: true },
    });
    return Number(agg._sum.amountVnd ?? 0);
  }

  async buildVietQrForOrder(
    client: DbClient,
    order: OrderPaymentTarget,
    remainingVnd: number,
    now: Date = new Date(),
  ): Promise<VietQrView | null> {
    if (order.method !== 'BANK_TRANSFER' || order.status !== 'PENDING' || remainingVnd <= 0) {
      return null;
    }
    if (order.bankDeadlineAt && order.bankDeadlineAt.getTime() <= now.getTime()) {
      return null;
    }
    const shopSettings = await client.shopSettings.findUnique({ where: { id: 'default' } });
    if (
      !shopSettings?.bankName ||
      !shopSettings.bankBin ||
      !shopSettings.bankAccountNumber ||
      !shopSettings.bankAccountName
    ) {
      return null;
    }
    const payload = buildVietQrPayload({
      bankBin: shopSettings.bankBin,
      bankAccountNumber: shopSettings.bankAccountNumber,
      amountVnd: remainingVnd,
      content: order.code,
    });
    const svgDataUrl = await generateVietQrSvgDataUrl(payload);
    return {
      payload,
      svgDataUrl,
      bankName: shopSettings.bankName,
      bankBin: shopSettings.bankBin,
      bankAccountNumber: shopSettings.bankAccountNumber,
      bankAccountName: shopSettings.bankAccountName,
      amountVnd: remainingVnd,
      content: order.code,
      deadlineAt: order.bankDeadlineAt ? order.bankDeadlineAt.toISOString() : null,
    };
  }

  async getAdminOrderLedger(orderId: string): Promise<AdminOrderLedgerView> {
    const order = await this.db.order.findUnique({
      where: { id: orderId },
      select: { id: true, code: true, method: true, status: true, totalVnd: true, bankDeadlineAt: true },
    });
    if (!order) {
      throw new NotFoundException({ code: 'NOT_FOUND', message: 'Không tìm thấy đơn hàng.' });
    }

    const [summary, payments, obligations] = await Promise.all([
      this.getOrderPaymentSummary(this.db, order),
      this.db.payment.findMany({
        where: { orderId },
        orderBy: [{ receivedAt: 'asc' }, { createdAt: 'asc' }],
        include: {
          confirmedBy: { select: { name: true } },
          allocations: { where: { orderId }, select: { amountVnd: true } },
        },
      }),
      this.db.refundObligation.findMany({
        where: { orderId },
        orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
        include: {
          createdBy: { select: { name: true } },
          refunds: {
            orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
            include: { recordedBy: { select: { name: true } } },
          },
        },
      }),
    ]);

    const vietQr = await this.buildVietQrForOrder(this.db, order, summary.remainingVnd);

    return {
      summary,
      vietQr,
      payments: payments.map((p) => ({
        id: p.id,
        method: p.method,
        amountVnd: Number(p.amountVnd),
        allocatedVnd: p.allocations.reduce((sum, a) => sum + Number(a.amountVnd), 0),
        receivingAccount: p.receivingAccount,
        reference: p.reference,
        normalizedReference: p.normalizedReference,
        receivedAt: p.receivedAt.toISOString(),
        confirmedByName: p.confirmedBy.name,
        note: p.note,
        exceptionKind: p.exceptionKind,
        createdAt: p.createdAt.toISOString(),
      })),
      obligations: obligations.map((ob) => {
        const obAmount = Number(ob.amountVnd);
        const refundedVnd = ob.refunds
          .filter((r) => r.status === 'SUCCEEDED')
          .reduce((sum, r) => sum + Number(r.amountVnd), 0);
        const reservedVnd = ob.refunds
          .filter((r) => r.status === 'PENDING' || r.status === 'PROCESSING')
          .reduce((sum, r) => sum + Number(r.amountVnd), 0);
        return {
          id: ob.id,
          orderId: ob.orderId,
          paymentId: ob.paymentId,
          reason: ob.reason,
          amountVnd: obAmount,
          status: ob.status,
          refundedVnd,
          reservedVnd,
          remainingVnd: ob.status === 'VOIDED' ? 0 : Math.max(0, obAmount - refundedVnd - reservedVnd),
          note: ob.note,
          voidedReason: ob.voidedReason,
          createdByName: ob.createdBy?.name ?? null,
          createdAt: ob.createdAt.toISOString(),
          updatedAt: ob.updatedAt.toISOString(),
          refunds: ob.refunds.map((r) => ({
            id: r.id,
            obligationId: r.obligationId,
            amountVnd: Number(r.amountVnd),
            status: r.status,
            reference: r.reference,
            note: r.note,
            recordedByName: r.recordedBy.name,
            refundedAt: r.refundedAt ? r.refundedAt.toISOString() : null,
            createdAt: r.createdAt.toISOString(),
            updatedAt: r.updatedAt.toISOString(),
          })),
        };
      }),
    };
  }

  async recordPayment(actorId: string, orderId: string, dto: RecordPaymentDto): Promise<AdminOrderLedgerView> {
    const normalizedReference = normalizePaymentReference(dto.reference);
    if (!normalizedReference) {
      throw new BadRequestException({ code: 'VALIDATION_ERROR', message: 'Mã giao dịch không hợp lệ.' });
    }
    const trimmedNote = dto.note?.trim() ?? '';
    const note = trimmedNote.length > 0 ? trimmedNote : null;

    try {
      await this.db.$transaction(async (tx) => {
        const locked = await tx.$queryRaw<Array<{ id: string }>>`
          SELECT "id" FROM "orders" WHERE "id" = ${orderId}::uuid FOR UPDATE`;
        if (locked.length === 0) {
          throw new NotFoundException({ code: 'NOT_FOUND', message: 'Không tìm thấy đơn hàng.' });
        }

        const nowRows = await tx.$queryRaw<Array<{ now: Date }>>`SELECT now() AS now`;
        const now = nowRows[0]!.now;

        const order = await tx.order.findUniqueOrThrow({
          where: { id: orderId },
          select: { id: true, code: true, method: true, status: true, totalVnd: true, bankDeadlineAt: true },
        });

        let receivingAccount: string;
        if (order.method === 'BANK_TRANSFER') {
          const shopSettings = await this.settings.bankConfigInTx(tx);
          if (!shopSettings) {
            throw new BadRequestException({
              code: 'VALIDATION_ERROR',
              message: 'Chưa cấu hình đầy đủ tài khoản ngân hàng của shop.',
            });
          }
          receivingAccount = `${shopSettings.bankBin}:${shopSettings.bankAccountNumber}`;
        } else {
          if (order.status !== 'SHIPPED' && order.status !== 'DELIVERED') {
            throw new ConflictException({
              code: 'ORDER_STATE_CONFLICT',
              message: 'Chỉ ghi nhận thu tiền COD khi đơn đang giao hoặc đã giao.',
            });
          }
          receivingAccount = 'COD';
        }

        const existing = await tx.payment.findUnique({
          where: { receivingAccount_normalizedReference: { receivingAccount, normalizedReference } },
          select: { id: true },
        });
        if (existing) {
          throw new ConflictException({
            code: 'DUPLICATE_PAYMENT_REFERENCE',
            message: 'Mã giao dịch này đã được ghi nhận trước đó.',
          });
        }

        const receivedAt = dto.receivedAt ? new Date(dto.receivedAt) : now;
        const amountVnd = dto.amountVnd;

        // Case 1: Payment received after order cancellation
        if (order.status === 'CANCELLED') {
          const payment = await tx.payment.create({
            data: {
              orderId: order.id,
              method: order.method,
              amountVnd,
              receivingAccount,
              reference: dto.reference.trim(),
              normalizedReference,
              receivedAt,
              confirmedById: actorId,
              note,
              exceptionKind: 'PAYMENT_AFTER_CANCELLATION',
            },
          });
          await tx.refundObligation.create({
            data: {
              orderId: order.id,
              paymentId: payment.id,
              reason: 'PAYMENT_AFTER_CANCELLATION',
              amountVnd,
              status: 'OPEN',
              note: note ?? 'Tiền về sau khi đơn đã hủy.',
              createdById: actorId,
            },
          });
          return;
        }

        // Case 2: Late bank transfer payment after deadline (before expiry sweep)
        if (
          order.method === 'BANK_TRANSFER' &&
          order.status === 'PENDING' &&
          order.bankDeadlineAt &&
          order.bankDeadlineAt.getTime() <= now.getTime()
        ) {
          const payment = await tx.payment.create({
            data: {
              orderId: order.id,
              method: order.method,
              amountVnd,
              receivingAccount,
              reference: dto.reference.trim(),
              normalizedReference,
              receivedAt,
              confirmedById: actorId,
              note,
              exceptionKind: 'LATE_PAYMENT',
            },
          });
          await tx.refundObligation.create({
            data: {
              orderId: order.id,
              paymentId: payment.id,
              reason: 'LATE_PAYMENT',
              amountVnd,
              status: 'OPEN',
              note: note ?? 'Tiền về sau hạn chuyển khoản.',
              createdById: actorId,
            },
          });
          return;
        }

        // Case 3: Normal payment or overpayment
        const alreadyAllocated = await this.getAllocatedVndInTx(tx, order.id);
        const totalVnd = Number(order.totalVnd);
        const remainingDue = Math.max(0, totalVnd - alreadyAllocated);
        const allocAmount = Math.min(amountVnd, remainingDue);
        const overpayAmount = amountVnd - allocAmount;
        const exceptionKind: PaymentExceptionKind = overpayAmount > 0 ? 'OVERPAYMENT' : 'NONE';

        const payment = await tx.payment.create({
          data: {
            orderId: order.id,
            method: order.method,
            amountVnd,
            receivingAccount,
            reference: dto.reference.trim(),
            normalizedReference,
            receivedAt,
            confirmedById: actorId,
            note,
            exceptionKind,
          },
        });

        if (allocAmount > 0) {
          await tx.paymentAllocation.create({
            data: {
              paymentId: payment.id,
              orderId: order.id,
              amountVnd: allocAmount,
            },
          });
        }

        if (overpayAmount > 0) {
          await tx.refundObligation.create({
            data: {
              orderId: order.id,
              paymentId: payment.id,
              reason: 'OVERPAYMENT',
              amountVnd: overpayAmount,
              status: 'OPEN',
              note: note ?? 'Khách chuyển dư so với số tiền còn phải thu.',
              createdById: actorId,
            },
          });
        }
      });
    } catch (error) {
      if (isDuplicateRefError(error)) {
        throw new ConflictException({
          code: 'DUPLICATE_PAYMENT_REFERENCE',
          message: 'Mã giao dịch này đã được ghi nhận trước đó.',
        });
      }
      databaseError(error);
    }

    return this.getAdminOrderLedger(orderId);
  }

  /**
   * Computes refundable remainder inside the caller's transaction (must already hold Order row lock):
   * refundableRemaining = validReceipts - (completedRefunds + reservedForRefunds)
   */
  private async computeRefundableRemainingInTx(tx: Prisma.TransactionClient, orderId: string): Promise<number> {
    const [receiptsAgg, obligations] = await Promise.all([
      tx.payment.aggregate({
        where: { orderId },
        _sum: { amountVnd: true },
      }),
      tx.refundObligation.findMany({
        where: { orderId, status: { not: 'VOIDED' } },
        select: {
          amountVnd: true,
          refunds: {
            where: { status: 'SUCCEEDED' },
            select: { amountVnd: true },
          },
        },
      }),
    ]);

    const validReceipts = Number(receiptsAgg._sum.amountVnd ?? 0);
    let completedRefunds = 0;
    let reservedForRefunds = 0;

    for (const ob of obligations) {
      const obAmount = Number(ob.amountVnd);
      const obSucceeded = ob.refunds.reduce((sum, r) => sum + Number(r.amountVnd), 0);
      completedRefunds += obSucceeded;
      reservedForRefunds += Math.max(0, obAmount - obSucceeded);
    }

    return Math.max(0, validReceipts - (completedRefunds + reservedForRefunds));
  }

  async createOrderCancellationObligationInTx(
    tx: Prisma.TransactionClient,
    orderId: string,
    actorId: string | null,
  ): Promise<void> {
    const refundableRemaining = await this.computeRefundableRemainingInTx(tx, orderId);
    if (refundableRemaining <= 0) return;

    await tx.refundObligation.create({
      data: {
        orderId,
        reason: 'ORDER_CANCELLED',
        amountVnd: refundableRemaining,
        status: 'OPEN',
        note: 'Hoàn tiền do đơn hàng bị hủy.',
        createdById: actorId,
      },
    });
  }

  async createReturnReceiptObligationInTx(
    tx: Prisma.TransactionClient,
    orderId: string,
    goodsValueVnd: number,
    actorId: string | null,
  ): Promise<void> {
    if (goodsValueVnd <= 0) return;
    const refundableRemaining = await this.computeRefundableRemainingInTx(tx, orderId);
    const amountVnd = Math.min(Math.round(goodsValueVnd), refundableRemaining);
    if (amountVnd <= 0) return;

    await tx.refundObligation.create({
      data: {
        orderId,
        reason: 'RETURN_RECEIPT',
        amountVnd,
        status: 'OPEN',
        note: 'Hoàn tiền hàng nhận lại từ đơn hoàn.',
        createdById: actorId,
      },
    });
  }

  async createRefund(actorId: string, dto: CreateRefundDto): Promise<AdminOrderLedgerView> {
    const targetOb = await this.db.refundObligation.findUnique({
      where: { id: dto.obligationId },
      select: { id: true, orderId: true },
    });
    if (!targetOb) {
      throw new NotFoundException({ code: 'NOT_FOUND', message: 'Không tìm thấy nghĩa vụ hoàn tiền.' });
    }
    const orderId = targetOb.orderId;
    const trimmedRef = dto.reference?.trim() ?? '';
    const trimmedNote = dto.note?.trim() ?? '';

    try {
      await this.db.$transaction(async (tx) => {
        await tx.$queryRaw<Array<{ id: string }>>`
          SELECT "id" FROM "orders" WHERE "id" = ${orderId}::uuid FOR UPDATE`;

        const ob = await tx.refundObligation.findUnique({
          where: { id: dto.obligationId },
          include: {
            refunds: {
              where: { status: { in: ['PENDING', 'PROCESSING', 'SUCCEEDED'] } },
              select: { amountVnd: true },
            },
          },
        });
        if (!ob) {
          throw new NotFoundException({ code: 'NOT_FOUND', message: 'Không tìm thấy nghĩa vụ hoàn tiền.' });
        }
        if (ob.status !== 'OPEN' && ob.status !== 'PARTIALLY_REFUNDED') {
          throw new ConflictException({
            code: 'REFUND_STATE_CONFLICT',
            message: 'Nghĩa vụ hoàn tiền này không còn mở để tạo giao dịch hoàn mới.',
          });
        }

        const obCommitted = ob.refunds.reduce((sum, r) => sum + Number(r.amountVnd), 0);
        const obRemaining = Math.max(0, Number(ob.amountVnd) - obCommitted);
        if (dto.amountVnd > obRemaining) {
          throw new ConflictException({
            code: 'REFUND_EXCEEDS_OBLIGATION',
            message: `Số tiền hoàn vượt quá phần còn lại của nghĩa vụ (${obRemaining.toLocaleString('vi-VN')} ₫).`,
          });
        }

        // Global invariant: total non-FAILED refunds on order must never exceed valid receipts.
        const [receiptsAgg, activeRefundsAgg] = await Promise.all([
          tx.payment.aggregate({ where: { orderId }, _sum: { amountVnd: true } }),
          tx.refund.aggregate({
            where: { orderId, status: { in: ['PENDING', 'PROCESSING', 'SUCCEEDED'] } },
            _sum: { amountVnd: true },
          }),
        ]);
        const validReceipts = Number(receiptsAgg._sum.amountVnd ?? 0);
        const activeRefunds = Number(activeRefundsAgg._sum.amountVnd ?? 0);
        if (activeRefunds + dto.amountVnd > validReceipts) {
          throw new ConflictException({
            code: 'REFUND_EXCEEDS_RECEIPTS',
            message: 'Tổng tiền hoàn vượt quá tổng tiền thực nhận của đơn hàng.',
          });
        }

        await tx.refund.create({
          data: {
            obligationId: ob.id,
            orderId,
            amountVnd: dto.amountVnd,
            status: 'PENDING',
            reference: trimmedRef.length > 0 ? trimmedRef : null,
            note: trimmedNote.length > 0 ? trimmedNote : null,
            recordedById: actorId,
          },
        });
      });
    } catch (error) {
      databaseError(error);
    }

    return this.getAdminOrderLedger(orderId);
  }

  async updateRefundStatus(actorId: string, refundId: string, dto: UpdateRefundStatusDto): Promise<AdminOrderLedgerView> {
    const targetRefund = await this.db.refund.findUnique({
      where: { id: refundId },
      select: { id: true, orderId: true },
    });
    if (!targetRefund) {
      throw new NotFoundException({ code: 'NOT_FOUND', message: 'Không tìm thấy giao dịch hoàn tiền.' });
    }
    const orderId = targetRefund.orderId;

    try {
      await this.db.$transaction(async (tx) => {
        await tx.$queryRaw<Array<{ id: string }>>`
          SELECT "id" FROM "orders" WHERE "id" = ${orderId}::uuid FOR UPDATE`;

        const refund = await tx.refund.findUnique({
          where: { id: refundId },
          select: { id: true, obligationId: true, status: true, reference: true, note: true },
        });
        if (!refund) {
          throw new NotFoundException({ code: 'NOT_FOUND', message: 'Không tìm thấy giao dịch hoàn tiền.' });
        }

        const allowed = ALLOWED_REFUND_TRANSITIONS[refund.status];
        if (!allowed.includes(dto.status)) {
          throw new ConflictException({
            code: 'REFUND_STATE_CONFLICT',
            message: `Không thể chuyển trạng thái hoàn tiền từ ${refund.status} sang ${dto.status}.`,
          });
        }

        const nowRows = await tx.$queryRaw<Array<{ now: Date }>>`SELECT now() AS now`;
        const now = nowRows[0]!.now;

        const trimmedRef = dto.reference?.trim();
        const trimmedNote = dto.note?.trim();

        await tx.refund.update({
          where: { id: refundId },
          data: {
            status: dto.status,
            reference: trimmedRef !== undefined ? (trimmedRef.length > 0 ? trimmedRef : null) : refund.reference,
            note: trimmedNote !== undefined ? (trimmedNote.length > 0 ? trimmedNote : null) : refund.note,
            ...(dto.status === 'SUCCEEDED' ? { refundedAt: now } : {}),
            recordedById: actorId,
          },
        });

        if (dto.status === 'SUCCEEDED') {
          const ob = await tx.refundObligation.findUniqueOrThrow({
            where: { id: refund.obligationId },
            include: {
              refunds: {
                where: { status: 'SUCCEEDED' },
                select: { amountVnd: true },
              },
            },
          });
          const succeededSum = ob.refunds.reduce((sum, r) => sum + Number(r.amountVnd), 0);
          const nextStatus: RefundObligationStatus =
            succeededSum >= Number(ob.amountVnd) ? 'FULFILLED' : 'PARTIALLY_REFUNDED';
          await tx.refundObligation.update({
            where: { id: ob.id },
            data: { status: nextStatus },
          });
        }
      });
    } catch (error) {
      databaseError(error);
    }

    return this.getAdminOrderLedger(orderId);
  }

  async voidObligation(_actorId: string, obligationId: string, reason: string): Promise<AdminOrderLedgerView> {
    const trimmedReason = reason.trim();
    if (trimmedReason.length < 3) {
      throw new BadRequestException({ code: 'VALIDATION_ERROR', message: 'Lý do hủy nghĩa vụ hoàn tiền tối thiểu 3 ký tự.' });
    }

    const targetOb = await this.db.refundObligation.findUnique({
      where: { id: obligationId },
      select: { id: true, orderId: true },
    });
    if (!targetOb) {
      throw new NotFoundException({ code: 'NOT_FOUND', message: 'Không tìm thấy nghĩa vụ hoàn tiền.' });
    }
    const orderId = targetOb.orderId;

    try {
      await this.db.$transaction(async (tx) => {
        await tx.$queryRaw<Array<{ id: string }>>`
          SELECT "id" FROM "orders" WHERE "id" = ${orderId}::uuid FOR UPDATE`;

        const ob = await tx.refundObligation.findUnique({
          where: { id: obligationId },
          include: {
            refunds: {
              where: { status: { in: ['PROCESSING', 'SUCCEEDED'] } },
              select: { id: true },
            },
          },
        });
        if (!ob) {
          throw new NotFoundException({ code: 'NOT_FOUND', message: 'Không tìm thấy nghĩa vụ hoàn tiền.' });
        }
        if (ob.status === 'VOIDED' || ob.status === 'FULFILLED') {
          throw new ConflictException({
            code: 'REFUND_STATE_CONFLICT',
            message: 'Nghĩa vụ hoàn tiền này đã đóng.',
          });
        }
        if (ob.refunds.length > 0) {
          throw new ConflictException({
            code: 'REFUND_IN_PROGRESS',
            message: 'Không thể hủy nghĩa vụ đã có giao dịch đang xử lý hoặc hoàn thành công.',
          });
        }

        await tx.refundObligation.update({
          where: { id: obligationId },
          data: { status: 'VOIDED', voidedReason: trimmedReason },
        });
      });
    } catch (error) {
      databaseError(error);
    }

    return this.getAdminOrderLedger(orderId);
  }
}
