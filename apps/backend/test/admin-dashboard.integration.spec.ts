import { createIsolatedTestDatabase } from '../../../tools/test-database.mjs';
import { randomUUID } from 'node:crypto';
import type { Server } from 'node:http';
import { hash } from 'argon2';
import supertest, { type Agent } from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApplication } from '../dist/application.js';
import { readEnvironment } from '../dist/config/environment.js';
import { PrismaService } from '../dist/modules/prisma/prisma.service.js';

const origin = 'http://localhost:5173';
const password = 'dashboard-test-password-123!';

interface DashboardResponse {
  range: '7d' | '30d' | 'all';
  generatedAt: string;
  summary: {
    deliveredRevenueVnd: number;
    deliveredGoodsRevenueVnd: number;
    deliveredShippingFeeVnd: number;
    deliveredOrdersCount: number;
    inProgressValueVnd: number;
    inProgressOrdersCount: number;
    cancelledOrdersCount: number;
    totalOrdersCount: number;
  };
  attention: {
    pendingOrdersCount: number;
    packingOrdersCount: number;
    pendingCancellationRequestsCount: number;
    failedEmailDeliveriesCount: number;
    lowStockVariantsCount: number;
    outOfStockVariantsCount: number;
  };
  catalog: {
    publishedProductsCount: number;
    draftProductsCount: number;
    activeCategoriesCount: number;
  };
  revenueSeries: Array<{
    date: string;
    deliveredRevenueVnd: number;
    orderValueVnd: number;
    ordersCount: number;
  }>;
  recentOrders: Array<Record<string, unknown>>;
  lowStockItems: Array<{
    variantId: string;
    productId: string;
    productName: string;
    sku: string;
    size: string;
    color: string;
    onHand: number;
    reserved: number;
    available: number;
  }>;
}

let app: Awaited<ReturnType<typeof createApplication>>;
let db: PrismaService;
let isolated: Awaited<ReturnType<typeof createIsolatedTestDatabase>> | undefined;
let server: Server;
let admin: Agent;
let customer: Agent;
let guest: Agent;

function daysAgo(days: number): Date {
  return new Date(Date.now() - days * 24 * 60 * 60 * 1000);
}

