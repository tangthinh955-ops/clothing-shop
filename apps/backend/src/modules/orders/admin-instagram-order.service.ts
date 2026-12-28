import { BadRequestException, ConflictException, Inject, Injectable } from '@nestjs/common';
import { createHash } from 'node:crypto';
import { conflict, databaseError } from '../../common/database-errors.js';
import { Prisma } from '../../generated/prisma/client.js';
import { InventoryOperationsService } from '../inventory/inventory-operations.service.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { CART_LINES_LIMIT, CART_QUANTITY_LIMIT } from '../products/cart-products.service.js';
import { SettingsService } from '../settings/settings.service.js';
import type { AdminCreateInstagramOrderDto } from './dto/admin-create-instagram-order.dto.js';
import { generateLookupToken, generateOrderCode, lookupTokenHash, normalizeVietnamesePhone } from './order-command.js';
import { OrderNotificationsService } from './order-notifications.service.js';

const CREATE_SCOPE = 'orders.create.instagram';
const KEY_PATTERN = /^[A-Za-z0-9_-]{16,120}$/;
const RECORD_TTL_MS = 30 * 86400000;
const MAX_TOTAL_VND = 1_000_000_000;
const MAX_CODE_ATTEMPTS = 3;
const MAX_DEADLOCK_RETRIES = 2;

export interface AdminInstagramOrderResponse {
  id: string;
  code: string;
  status: 'PENDING';
  source: 'INSTAGRAM';
  method: 'COD' | 'BANK_TRANSFER';
  subtotalVnd: number;
  shippingFeeVnd: number;
  totalVnd: number;
  bankDeadlineAt: string | null;
  lookupToken?: string;
}

interface InstagramOrderCommand {
  items: Array<{ variantId: string; quantity: number }>;
  contact: { name: string; phone: string; email: string | null };
  address: { province: string; district: string; ward: string; addressLine: string };
  note: string | null;
  internalNote: string | null;
  method: 'COD' | 'BANK_TRANSFER';
}

function invalid(message: string): BadRequestException {
  return new BadRequestException({ code: 'VALIDATION_ERROR', message });
}

function isPrismaUnique(error: unknown, target: string): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    'code' in error &&
    (error as { code?: string }).code === 'P2002' &&
    JSON.stringify((error as { meta?: { target?: unknown } }).meta ?? {}).includes(target)
  );
}

function isRetryableWrite(error: unknown): boolean {
  const code =
    typeof error === 'object' && error !== null && 'code' in error ? (error as { code?: string }).code : undefined;
  if (code === 'P2034' || code === '40001' || code === 'P2010') return true;
  return (
    error instanceof Error &&
    (error.message.includes('40001') ||
      error.message.includes('could not serialize') ||
      error.message.includes('deadlock detected'))
  );
}

function canonicalizeCommand(dto: AdminCreateInstagramOrderDto, normalizedPhone: string): InstagramOrderCommand {
  const merged = new Map<string, number>();
  for (const line of dto.items) {
    const id = line.variantId.toLowerCase();
    merged.set(id, (merged.get(id) ?? 0) + line.quantity);
  }
  const items = [...merged.entries()]
    .sort(([left], [right]) => (left < right ? -1 : left > right ? 1 : 0))
    .map(([variantId, quantity]) => ({ variantId, quantity }));

  const trimmedEmail = dto.contact.email?.trim().toLowerCase() ?? '';
  const trimmedNote = dto.note?.trim() ?? '';
  const trimmedInternalNote = dto.internalNote?.trim() ?? '';

  return {
    items,
    contact: {
      name: dto.contact.name.trim(),
      phone: normalizedPhone,
      email: trimmedEmail.length > 0 ? trimmedEmail : null,
    },
    address: {
      province: dto.address.province.trim(),
      district: (dto.address.district ?? '').trim(),
      ward: dto.address.ward.trim(),
      addressLine: dto.address.addressLine.trim(),
    },
    note: trimmedNote.length > 0 ? trimmedNote : null,
    internalNote: trimmedInternalNote.length > 0 ? trimmedInternalNote : null,
    method: dto.method === 'BANK_TRANSFER' ? 'BANK_TRANSFER' : 'COD',
  };
}

function hashInstagramCommand(command: InstagramOrderCommand): string {
  return createHash('sha256').update(JSON.stringify([CREATE_SCOPE, command])).digest('hex');
}

