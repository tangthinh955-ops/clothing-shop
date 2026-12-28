import { createIsolatedTestDatabase } from '../../../tools/test-database.mjs';
import { randomUUID } from 'node:crypto';
import type { Server } from 'node:http';
import { hash } from 'argon2';
import supertest, { type Agent } from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApplication } from '../dist/application.js';
import { readEnvironment } from '../dist/config/environment.js';
import type { OrderStatus } from '../dist/generated/prisma/enums.js';
import { PrismaService } from '../dist/modules/prisma/prisma.service.js';

const origin = 'http://localhost:5173';
const password = 'ordret-test-password-123!';

let app: Awaited<ReturnType<typeof createApplication>>;
let db: PrismaService;
let isolated: Awaited<ReturnType<typeof createIsolatedTestDatabase>> | undefined;
let server: Server;
let admin: Agent;
let adminCsrf: string;
let customer: Agent;
let customerCsrf: string;
let guest: Agent;
let guestCsrf: string;
let prefix: string;
let categoryId: string;
let variantAId: string;
let variantBId: string;
let orderSeq = 0;

function makeKey(label: string) {
  return `ordret-${label}-${randomUUID()}`.slice(0, 80);
}

async function createOrder(
  status: OrderStatus,
  lines: Array<{ variantId: string; sku: string; quantity: number }>,
) {
  orderSeq += 1;
  const code = `ODRET-${prefix.toUpperCase()}-${String(orderSeq).padStart(3, '0')}`;
  const order = await db.order.create({
    data: {
      code,
      status,
      source: 'WEB',
      recipientName: 'Khách thử hoàn hàng',
      phone: '0900000001',
      province: 'TP.HCM',
      district: 'Quận 1',
      ward: 'Bến Nghé',
      addressLine: '123 Đường Thử',
      method: 'COD',
      subtotalVnd: 300000,
      shippingFeeVnd: 30000,
      totalVnd: 330000,
      settingsVersion: 0,
      version: 1,
      trackingNumber: status === 'SHIPPED' || status === 'DELIVERY_FAILED' || status === 'RETURNED_TO_SHOP' || status === 'DELIVERED'
        ? `GHN-${code}`
        : null,
      items: {
        create: lines.map((line) => ({
          variantId: line.variantId,
          productName: 'Sản phẩm thử',
          sku: line.sku,
          size: 'L',
          color: 'Đen',
          unitPriceVnd: 100000,
          quantity: line.quantity,
          lineTotalVnd: 100000 * line.quantity,
        })),
      },
    },
  });
  return order;
}

async function getInventory(variantId: string) {
  return db.inventory.findUniqueOrThrow({ where: { variantId } });
}

beforeAll(async () => {
  isolated = await createIsolatedTestDatabase(process.env.DATABASE_URL!, 'ordret');
  process.env.DATABASE_URL = isolated.databaseUrl;
  app = await createApplication(readEnvironment({ ...process.env, APP_ORIGIN: origin }));
  await app.listen(0, '127.0.0.1');
  db = app.get(PrismaService);
  server = app.getHttpServer() as Server;

  prefix = randomUUID().slice(0, 6);
  const passwordHash = await hash(password);
  await db.user.create({
    data: { email: `${prefix}-admin@example.test`, name: 'Admin Return', role: 'ADMIN', passwordHash, emailVerifiedAt: new Date() },
  });
  await db.user.create({
    data: { email: `${prefix}-customer@example.test`, name: 'Customer Return', role: 'CUSTOMER', passwordHash, emailVerifiedAt: new Date() },
  });

  admin = supertest.agent(server);
  customer = supertest.agent(server);
  guest = supertest.agent(server);

  const login = async (agent: Agent, email: string) => {
    const token = (await agent.get('/api/v1/auth/csrf').expect(200)).body.csrfToken as string;
    await agent.post('/api/v1/auth/login').set('Origin', origin).set('X-CSRF-Token', token).send({ email, password }).expect(200);
    return (await agent.get('/api/v1/auth/csrf').expect(200)).body.csrfToken as string;
  };
  adminCsrf = await login(admin, `${prefix}-admin@example.test`);
  customerCsrf = await login(customer, `${prefix}-customer@example.test`);
  guestCsrf = (await guest.get('/api/v1/auth/csrf').expect(200)).body.csrfToken as string;

  const category = await db.category.create({ data: { name: 'Áo', slug: `ordret-cat-${prefix}`, active: true } });
  categoryId = category.id;
  const product = await db.product.create({
    data: {
      name: 'Áo hoàn hàng',
      slug: `ordret-prod-${prefix}`,
      description: '',
      categoryId,
      status: 'PUBLISHED',
      priceFrom: 100000,
      variants: {
        create: [
          { sku: `RET-A-${prefix}`.toUpperCase(), size: 'L', color: 'Đen', price: 100000, active: true, inventory: { create: { onHand: 10, reserved: 2 } } },
          { sku: `RET-B-${prefix}`.toUpperCase(), size: 'M', color: 'Trắng', price: 100000, active: true, inventory: { create: { onHand: 5, reserved: 1 } } },
        ],
      },
    },
    include: { variants: true },
  });
  const variantA = product.variants.find((v) => v.size === 'L')!;
  const variantB = product.variants.find((v) => v.size === 'M')!;
  variantAId = variantA.id;
  variantBId = variantB.id;
});