beforeAll(async () => {
  isolated = await createIsolatedTestDatabase(process.env.DATABASE_URL!, 'admindash');
  process.env.DATABASE_URL = isolated.databaseUrl;
  app = await createApplication(readEnvironment({ ...process.env, APP_ORIGIN: origin }));
  await app.listen(0, '127.0.0.1');
  db = app.get(PrismaService);
  server = app.getHttpServer() as Server;

  const passwordHash = await hash(password);
  const prefix = randomUUID().slice(0, 8);
  await db.user.create({ data: { email: `${prefix}-admin@example.test`, name: 'Admin dashboard', role: 'ADMIN', passwordHash, emailVerifiedAt: new Date() } });
  await db.user.create({ data: { email: `${prefix}-customer@example.test`, name: 'Khách dashboard', role: 'CUSTOMER', passwordHash, emailVerifiedAt: new Date() } });

  admin = supertest.agent(server);
  customer = supertest.agent(server);
  guest = supertest.agent(server);

  const login = async (agent: Agent, email: string) => {
    const token = (await agent.get('/api/v1/auth/csrf').expect(200)).body.csrfToken as string;
    await agent.post('/api/v1/auth/login').set('Origin', origin).set('X-CSRF-Token', token).send({ email, password }).expect(200);
  };
  await login(admin, `${prefix}-admin@example.test`);
  await login(customer, `${prefix}-customer@example.test`);

  const activeCategory = await db.category.create({ data: { name: 'Áo thun', slug: `dash-active-${prefix}`, active: true } });
  await db.category.create({ data: { name: 'Danh mục tắt', slug: `dash-off-${prefix}`, active: false } });

  // Published product with 3 variants: healthy (10 avail), low stock (2 avail), out of stock (0 avail), plus 1 inactive variant (0 avail -> ignored).
  const published = await db.product.create({
    data: {
      name: 'Áo thun cơ bản', slug: `dash-pub-${prefix}`, description: '', categoryId: activeCategory.id,
      status: 'PUBLISHED', priceFrom: 200000,
      variants: {
        create: [
          { sku: `DASH-OK-${prefix}`.toUpperCase(), size: 'L', color: 'đen', price: 200000, active: true, inventory: { create: { onHand: 10, reserved: 0 } } },
          { sku: `DASH-LOW-${prefix}`.toUpperCase(), size: 'M', color: 'trắng', price: 200000, active: true, inventory: { create: { onHand: 4, reserved: 2 } } },
          { sku: `DASH-ZERO-${prefix}`.toUpperCase(), size: 'S', color: 'be', price: 200000, active: true, inventory: { create: { onHand: 1, reserved: 1 } } },
          { sku: `DASH-INACTIVE-${prefix}`.toUpperCase(), size: 'XL', color: 'xám', price: 200000, active: false, inventory: { create: { onHand: 0, reserved: 0 } } },
        ],
      },
    },
    include: { variants: true },
  });

  // Draft product with 0 stock must NOT inflate low-stock warnings.
  await db.product.create({
    data: {
      name: 'Áo nháp chưa bán', slug: `dash-draft-${prefix}`, description: '', categoryId: activeCategory.id,
      status: 'DRAFT', priceFrom: 300000,
      variants: {
        create: [{ sku: `DASH-DRAFT-${prefix}`.toUpperCase(), size: 'M', color: 'đen', price: 300000, active: true, inventory: { create: { onHand: 0, reserved: 0 } } }],
      },
    },
  });

  const variant = published.variants[0]!;
  const createOrder = (input: {
    code: string;
    status: 'PENDING' | 'CONFIRMED' | 'PACKING' | 'SHIPPED' | 'DELIVERED' | 'CANCELLED';
    totalVnd: number;
    createdAt: Date;
    deliveredAt?: Date;
    pendingCancelRequest?: boolean;
  }) => db.order.create({
    data: {
      code: input.code, status: input.status, source: 'WEB', userId: null,
      recipientName: `Khách ${input.code}`, phone: '0901234567', email: 'private@example.test',
      province: 'TP. Hồ Chí Minh', district: '', ward: 'Phường Bến Thành', addressLine: '12 Lê Lợi', note: 'Ghi chú riêng',
      method: 'COD', currency: 'VND', subtotalVnd: input.totalVnd - 30000, shippingFeeVnd: 30000, totalVnd: input.totalVnd,
      settingsVersion: 0, version: 0, createdAt: input.createdAt, deliveredAt: input.deliveredAt ?? null,
      items: { create: [{ variantId: variant.id, productName: published.name, sku: variant.sku, size: 'L', color: 'đen', unitPriceVnd: input.totalVnd - 30000, quantity: 1, lineTotalVnd: input.totalVnd - 30000 }] },
      history: { create: [{ fromStatus: null, toStatus: input.status, actorType: 'GUEST', actorId: null, version: 0 }] },
      ...(input.pendingCancelRequest ? { cancellationRequests: { create: [{ reason: 'Đổi ý mua mẫu khác', status: 'PENDING' }] } } : {}),
    },
  });

  // Inside 7d:
  await createOrder({ code: 'DASH-DEL-1', status: 'DELIVERED', totalVnd: 430000, createdAt: daysAgo(1), deliveredAt: daysAgo(1) });
  const pendingOrder = await createOrder({ code: 'DASH-PEN-1', status: 'PENDING', totalVnd: 230000, createdAt: daysAgo(0) });
  await createOrder({ code: 'DASH-PCK-1', status: 'PACKING', totalVnd: 330000, createdAt: daysAgo(2), pendingCancelRequest: true });
  await createOrder({ code: 'DASH-CAN-1', status: 'CANCELLED', totalVnd: 530000, createdAt: daysAgo(1) });

  // One permanently failed delivery (counted) and one retryable failed delivery (not counted).
  await db.notificationDelivery.createMany({
    data: [
      { orderId: pendingOrder.id, event: 'order.created.customer', recipient: 'dead@example.test', occurrenceKey: 'perm', status: 'FAILED', attempts: 5, nextAttemptAt: null },
      { orderId: pendingOrder.id, event: 'order.created.shop', recipient: 'retry@example.test', occurrenceKey: 'retry', status: 'FAILED', attempts: 1, nextAttemptAt: new Date(Date.now() + 60_000) },
    ],
  });

  // Inside 30d but outside 7d:
  await createOrder({ code: 'DASH-DEL-OLD', status: 'DELIVERED', totalVnd: 630000, createdAt: daysAgo(18), deliveredAt: daysAgo(18) });
  // Outside 30d (all time only):
  await createOrder({ code: 'DASH-DEL-ANC', status: 'DELIVERED', totalVnd: 830000, createdAt: daysAgo(45), deliveredAt: daysAgo(45) });
});

