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
const password = 'pay-test-password-123!';

let app: Awaited<ReturnType<typeof createApplication>>;
let db: PrismaService;
let isolated: Awaited<ReturnType<typeof createIsolatedTestDatabase>> | undefined;
let server: Server;
let admin: Agent;
let adminCsrf: string;
let guest: Agent;
let guestCsrf: string;
let variantId: string;

const makeKey = (label: string) => `pay-${label}-${randomUUID()}`.slice(0, 80);

async function createBankOrderViaCheckout(quantity = 1, phone = '0911000001') {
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
      contact: { name: 'Khách Chuyển Khoản', phone },
      address: { province: 'TP.HCM', district: 'Quận 1', ward: 'Bến Nghé', addressLine: '123 Lê Lợi' },
    })
    .expect(201);

  const orderRow = await db.order.findUniqueOrThrow({ where: { code: createRes.body.order.code } });
  return {
    id: orderRow.id,
    code: orderRow.code,
    totalVnd: Number(orderRow.totalVnd),
    bankDeadlineAt: orderRow.bankDeadlineAt,
    lookupToken: createRes.body.lookupToken as string,
  };
}

beforeAll(async () => {
  isolated = await createIsolatedTestDatabase(process.env.DATABASE_URL!, 'payments');
  process.env.DATABASE_URL = isolated.databaseUrl;
  app = await createApplication(readEnvironment({ ...process.env, APP_ORIGIN: origin }));
  await app.listen(0, '127.0.0.1');
  db = app.get(PrismaService);
  server = app.getHttpServer() as Server;

  const prefix = randomUUID().slice(0, 6);
  const passwordHash = await hash(password);
  await db.user.create({
    data: {
      email: `${prefix}-admin@example.test`,
      name: 'Admin Payments',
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
    data: { name: 'Áo', slug: `pay-cat-${prefix}`, active: true },
  });
  const product = await db.product.create({
    data: {
      name: 'Áo thun VietQR',
      slug: `pay-prod-${prefix}`,
      description: 'Test',
      categoryId: category.id,
      status: 'PUBLISHED',
      priceFrom: 70000,
    },
  });
  const variant = await db.variant.create({
    data: {
      productId: product.id,
      sku: `PAY-SKU-${prefix.toUpperCase()}`,
      size: 'M',
      color: 'Trắng',
      price: 70000,
      active: true,
      inventory: { create: { onHand: 50, reserved: 0 } },
    },
  });
  variantId = variant.id;
});

afterAll(async () => {
  await app?.close();
  await isolated?.cleanup();
});

describe('Payments ledger, VietQR, Refunds & COD reconciliation', () => {
  it('supports bank transfer checkout with bankDeadlineAt, local VietQR SVG, partial payment, duplicate 409, and confirm gating', async () => {
    const publicSettings = await guest.get('/api/v1/shop-settings/public').expect(200);
    expect(publicSettings.body.bankTransferAvailable).toBe(true);

    const order = await createBankOrderViaCheckout(1, '0911000001');
    expect(order.totalVnd).toBe(100000);
    expect(order.bankDeadlineAt).not.toBeNull();

    // Guest lookup/view returns paymentSummary and local VietQR SVG data URL
    const guestView = await guest
      .get(`/api/v1/orders/${order.code}`)
      .set('X-Order-Token', order.lookupToken)
      .expect(200);
    expect(guestView.body.order.paymentSummary.paymentStatus).toBe('UNPAID');
    expect(guestView.body.order.vietQr).toBeTruthy();
    expect(guestView.body.order.vietQr.svgDataUrl).toMatch(/^data:image\/svg\+xml;utf8,/);
    expect(guestView.body.order.vietQr.amountVnd).toBe(100000);
    expect(guestView.body.order.vietQr.content).toBe(order.code);

    // Confirming unpaid bank order fails
    await admin
      .post(`/api/v1/admin/orders/${order.id}/confirm`)
      .set('Origin', origin)
      .set('X-CSRF-Token', adminCsrf)
      .set('Idempotency-Key', makeKey('confirm-unpaid'))
      .send({ expectedVersion: 0 })
      .expect(409);

    // Partial payment (40,000) keeps status PARTIALLY_PAID and confirm still fails
    const partialRes = await admin
      .post(`/api/v1/admin/orders/${order.id}/payments`)
      .set('Origin', origin)
      .set('X-CSRF-Token', adminCsrf)
      .send({ amountVnd: 40000, reference: 'ft 001  abc' })
      .expect(201);
    expect(partialRes.body.summary.paymentStatus).toBe('PARTIALLY_PAID');
    expect(partialRes.body.summary.allocatedVnd).toBe(40000);
    expect(partialRes.body.summary.remainingVnd).toBe(60000);

    // Duplicate normalized reference returns 409
    const dupRes = await admin
      .post(`/api/v1/admin/orders/${order.id}/payments`)
      .set('Origin', origin)
      .set('X-CSRF-Token', adminCsrf)
      .send({ amountVnd: 60000, reference: 'FT 001 ABC' })
      .expect(409);
    expect(dupRes.body.code).toBe('DUPLICATE_PAYMENT_REFERENCE');

    await admin
      .post(`/api/v1/admin/orders/${order.id}/confirm`)
      .set('Origin', origin)
      .set('X-CSRF-Token', adminCsrf)
      .set('Idempotency-Key', makeKey('confirm-partial'))
      .send({ expectedVersion: 0 })
      .expect(409);

    // Remaining payment (60,000) reaches PAID and clears VietQR
    const fullRes = await admin
      .post(`/api/v1/admin/orders/${order.id}/payments`)
      .set('Origin', origin)
      .set('X-CSRF-Token', adminCsrf)
      .send({ amountVnd: 60000, reference: 'FT 002 DEF' })
      .expect(201);
    expect(fullRes.body.summary.paymentStatus).toBe('PAID');
    expect(fullRes.body.summary.remainingVnd).toBe(0);
    expect(fullRes.body.vietQr).toBeNull();

    // Now confirm succeeds
    const confirmRes = await admin
      .post(`/api/v1/admin/orders/${order.id}/confirm`)
      .set('Origin', origin)
      .set('X-CSRF-Token', adminCsrf)
      .set('Idempotency-Key', makeKey('confirm-paid'))
      .send({ expectedVersion: 0 })
      .expect(200);
    expect(confirmRes.body.status).toBe('CONFIRMED');
  });

  it('handles overpayment (120k on 100k due), cancellation obligation (ONLY 100k), and refund lifecycle', async () => {
    const order = await createBankOrderViaCheckout(1, '0911000002');

    // Pay 120,000 on 100,000 due -> 100k allocated, 20k OVERPAYMENT obligation
    const overpayRes = await admin
      .post(`/api/v1/admin/orders/${order.id}/payments`)
      .set('Origin', origin)
      .set('X-CSRF-Token', adminCsrf)
      .send({ amountVnd: 120000, reference: 'FT OVERPAY 120' })
      .expect(201);

    expect(overpayRes.body.summary.paymentStatus).toBe('PAID');
    expect(overpayRes.body.summary.allocatedVnd).toBe(100000);
    expect(overpayRes.body.summary.receivedVnd).toBe(120000);
    expect(overpayRes.body.summary.refundObligationVnd).toBe(20000);
    expect(overpayRes.body.obligations).toHaveLength(1);
    expect(overpayRes.body.obligations[0].reason).toBe('OVERPAYMENT');
    expect(overpayRes.body.obligations[0].amountVnd).toBe(20000);

    // Cancel order -> creates ONLY 100,000 ORDER_CANCELLED obligation (total 120,000, never 140,000!)
    await admin
      .post(`/api/v1/admin/orders/${order.id}/cancel`)
      .set('Origin', origin)
      .set('X-CSRF-Token', adminCsrf)
      .set('Idempotency-Key', makeKey('cancel-overpaid'))
      .send({ expectedVersion: 0, reason: 'Khách đổi ý' })
      .expect(200);

    const ledgerAfterCancel = await admin
      .get(`/api/v1/admin/orders/${order.id}/payments`)
      .expect(200);

    expect(ledgerAfterCancel.body.summary.refundObligationVnd).toBe(120000);
    const cancelOb = ledgerAfterCancel.body.obligations.find(
      (ob: { reason: string }) => ob.reason === 'ORDER_CANCELLED',
    );
    expect(cancelOb).toBeTruthy();
    expect(cancelOb.amountVnd).toBe(100000);

    // Dashboard reports open refund obligations
    const dashboardRes = await admin.get('/api/v1/admin/dashboard?range=7d').expect(200);
    expect(dashboardRes.body.attention.openRefundObligationsCount).toBeGreaterThanOrEqual(2);

    // Refuse over-refunding the 20k obligation
    const overpayOb = ledgerAfterCancel.body.obligations.find(
      (ob: { reason: string }) => ob.reason === 'OVERPAYMENT',
    );
    await admin
      .post('/api/v1/admin/refunds')
      .set('Origin', origin)
      .set('X-CSRF-Token', adminCsrf)
      .send({ obligationId: overpayOb.id, amountVnd: 25000 })
      .expect(409);

    // Refund lifecycle: PENDING -> PROCESSING -> SUCCEEDED fulfills the obligation
    const refundCreated = await admin
      .post('/api/v1/admin/refunds')
      .set('Origin', origin)
      .set('X-CSRF-Token', adminCsrf)
      .send({ obligationId: overpayOb.id, amountVnd: 20000, reference: 'REF-001' })
      .expect(201);
    const refundId = refundCreated.body.obligations
      .find((ob: { id: string }) => ob.id === overpayOb.id)
      .refunds[0].id as string;

    await admin
      .patch(`/api/v1/admin/refunds/${refundId}/status`)
      .set('Origin', origin)
      .set('X-CSRF-Token', adminCsrf)
      .send({ status: 'PROCESSING' })
      .expect(200);

    const succeeded = await admin
      .patch(`/api/v1/admin/refunds/${refundId}/status`)
      .set('Origin', origin)
      .set('X-CSRF-Token', adminCsrf)
      .send({ status: 'SUCCEEDED', reference: 'REF-001-DONE' })
      .expect(200);

    const updatedOb = succeeded.body.obligations.find((ob: { id: string }) => ob.id === overpayOb.id);
    expect(updatedOb.status).toBe('FULFILLED');
    expect(succeeded.body.summary.refundedVnd).toBe(20000);
    expect(succeeded.body.summary.openRefundObligationVnd).toBe(100000);
  });

  it('records PAYMENT_AFTER_CANCELLATION with 0 allocation and full refund obligation', async () => {
    const order = await createBankOrderViaCheckout(1, '0911000003');
    await admin
      .post(`/api/v1/admin/orders/${order.id}/cancel`)
      .set('Origin', origin)
      .set('X-CSRF-Token', adminCsrf)
      .set('Idempotency-Key', makeKey('cancel-before-pay'))
      .send({ expectedVersion: 0, reason: 'Hủy trước khi chuyển khoản' })
      .expect(200);

    const afterCancel = await admin
      .post(`/api/v1/admin/orders/${order.id}/payments`)
      .set('Origin', origin)
      .set('X-CSRF-Token', adminCsrf)
      .send({ amountVnd: 100000, reference: 'FT AFTER CANCEL' })
      .expect(201);

    expect(afterCancel.body.summary.allocatedVnd).toBe(0);
    expect(afterCancel.body.summary.paymentStatus).toBe('UNPAID');
    expect(afterCancel.body.summary.refundObligationVnd).toBe(100000);
    expect(afterCancel.body.payments[0].exceptionKind).toBe('PAYMENT_AFTER_CANCELLATION');
    expect(afterCancel.body.obligations[0].reason).toBe('PAYMENT_AFTER_CANCELLATION');
  });

  it('reconciles COD payment on DELIVERED order', async () => {
    const quoteRes = await guest
      .post('/api/v1/checkout/quote')
      .set('Origin', origin)
      .set('X-CSRF-Token', guestCsrf)
      .send({ method: 'COD', items: [{ variantId, quantity: 1 }] })
      .expect(201);

    const createRes = await guest
      .post('/api/v1/orders')
      .set('Origin', origin)
      .set('X-CSRF-Token', guestCsrf)
      .set('Idempotency-Key', makeKey('create-cod'))
      .send({
        quoteId: quoteRes.body.quoteId,
        method: 'COD',
        items: [{ variantId, quantity: 1 }],
        contact: { name: 'Khách COD', phone: '0911000004' },
        address: { province: 'TP.HCM', district: 'Quận 1', ward: 'Bến Nghé', addressLine: '123 Lê Lợi' },
      })
      .expect(201);

    const order = await db.order.findUniqueOrThrow({ where: { code: createRes.body.order.code } });
    // Move COD order to DELIVERED directly for reconciliation verification
    await db.order.update({ where: { id: order.id }, data: { status: 'DELIVERED', deliveredAt: new Date() } });

    const codRes = await admin
      .post(`/api/v1/admin/orders/${order.id}/payments`)
      .set('Origin', origin)
      .set('X-CSRF-Token', adminCsrf)
      .send({ amountVnd: Number(order.totalVnd), reference: 'COD-GHN-001' })
      .expect(201);

    expect(codRes.body.summary.paymentStatus).toBe('PAID');
    expect(codRes.body.payments[0].receivingAccount).toBe('COD');
    expect(codRes.body.payments[0].exceptionKind).toBe('NONE');
  });
});