@Injectable()
export class AdminInstagramOrderService {
  constructor(
    @Inject(PrismaService) private readonly db: PrismaService,
    @Inject(SettingsService) private readonly settings: SettingsService,
    @Inject(InventoryOperationsService) private readonly inventory: InventoryOperationsService,
    @Inject(OrderNotificationsService) private readonly notifications: OrderNotificationsService,
  ) {}

  async create(
    actorId: string,
    key: string | undefined,
    dto: AdminCreateInstagramOrderDto,
  ): Promise<AdminInstagramOrderResponse> {
    if (!key || !KEY_PATTERN.test(key)) {
      throw invalid('Cần Idempotency-Key hợp lệ.');
    }
    if (dto.method && dto.method !== 'COD' && dto.method !== 'BANK_TRANSFER') {
      throw invalid('Phương thức thanh toán chưa hợp lệ.');
    }
    const normalizedPhone = normalizeVietnamesePhone(dto.contact.phone);
    if (!normalizedPhone) {
      throw invalid('Số điện thoại Việt Nam chưa hợp lệ.');
    }
    const command = canonicalizeCommand(dto, normalizedPhone);
    if (command.items.length === 0) {
      throw invalid('Đơn hàng phải có ít nhất một sản phẩm.');
    }
    if (command.items.length > CART_LINES_LIMIT) {
      throw invalid('Đơn hàng chỉ chứa tối đa 50 dòng sau khi gộp.');
    }
    if (command.items.some((line) => line.quantity > CART_QUANTITY_LIMIT)) {
      throw invalid('Một sản phẩm chỉ được tối đa 99 chiếc.');
    }

    const identity = `admin:${actorId}`;
    const requestHash = hashInstagramCommand(command);

    for (let attempt = 0; attempt <= MAX_CODE_ATTEMPTS; attempt += 1) {
      try {
        const result = await this.db.$transaction(
          async (tx) => this.createInTx(tx, { actorId, identity, key, requestHash, command }),
          { isolationLevel: 'ReadCommitted', timeout: 15000, maxWait: 5000 },
        );
        if (result.lookupToken && command.contact.email) {
          void this.notifications.dispatchCustomerEvent(result.code, 'order.created.customer');
        }
        return result;
      } catch (error) {
        if (isPrismaUnique(error, 'orders_code_key') && attempt < MAX_CODE_ATTEMPTS) continue;
        if (isRetryableWrite(error) && attempt < MAX_DEADLOCK_RETRIES) continue;
        if (isPrismaUnique(error, 'idempotency_records_scope_identity_key_key')) {
          const recorded = await this.db.idempotencyRecord.findUnique({
            where: { scope_identity_key: { scope: CREATE_SCOPE, identity, key } },
          });
          if (recorded) return this.replayResult(recorded, requestHash);
        }
        databaseError(error);
      }
    }

    throw invalid('Không tạo được mã đơn. Vui lòng thử lại.');
  }