afterAll(async () => {
  await app?.close();
  await isolated?.cleanup();
});

describe('GET /api/v1/admin/dashboard (AD.2)', () => {
  it('blocks anonymous (401) and non-admin customers (403)', async () => {
    await guest.get('/api/v1/admin/dashboard').expect(401);
    await customer.get('/api/v1/admin/dashboard').expect(403);
  });

  it('rejects unsupported range values with 400', async () => {
    await admin.get('/api/v1/admin/dashboard').query({ range: '99d' }).expect(400);
  });

  it('computes honest revenue, operational alerts, catalog counts and privacy-safe recent orders for 7d, 30d and all', async () => {
    const res7 = await admin.get('/api/v1/admin/dashboard').query({ range: '7d' }).expect(200);
    const body7 = res7.body as DashboardResponse;

    expect(body7.range).toBe('7d');
    expect(body7.summary).toEqual({
      deliveredRevenueVnd: 430000,
      deliveredGoodsRevenueVnd: 400000,
      deliveredShippingFeeVnd: 30000,
      deliveredOrdersCount: 1,
      inProgressValueVnd: 560000, // 230000 + 330000
      inProgressOrdersCount: 2,
      cancelledOrdersCount: 1,
      totalOrdersCount: 4,
    });
    expect(body7.attention).toEqual({
      pendingOrdersCount: 1,
      packingOrdersCount: 1,
      pendingCancellationRequestsCount: 1,
      failedEmailDeliveriesCount: 1,
      openRefundObligationsCount: 0,
      lowStockVariantsCount: 2, // available 2 and 0 on PUBLISHED product only
      outOfStockVariantsCount: 1, // available 0
    });
    expect(body7.catalog).toEqual({
      publishedProductsCount: 1,
      draftProductsCount: 1,
      activeCategoriesCount: 1,
    });
    expect(body7.revenueSeries).toHaveLength(7);
    expect(body7.revenueSeries.reduce((sum, day) => sum + day.deliveredRevenueVnd, 0)).toBe(430000);
    expect(body7.revenueSeries.reduce((sum, day) => sum + day.orderValueVnd, 0)).toBe(990000); // excludes cancelled 530k

    // Low stock list sorted lowest available first, excluding DRAFT & inactive variants.
    expect(body7.lowStockItems.map((item) => item.available)).toEqual([0, 2]);

    // Recent orders prioritize pending cancellation request first, exclude DELIVERED/CANCELLED, and strip private fields.
    expect(body7.recentOrders.length).toBeGreaterThan(0);
    expect(body7.recentOrders[0]!['code']).toBe('DASH-PCK-1');
    expect(body7.recentOrders[0]!['hasPendingCancellationRequest']).toBe(true);
    for (const row of body7.recentOrders) {
      expect(['PENDING', 'CONFIRMED', 'PACKING', 'SHIPPED']).toContain(row['status']);
      expect(row).not.toHaveProperty('phone');
      expect(row).not.toHaveProperty('email');
      expect(row).not.toHaveProperty('addressLine');
      expect(row).not.toHaveProperty('lookupTokenHash');
      expect(row).not.toHaveProperty('note');
    }

    const res30 = await admin.get('/api/v1/admin/dashboard').query({ range: '30d' }).expect(200);
    const body30 = res30.body as DashboardResponse;
    expect(body30.summary.deliveredRevenueVnd).toBe(1060000); // 430k + 630k
    expect(body30.summary.deliveredOrdersCount).toBe(2);
    expect(body30.revenueSeries).toHaveLength(30);

    const resAll = await admin.get('/api/v1/admin/dashboard').query({ range: 'all' }).expect(200);
    const bodyAll = resAll.body as DashboardResponse;
    expect(bodyAll.summary.deliveredRevenueVnd).toBe(1890000); // 430k + 630k + 830k
    expect(bodyAll.summary.deliveredOrdersCount).toBe(3);
  });
});
