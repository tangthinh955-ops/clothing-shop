import { createIsolatedTestDatabase } from '../../../tools/test-database.mjs';
import { randomUUID } from 'node:crypto';
import type { Server } from 'node:http';
import { hash } from 'argon2';
import supertest, { type Agent } from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApplication } from '../dist/application.js';
import { readEnvironment } from '../dist/config/environment.js';
import { PaymentExpiryService } from '../dist/modules/payments/payment-expiry.service.js';
import { PrismaService } from '../dist/modules/prisma/prisma.service.js';

const origin = 'http://localhost:5173';
const password = 'exp-test-password-123!';

let app: Awaited<ReturnType<typeof createApplication>>;
let db: PrismaService;
let expiry: PaymentExpiryService;
let isolated: Awaited<ReturnType<typeof createIsolatedTestDatabase>> | undefined;
let server: Server;
let admin: Agent;
let adminCsrf: string;
let guest: Agent;
let guestCsrf: string;
let variantId: string;

const makeKey = (label: string) => `exp-${label}-${randomUUID()}`.slice(0, 80);

async function createBankOrder(quantity = 2, phone = '0922000001') {
  const quoteRes = await guest
    .post('/api/v1/checkout/quote')
    .set('Origin', origin)
    .set('X-CSRF-Token', guestCsrf)
    .send({ method: 'BANK_TRANSFER', items: [{ variantId, quantity }] })
    .expect(201);

  const createRes = await guest
    .post('/api/v1/orders')
    .set('Origin', origin)
    .set('X-CSRF-Token', guestCsrf)
    .set('Idempotency-Key', makeKey('create'))
    .send({
      quoteId: quoteRes.body.quoteId,
      method: 'BANK_TRANSFER',
      items: [{ variantId, quantity }],
      contact: { name: 'Khách Hết Hạn', phone },
      address: { province: 'TP.HCM', district: 'Quận 1', ward: 'Bến Nghé', addressLine: '123 Lê Lợi' },
    })
    .expect(201);

  return db.order.findUniqueOrThrow({ where: { code: createRes.body.order.code } });
}

beforeAll(async () => {
  isolated = await createIsolatedTestDatabase(process.env.DATABASE_URL!, 'payexp');
  process.env.DATABASE_URL = isolated.databaseUrl;
  app = await createApplication(readEnvironment({ ...process.env, APP_ORIGIN: origin }));
  await app.listen(0, '127.0.0.1');
  db = app.get(PrismaService);
  expiry = app.get(PaymentExpiryService);
  server = app.getHttpServer() as Server;

  const prefix = randomUUID().slice(0, 6);
  const passwordHash = await hash(password);
  await db.user.create({
    data: {
      email: `${prefix}-admin@example.test`,
      name: 'Admin Expiry',
      role: 'ADMIN',
      passwordHash,
      emailVerifiedAt: new Date(),
    },
  });

  admin = supertest.agent(server);
  guest = supertest.agent(server);

  const loginCsrf = (await admin.get('/api/v1/auth/csrf').expect(200)).body.csrfToken as string;
  await admin
    .post('/api/v1/auth/login')
    .set('Origin', origin)
    .set('X-CSRF-Token', loginCsrf)
    .send({ email: `${prefix}-admin@example.test`, password })
    .expect(200);
  adminCsrf = (await admin.get('/api/v1/auth/csrf').expect(200)).body.csrfToken as string;
  guestCsrf = (await guest.get('/api/v1/auth/csrf').expect(200)).body.csrfToken as string;

  await admin
    .patch('/api/v1/admin/settings')
    .set('Origin', origin)
    .set('X-CSRF-Token', adminCsrf)
    .set('Idempotency-Key', makeKey('settings'))
    .send({
      shippingFeeVnd: 30000,
      bankDeadlineMinutes: 60,
      bankName: 'Vietcombank',
      bankBin: '970436',
      bankAccountNumber: '001234567890',
      bankAccountName: 'SHOP QUAN AO TEST',
      expectedVersion: 0,
    })
    .expect(200);

  const category = await db.category.create({
    data: { name: 'Quần', slug: `exp-cat-${prefix}`, active: true },
  });
  const product = await db.product.create({
    data: {
      name: 'Quần jean hết hạn',
      slug: `exp-prod-${prefix}`,
      description: 'Test',
      categoryId: category.id,
      status: 'PUBLISHED',
      priceFrom: 100000,
    },
  });
  const variant = await db.variant.create({
    data: {
      productId: product.id,
      sku: `EXP-SKU-${prefix.toUpperCase()}`,
      size: 'L',
      color: 'Xanh',
      price: 100000,
      active: true,
      inventory: { create: { onHand: 10, reserved: 0 } },
    },
  });
  variantId = variant.id;
});

afterAll(async () => {
  await app?.close();
  await isolated?.cleanup();
});

describe('Bank transfer order expiry & late payment', () => {
  it('cancels overdue unpaid bank order, sets PAYMENT_EXPIRED, and releases reserved stock', async () => {
    const order = await createBankOrder(3, '0922000001');
    const beforeExpiry = await db.inventory.findUniqueOrThrow({ where: { variantId } });
    expect(beforeExpiry.reserved).toBe(3);

    // Move deadline to the past
    await db.order.update({
      where: { id: order.id },
      data: { bankDeadlineAt: new Date(Date.now() - 5 * 60_000) },
    });

    const expiredCount = await expiry.expireOverdueBankOrders();
    expect(expiredCount).toBe(1);

    const updated = await db.order.findUniqueOrThrow({ where: { id: order.id } });
    expect(updated.status).toBe('CANCELLED');
    expect(updated.cancelReason).toBe('PAYMENT_EXPIRED');

    const afterExpiry = await db.inventory.findUniqueOrThrow({ where: { variantId } });
    expect(afterExpiry.reserved).toBe(0);
    expect(afterExpiry.onHand).toBe(10);
  });

  it('records LATE_PAYMENT with 0 allocation and full refund obligation on un-swept overdue PENDING order', async () => {
    const order = await createBankOrder(1, '0922000002');
    await db.order.update({
      where: { id: order.id },
      data: { bankDeadlineAt: new Date(Date.now() - 5 * 60_000) },
    });

    const lateRes = await admin
      .post(`/api/v1/admin/orders/${order.id}/payments`)
      .set('Origin', origin)
      .set('X-CSRF-Token', adminCsrf)
      .send({ amountVnd: Number(order.totalVnd), reference: 'FT LATE PAY 01' })
      .expect(201);

    expect(lateRes.body.summary.allocatedVnd).toBe(0);
    expect(lateRes.body.summary.paymentStatus).toBe('UNPAID');
    expect(lateRes.body.payments[0].exceptionKind).toBe('LATE_PAYMENT');
    expect(lateRes.body.obligations[0].reason).toBe('LATE_PAYMENT');
    expect(lateRes.body.obligations[0].amountVnd).toBe(Number(order.totalVnd));

    // Confirm must still fail because order is past deadline and unallocated
    await admin
      .post(`/api/v1/admin/orders/${order.id}/confirm`)
      .set('Origin', origin)
      .set('X-CSRF-Token', adminCsrf)
      .set('Idempotency-Key', makeKey('confirm-late'))
      .send({ expectedVersion: 0 })
      .expect(409);
  });
});