  private async createInTx(
    tx: Prisma.TransactionClient,
    input: {
      actorId: string;
      identity: string;
      key: string;
      requestHash: string;
      command: InstagramOrderCommand;
    },
  ): Promise<AdminInstagramOrderResponse> {
    const recorded = await tx.idempotencyRecord.findUnique({
      where: { scope_identity_key: { scope: CREATE_SCOPE, identity: input.identity, key: input.key } },
    });
    if (recorded) return this.replayResult(recorded, input.requestHash);

    await tx.$queryRaw`SELECT id FROM shop_settings WHERE id = 'default' FOR SHARE`;
    const variantIds = input.command.items.map((line) => line.variantId);
    await tx.$queryRaw<Array<{ id: string }>>`
      SELECT id FROM variants WHERE id IN (${Prisma.join(variantIds)}) ORDER BY id FOR UPDATE`;

    const config = await this.settings.currentInTx(tx);
    if (input.command.method === 'BANK_TRANSFER' && !config.bankTransferAvailable) {
      throw invalid('Chuyển khoản ngân hàng hiện chưa khả dụng. Vui lòng cấu hình tài khoản ngân hàng trước.');
    }
    const nowRows = await tx.$queryRaw<Array<{ now: Date }>>`SELECT now() AS now`;
    const dbNow = nowRows[0]!.now;
    const bankDeadlineAt = input.command.method === 'BANK_TRANSFER'
      ? new Date(dbNow.getTime() + config.bankDeadlineMinutes * 60000)
      : null;
    const variants = await tx.variant.findMany({
      where: { id: { in: variantIds } },
      include: { product: { include: { category: true } } },
    });
    const byId = new Map(variants.map((variant) => [variant.id, variant]));

    let subtotalVnd = 0;
    const orderItems = input.command.items.map((line) => {
      const variant = byId.get(line.variantId);
      if (
        !variant ||
        !variant.active ||
        variant.product.status !== 'PUBLISHED' ||
        !variant.product.category.active
      ) {
        throw new ConflictException({
          code: 'ITEM_UNAVAILABLE',
          message: 'Một sản phẩm trong đơn không còn bán. Vui lòng chọn sản phẩm khác.',
          fieldErrors: [{ field: 'items.variantId', message: line.variantId }],
        });
      }
      const unitPriceVnd = Number(variant.price);
      const lineTotalVnd = unitPriceVnd * line.quantity;
      subtotalVnd += lineTotalVnd;
      return {
        variantId: variant.id,
        productName: variant.product.name,
        sku: variant.sku,
        size: variant.size,
        color: variant.color,
        unitPriceVnd,
        quantity: line.quantity,
        lineTotalVnd,
      };
    });

    const shippingFeeVnd = config.shippingFeeVnd;
    const totalVnd = subtotalVnd + shippingFeeVnd;
    if (totalVnd > MAX_TOTAL_VND) {
      throw invalid('Tổng giá trị đơn hàng vượt mức tối đa cho phép.');
    }

    const code = generateOrderCode();
    const lookupToken = generateLookupToken();

    const order = await tx.order.create({
      data: {
        code,
        status: 'PENDING',
        source: 'INSTAGRAM',
        userId: null,
        recipientName: input.command.contact.name,
        phone: input.command.contact.phone,
        email: input.command.contact.email,
        province: input.command.address.province,
        district: input.command.address.district,
        ward: input.command.address.ward,
        addressLine: input.command.address.addressLine,
        note: input.command.note,
        method: input.command.method,
        currency: 'VND',
        subtotalVnd,
        shippingFeeVnd,
        totalVnd,
        settingsVersion: config.version,
        bankDeadlineAt,
        lookupTokenHash: lookupTokenHash(lookupToken),
        version: 0,
        items: { create: orderItems },
        history: {
          create: [
            {
              fromStatus: null,
              toStatus: 'PENDING',
              actorType: 'ADMIN',
              actorId: input.actorId,
              version: 0,
            },
          ],
        },
        ...(input.command.internalNote
          ? {
              notes: {
                create: [{ authorId: input.actorId, body: input.command.internalNote }],
              },
            }
          : {}),
      },
    });

    await this.inventory.reserve(
      tx,
      `order:${order.id}:reserve`,
      input.command.items,
      { type: 'ADMIN', id: input.actorId },
      `Tạo đơn Instagram ${order.code}`,
    );

    await this.notifications.enqueueCustomerEvent(tx, 'order.created.customer', order.id, input.command.contact.email);

    const safeResponse: AdminInstagramOrderResponse = {
      id: order.id,
      code: order.code,
      status: 'PENDING',
      source: 'INSTAGRAM',
      method: input.command.method,
      subtotalVnd,
      shippingFeeVnd,
      totalVnd,
      bankDeadlineAt: bankDeadlineAt ? bankDeadlineAt.toISOString() : null,
    };

    await tx.idempotencyRecord.create({
      data: {
        scope: CREATE_SCOPE,
        identity: input.identity,
        key: input.key,
        requestHash: input.requestHash,
        resourceId: order.id,
        response: safeResponse as unknown as Prisma.InputJsonValue,
        expiresAt: new Date(Date.now() + RECORD_TTL_MS),
      },
    });

    return { ...safeResponse, lookupToken };
  }

  private replayResult(
    recorded: { requestHash: string; response: unknown },
    requestHash: string,
  ): AdminInstagramOrderResponse {
    if (recorded.requestHash !== requestHash) {
      conflict('Mã thao tác đã dùng với nội dung khác.');
    }
    const response = recorded.response as AdminInstagramOrderResponse | null;
    if (!response || typeof response !== 'object' || !response.id || !response.code) {
      conflict('Mã thao tác đã dùng với nội dung khác.');
    }
    const { lookupToken: _omitted, ...safe } = response!;
    return safe;
  }
}