afterAll(async () => {
  await app?.close();
  await isolated?.cleanup();
});

describe('Admin order delivery failure and return receipt', () => {
  it('moves SHIPPED -> DELIVERY_FAILED with history reason and does not touch inventory', async () => {
    const order = await createOrder('SHIPPED', [
      { variantId: variantAId, sku: `RET-A-${prefix}`.toUpperCase(), quantity: 2 },
    ]);
    const beforeStock = await getInventory(variantAId);
    const beforeMovements = await db.inventoryMovement.count({ where: { variantId: variantAId } });

    const res = await admin
      .post(`/api/v1/admin/orders/${order.id}/delivery-failure`)
      .set('Origin', origin)
      .set('X-CSRF-Token', adminCsrf)
      .set('Idempotency-Key', makeKey('fail-ok'))
      .send({ expectedVersion: order.version, reason: 'Khách hẹn giao lại nhưng không nghe máy' })
      .expect(200);

    expect(res.body).toMatchObject({ id: order.id, code: order.code, status: 'DELIVERY_FAILED', version: 2 });

    const history = await db.orderStatusHistory.findFirstOrThrow({
      where: { orderId: order.id, toStatus: 'DELIVERY_FAILED' },
    });
    expect(history.fromStatus).toBe('SHIPPED');
    expect(history.reason).toBe('Khách hẹn giao lại nhưng không nghe máy');

    const afterStock = await getInventory(variantAId);
    expect(afterStock.onHand).toBe(beforeStock.onHand);
    expect(afterStock.reserved).toBe(beforeStock.reserved);
    expect(afterStock.version).toBe(beforeStock.version);
    expect(await db.inventoryMovement.count({ where: { variantId: variantAId } })).toBe(beforeMovements);
  });

  it('rejects delivery-failure for non-SHIPPED orders with 409', async () => {
    const statuses: OrderStatus[] = ['PENDING', 'CONFIRMED', 'PACKING', 'DELIVERED', 'CANCELLED'];
    for (const status of statuses) {
      const order = await createOrder(status, [
        { variantId: variantAId, sku: `RET-A-${prefix}`.toUpperCase(), quantity: 1 },
      ]);
      await admin
        .post(`/api/v1/admin/orders/${order.id}/delivery-failure`)
        .set('Origin', origin)
        .set('X-CSRF-Token', adminCsrf)
        .set('Idempotency-Key', makeKey(`fail-${status}`))
        .send({ expectedVersion: order.version, reason: 'Không giao được hàng' })
        .expect(409);
    }
  });

  it('moves DELIVERY_FAILED -> RETURNED_TO_SHOP with partial restock', async () => {
    const order = await createOrder('DELIVERY_FAILED', [
      { variantId: variantAId, sku: `RET-A-${prefix}`.toUpperCase(), quantity: 2 },
      { variantId: variantBId, sku: `RET-B-${prefix}`.toUpperCase(), quantity: 1 },
    ]);
    const beforeA = await getInventory(variantAId);
    const beforeB = await getInventory(variantBId);
    const beforeMovementsA = await db.inventoryMovement.count({ where: { variantId: variantAId } });
    const beforeMovementsB = await db.inventoryMovement.count({ where: { variantId: variantBId } });

    const res = await admin
      .post(`/api/v1/admin/orders/${order.id}/return-receipt`)
      .set('Origin', origin)
      .set('X-CSRF-Token', adminCsrf)
      .set('Idempotency-Key', makeKey('ret-partial'))
      .send({
        expectedVersion: order.version,
        reason: 'Kiểm tra hàng hoàn: 1 cái rách, 1 cái thiếu',
        items: [
          { variantId: variantAId, receivedQuantity: 2, restockableQuantity: 1 },
          { variantId: variantBId, receivedQuantity: 0, restockableQuantity: 0 },
        ],
      })
      .expect(200);

    expect(res.body).toMatchObject({ id: order.id, code: order.code, status: 'RETURNED_TO_SHOP', version: 2 });

    const afterA = await getInventory(variantAId);
    const afterB = await getInventory(variantBId);
    expect(afterA.onHand).toBe(beforeA.onHand + 1);
    expect(afterA.reserved).toBe(beforeA.reserved);
    expect(afterB.onHand).toBe(beforeB.onHand);
    expect(afterB.reserved).toBe(beforeB.reserved);

    const movementsA = await db.inventoryMovement.findMany({ where: { variantId: variantAId, effectKey: `order:${order.id}:return-restock` } });
    expect(movementsA).toHaveLength(1);
    expect(movementsA[0]!.delta).toBe(1);
    expect(movementsA[0]!.source).toBe('ADMIN_ADJUSTMENT');
    expect(movementsA[0]!.reason).toBe(`Nhận lại hàng hoàn đơn ${order.code}`);
    expect(await db.inventoryMovement.count({ where: { variantId: variantAId } })).toBe(beforeMovementsA + 1);
    expect(await db.inventoryMovement.count({ where: { variantId: variantBId } })).toBe(beforeMovementsB);
  });

  it('moves DELIVERY_FAILED -> RETURNED_TO_SHOP with 0 restockable without creating inventory movements', async () => {
    const order = await createOrder('DELIVERY_FAILED', [
      { variantId: variantAId, sku: `RET-A-${prefix}`.toUpperCase(), quantity: 1 },
    ]);
    const beforeA = await getInventory(variantAId);
    const beforeMovements = await db.inventoryMovement.count();

    const res = await admin
      .post(`/api/v1/admin/orders/${order.id}/return-receipt`)
      .set('Origin', origin)
      .set('X-CSRF-Token', adminCsrf)
      .set('Idempotency-Key', makeKey('ret-zero'))
      .send({
        expectedVersion: order.version,
        reason: 'Hàng hư hỏng hoàn toàn không thể bán lại',
        items: [{ variantId: variantAId, receivedQuantity: 1, restockableQuantity: 0 }],
      })
      .expect(200);

    expect(res.body).toMatchObject({ id: order.id, status: 'RETURNED_TO_SHOP', version: 2 });
    const afterA = await getInventory(variantAId);
    expect(afterA.onHand).toBe(beforeA.onHand);
    expect(afterA.version).toBe(beforeA.version);
    expect(await db.inventoryMovement.count()).toBe(beforeMovements);
  });

  it('rejects invalid return receipt payloads with 400 and rolls back completely', async () => {
    const order = await createOrder('DELIVERY_FAILED', [
      { variantId: variantAId, sku: `RET-A-${prefix}`.toUpperCase(), quantity: 2 },
      { variantId: variantBId, sku: `RET-B-${prefix}`.toUpperCase(), quantity: 1 },
    ]);
    const beforeA = await getInventory(variantAId);
    const unknownVariantId = randomUUID();

    const invalidCases = [
      // restockable > received
      [
        { variantId: variantAId, receivedQuantity: 1, restockableQuantity: 2 },
        { variantId: variantBId, receivedQuantity: 1, restockableQuantity: 1 },
      ],
      // received > ordered
      [
        { variantId: variantAId, receivedQuantity: 3, restockableQuantity: 1 },
        { variantId: variantBId, receivedQuantity: 1, restockableQuantity: 1 },
      ],
      // missing variant
      [{ variantId: variantAId, receivedQuantity: 1, restockableQuantity: 1 }],
      // unknown variant
      [
        { variantId: variantAId, receivedQuantity: 1, restockableQuantity: 1 },
        { variantId: unknownVariantId, receivedQuantity: 1, restockableQuantity: 1 },
      ],
      // duplicate variant
      [
        { variantId: variantAId, receivedQuantity: 1, restockableQuantity: 1 },
        { variantId: variantAId, receivedQuantity: 1, restockableQuantity: 1 },
      ],
    ];

    for (const [index, items] of invalidCases.entries()) {
      await admin
        .post(`/api/v1/admin/orders/${order.id}/return-receipt`)
        .set('Origin', origin)
        .set('X-CSRF-Token', adminCsrf)
        .set('Idempotency-Key', makeKey(`ret-bad-${index}`))
        .send({ expectedVersion: order.version, reason: 'Kiểm tra dữ liệu không hợp lệ', items })
        .expect(400);
    }

    const reloaded = await db.order.findUniqueOrThrow({ where: { id: order.id } });
    expect(reloaded.status).toBe('DELIVERY_FAILED');
    expect(reloaded.version).toBe(order.version);
    const afterA = await getInventory(variantAId);
    expect(afterA.onHand).toBe(beforeA.onHand);
  });

  it('enforces idempotency replay/conflict, optimistic version, and admin auth', async () => {
    const order = await createOrder('DELIVERY_FAILED', [
      { variantId: variantAId, sku: `RET-A-${prefix}`.toUpperCase(), quantity: 2 },
    ]);
    const beforeA = await getInventory(variantAId);
    const key = makeKey('ret-idem');
    const body = {
      expectedVersion: order.version,
      reason: 'Nhận đủ hàng nguyên vẹn',
      items: [{ variantId: variantAId, receivedQuantity: 2, restockableQuantity: 2 }],
    };

    // Unauthenticated & non-admin blocked
    await guest
      .post(`/api/v1/admin/orders/${order.id}/return-receipt`)
      .set('Origin', origin)
      .set('X-CSRF-Token', guestCsrf)
      .set('Idempotency-Key', makeKey('ret-guest'))
      .send(body)
      .expect(401);

    await customer
      .post(`/api/v1/admin/orders/${order.id}/return-receipt`)
      .set('Origin', origin)
      .set('X-CSRF-Token', customerCsrf)
      .set('Idempotency-Key', makeKey('ret-cust'))
      .send(body)
      .expect(403);

    // Stale version rejected
    await admin
      .post(`/api/v1/admin/orders/${order.id}/return-receipt`)
      .set('Origin', origin)
      .set('X-CSRF-Token', adminCsrf)
      .set('Idempotency-Key', makeKey('ret-stale'))
      .send({ ...body, expectedVersion: order.version + 9 })
      .expect(409);

    // First call succeeds
    const first = await admin
      .post(`/api/v1/admin/orders/${order.id}/return-receipt`)
      .set('Origin', origin)
      .set('X-CSRF-Token', adminCsrf)
      .set('Idempotency-Key', key)
      .send(body)
      .expect(200);

    // Same key + same body replays without double-restocking
    const replay = await admin
      .post(`/api/v1/admin/orders/${order.id}/return-receipt`)
      .set('Origin', origin)
      .set('X-CSRF-Token', adminCsrf)
      .set('Idempotency-Key', key)
      .send(body)
      .expect(200);
    expect(replay.body).toEqual(first.body);
    expect((await getInventory(variantAId)).onHand).toBe(beforeA.onHand + 2);

    // Same key + different body conflicts
    await admin
      .post(`/api/v1/admin/orders/${order.id}/return-receipt`)
      .set('Origin', origin)
      .set('X-CSRF-Token', adminCsrf)
      .set('Idempotency-Key', key)
      .send({ ...body, reason: 'Lý do khác với lần đầu' })
      .expect(409);
  });
});
