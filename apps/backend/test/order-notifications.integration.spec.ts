import { createIsolatedTestDatabase } from '../../../tools/test-database.mjs';
import { Logger } from '@nestjs/common';
import { randomInt, randomUUID } from 'node:crypto';
import type { Server } from 'node:http';
import { hash } from 'argon2';
import supertest, { type Agent } from 'supertest';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { createApplication } from '../dist/application.js';
import { readEnvironment } from '../dist/config/environment.js';
import { MailService } from '../dist/modules/mail/mail.service.js';
import { OrderNotificationsService } from '../dist/modules/orders/order-notifications.service.js';
import { PrismaService } from '../dist/modules/prisma/prisma.service.js';

// M4.10.1.1 shop notice: a new order records one delivery per active admin inside its transaction and
// sends after commit, so mail can never fail, slow down or duplicate the order itself.

const origin = 'http://localhost:5173';
const RECIPIENT = 'Nguyễn Khách Riêng';
const ADDRESS = '12 Nguyễn Huệ Riêng';
const CUSTOMER_EMAIL = 'khach-rieng@example.test';
const NOTE = 'Ghi chú riêng của khách';

let app: Awaited<ReturnType<typeof createApplication>>;
let db: PrismaService;
let mail: MailService;
let isolated: Awaited<ReturnType<typeof createIsolatedTestDatabase>> | undefined;
let server: Server;
let guest: Agent;
let categoryId = '';
let adminA = '';
let adminB = '';
let disabledAdmin = '';
let customerUser = '';

const testPhone = () => `09${randomInt(10000000, 99999999)}`;
const ip = () => `10.${randomInt(1, 250)}.${randomInt(1, 250)}.${randomInt(1, 250)}`;
const orderKey = () => `notice-${randomUUID()}`;

async function makeVariant(onHand: number) {
  const product = await db.product.create({ data: { name: 'Áo báo đơn', slug: `notice-${randomUUID()}`, description: '', categoryId,
    status: 'PUBLISHED', priceFrom: 200000, variants: { create: [
      { sku: `NTC-${randomUUID()}`.toUpperCase().slice(0, 64), size: 'M', color: 'đen', price: 200000, active: true,
        inventory: { create: { onHand, reserved: 0 } } }] } }, include: { variants: true } });
  return product.variants[0]!.id;
}

async function csrf() {
  return (await guest.get('/api/v1/auth/csrf').expect(200)).body.csrfToken as string;
}

/** A valid order command against a fresh quote; send it with place() as often as a test needs. */
async function prepareOrder(onHand = 5, quantity = 2, email: string | null = null) {
  const variantId = await makeVariant(onHand);
  const items = [{ variantId, quantity }];
  // The token comes first: the agent attaches its session cookie when the request is created.
  const token = await csrf();
  const quote = await guest.post('/api/v1/checkout/quote').set('X-CSRF-Token', token).set('Origin', origin)
    .send({ items, method: 'COD' }).expect(201);
  return { variantId, key: orderKey(), xff: ip(), body: { quoteId: quote.body.quoteId as string, items, method: 'COD', note: NOTE,
    contact: { name: RECIPIENT, phone: testPhone(), ...(email !== null ? { email } : {}) },
    address: { province: 'TP. Hồ Chí Minh', district: '', ward: 'Phường Bến Nghé', addressLine: ADDRESS } } };
}

async function place(order: Awaited<ReturnType<typeof prepareOrder>>) {
  const token = await csrf();
  return guest.post('/api/v1/orders').set('X-CSRF-Token', token).set('Origin', origin)
    .set('X-Forwarded-For', order.xff).set('Idempotency-Key', order.key).send(order.body);
}

const orderIdOf = async (code: string) => (await db.order.findUniqueOrThrow({ where: { code }, select: { id: true } })).id;
const deliveriesOf = async (code: string) => db.notificationDelivery.findMany({ where: { orderId: await orderIdOf(code) }, orderBy: { recipient: 'asc' } });
const codeOf = (response: supertest.Response) => (response.body as { order: { code: string } }).order.code;

/** The background send has settled once no delivery of the order is waiting or in flight. */
async function settled(code: string) {
  await vi.waitFor(async () => {
    const rows = await deliveriesOf(code);
    expect(rows.every((row) => row.status === 'SENT' || row.status === 'FAILED')).toBe(true);
  }, { timeout: 5000 });
  return deliveriesOf(code);
}

beforeAll(async () => {
  isolated = await createIsolatedTestDatabase(process.env.DATABASE_URL!, 'notice');
  process.env.DATABASE_URL = isolated.databaseUrl;
  app = await createApplication(readEnvironment({ ...process.env, APP_ORIGIN: origin, TRUST_PROXY: '1' }));
  await app.listen(0, '127.0.0.1');
  db = app.get(PrismaService);
  mail = app.get(MailService);
  server = app.getHttpServer() as Server;
  guest = supertest.agent(server);
  await db.shopSettings.create({ data: { id: 'default', shippingFeeVnd: 30000, bankDeadlineMinutes: 120 } });
  categoryId = (await db.category.create({ data: { name: 'Danh mục báo đơn', slug: `notice-${randomUUID()}`, active: true } })).id;
  const prefix = randomUUID();
  const passwordHash = await hash('notice-only-password-123!');
  adminA = `${prefix}-a@example.test`;
  adminB = `${prefix}-b@example.test`;
  disabledAdmin = `${prefix}-disabled@example.test`;
  customerUser = `${prefix}-customer@example.test`;
  await db.user.createMany({ data: [
    { email: adminA, name: 'Admin A', role: 'ADMIN', passwordHash, emailVerifiedAt: new Date() },
    { email: adminB, name: 'Admin B', role: 'ADMIN', passwordHash, emailVerifiedAt: new Date() },
    { email: disabledAdmin, name: 'Admin khóa', role: 'ADMIN', passwordHash, emailVerifiedAt: new Date(), disabledAt: new Date() },
    { email: customerUser, name: 'Khách', role: 'CUSTOMER', passwordHash, emailVerifiedAt: new Date() },
  ] });
});

afterEach(() => vi.restoreAllMocks());

afterAll(async () => {
  try { if (app) await app.close(); } finally { await isolated?.cleanup(); }
});

describe('shop notice for a new order (M4.10.1.1)', () => {
  it('sends one notice to each active admin, and to nobody else', async () => {
    const send = vi.spyOn(mail, 'sendOrderNotice').mockResolvedValue(true);
    const response = await place(await prepareOrder());
    expect(response.status, JSON.stringify(response.body).slice(0, 300)).toBe(201);
    const rows = await settled(codeOf(response));
    expect(rows.map((row) => row.recipient).sort()).toEqual([adminA, adminB].sort());
    for (const row of rows) {
      expect(row).toMatchObject({ event: 'order.created.shop', status: 'SENT', attempts: 1 });
      expect(row.sentAt).toBeInstanceOf(Date);
    }
    expect(send.mock.calls.map(([to]) => to).sort()).toEqual([adminA, adminB].sort());
  });

  it('says what the shop needs and links to the order, with no customer data or token', async () => {
    const send = vi.spyOn(mail, 'sendOrderNotice').mockResolvedValue(true);
    const order = await prepareOrder();
    const response = await place(order);
    const code = codeOf(response);
    await settled(code);
    const [, subject, text] = send.mock.calls[0]!;
    expect(subject).toBe(`Đơn mới ${code} | ADECY`);
    expect(text).toContain(code);
expect(text).toContain('Số sản phẩm: 2');
    expect(text).toMatch(/430\.000/);
    expect(text).toContain('COD');
    expect(text).toContain(`${origin}/admin/orders/${await orderIdOf(code)}`);
    const everything = `${subject}\n${text}`;
    for (const secret of [RECIPIENT, order.body.contact.phone, ADDRESS, CUSTOMER_EMAIL, NOTE, 'Bến Nghé',
      (response.body as { lookupToken: string }).lookupToken]) {
      expect(everything).not.toContain(secret);
    }
  });

  it.each([
    ['refuses the mail', () => Promise.resolve(false)],
    ['throws', () => Promise.reject(new Error('provider down'))],
  ])('keeps the order and records the failure when the provider %s', async (_label, outcome) => {
    vi.spyOn(mail, 'sendOrderNotice').mockImplementation(outcome);
    const order = await prepareOrder();
    const response = await place(order);
    expect(response.status).toBe(201);
    const rows = await settled(codeOf(response));
    for (const row of rows) expect(row).toMatchObject({ status: 'FAILED', attempts: 1, sentAt: null });
    expect(await db.order.findUniqueOrThrow({ where: { code: codeOf(response) } })).toMatchObject({ status: 'PENDING' });
    expect(await db.inventory.findUniqueOrThrow({ where: { variantId: order.variantId } })).toMatchObject({ onHand: 5, reserved: 2 });
  });

  it('does not make the customer wait for a mail that hangs', async () => {
    vi.spyOn(mail, 'sendOrderNotice').mockImplementation(() => new Promise<boolean>(() => undefined));
    const response = await place(await prepareOrder());
    expect(response.status).toBe(201);
    await vi.waitFor(async () => {
      expect((await deliveriesOf(codeOf(response))).some((row) => row.status === 'SENDING')).toBe(true);
    }, { timeout: 5000 });
  });

  it('does not send again when the same key is replayed', async () => {
    const send = vi.spyOn(mail, 'sendOrderNotice').mockResolvedValue(true);
    const order = await prepareOrder();
    const first = await place(order);
    expect(first.status).toBe(201);
    await settled(codeOf(first));
    const replay = await place(order);
    expect(replay.status).toBe(201);
    expect((replay.body as { replay?: boolean }).replay).toBe(true);
    expect(codeOf(replay)).toBe(codeOf(first));
    await new Promise((resolve) => { setTimeout(resolve, 200); });
    expect(send).toHaveBeenCalledTimes(2);
    expect(await deliveriesOf(codeOf(first))).toHaveLength(2);
  });

  it('sends once when the same key races', async () => {
    const send = vi.spyOn(mail, 'sendOrderNotice').mockResolvedValue(true);
    const order = await prepareOrder();
    const [left, right] = await Promise.all([place(order), place(order)]);
    expect([left.status, right.status]).toEqual([201, 201]);
    expect(codeOf(left)).toBe(codeOf(right));
    await settled(codeOf(left));
    await new Promise((resolve) => { setTimeout(resolve, 200); });
    expect(send).toHaveBeenCalledTimes(2);
    expect(await db.order.count({ where: { code: codeOf(left) } })).toBe(1);
  });

  it('sends nothing for an order that did not commit', async () => {
    const send = vi.spyOn(mail, 'sendOrderNotice').mockResolvedValue(true);
    const before = await db.notificationDelivery.count();
    const order = await prepareOrder(5, 2);
    await db.inventory.update({ where: { variantId: order.variantId }, data: { reserved: 5 } });
    expect((await place(order)).status).toBe(409);
    await new Promise((resolve) => { setTimeout(resolve, 200); });
    expect(send).not.toHaveBeenCalled();
    expect(await db.notificationDelivery.count()).toBe(before);
  });

  it('still takes the order when the shop has no active admin', async () => {
    const send = vi.spyOn(mail, 'sendOrderNotice').mockResolvedValue(true);
    const active = [adminA, adminB];
    await db.user.updateMany({ where: { email: { in: active } }, data: { disabledAt: new Date() } });
    try {
      const response = await place(await prepareOrder());
      expect(response.status).toBe(201);
      await new Promise((resolve) => { setTimeout(resolve, 200); });
      expect(await deliveriesOf(codeOf(response))).toHaveLength(0);
      expect(send).not.toHaveBeenCalled();
    } finally {
      await db.user.updateMany({ where: { email: { in: active } }, data: { disabledAt: null } });
    }
  });

  describe('when the customer cancels (M4.4.3)', () => {
    const REASON = 'Lý do riêng 0987654321 của khách';

    async function cancelPlaced(response: supertest.Response, version = 0, key = orderKey()) {
      const token = await csrf();
      return guest.post(`/api/v1/orders/${codeOf(response)}/cancel`).set('X-CSRF-Token', token).set('Origin', origin).set('X-Forwarded-For', ip())
        .set('X-Order-Token', (response.body as { lookupToken: string }).lookupToken).set('Idempotency-Key', key)
        .send({ expectedVersion: version, reason: REASON });
    }
    const cancelNotices = async (code: string) => db.notificationDelivery.findMany({
      where: { orderId: await orderIdOf(code), event: 'order.cancelled.shop' } });

    async function settledCancelNotices(code: string) {
      await vi.waitFor(async () => {
        const rows = await cancelNotices(code);
        expect(rows.length).toBeGreaterThan(0);
        expect(rows.every((row) => row.status === 'SENT' || row.status === 'FAILED')).toBe(true);
      }, { timeout: 5000 });
      return cancelNotices(code);
    }

    it('tells each active admin, without the reason or customer data', async () => {
      const send = vi.spyOn(mail, 'sendOrderNotice').mockResolvedValue(true);
      const placed = await place(await prepareOrder());
      const code = codeOf(placed);
      await settled(code);
      send.mockClear();
      expect((await cancelPlaced(placed)).status).toBe(200);
      const rows = await settledCancelNotices(code);
      expect(rows.map((row) => row.recipient).sort()).toEqual([adminA, adminB].sort());
      for (const row of rows) expect(row).toMatchObject({ status: 'SENT', attempts: 1 });
      expect(send.mock.calls.map(([to]) => to).sort()).toEqual([adminA, adminB].sort());
      const [, subject, text] = send.mock.calls[0]!;
      expect(subject).toContain(code);
      expect(text).toContain(code);
      expect(text).toContain(`${origin}/admin/orders/${await orderIdOf(code)}`);
      for (const secret of [REASON, '0987654321', RECIPIENT, ADDRESS, CUSTOMER_EMAIL, NOTE]) expect(`${subject}\n${text}`).not.toContain(secret);
    });

    it('does not send again when the same key is replayed', async () => {
      const send = vi.spyOn(mail, 'sendOrderNotice').mockResolvedValue(true);
      const placed = await place(await prepareOrder());
      await settled(codeOf(placed));
      send.mockClear();
      const key = orderKey();
      expect((await cancelPlaced(placed, 0, key)).status).toBe(200);
      await settledCancelNotices(codeOf(placed));
      expect((await cancelPlaced(placed, 0, key)).status).toBe(200);
      await new Promise((resolve) => { setTimeout(resolve, 200); });
      expect(send).toHaveBeenCalledTimes(2);
      expect(await cancelNotices(codeOf(placed))).toHaveLength(2);
    });

    it('keeps the cancellation when the mail fails', async () => {
      const send = vi.spyOn(mail, 'sendOrderNotice').mockResolvedValue(true);
      const order = await prepareOrder();
      const placed = await place(order);
      await settled(codeOf(placed));
      send.mockRejectedValue(new Error('provider down'));
      expect((await cancelPlaced(placed)).status).toBe(200);
      for (const row of await settledCancelNotices(codeOf(placed))) expect(row).toMatchObject({ status: 'FAILED', attempts: 1 });
      expect(await db.order.findUniqueOrThrow({ where: { code: codeOf(placed) } })).toMatchObject({ status: 'CANCELLED' });
      expect(await db.inventory.findUniqueOrThrow({ where: { variantId: order.variantId } })).toMatchObject({ onHand: 5, reserved: 0 });
    });

    it('sends nothing for a refused cancellation', async () => {
      const send = vi.spyOn(mail, 'sendOrderNotice').mockResolvedValue(true);
      const placed = await place(await prepareOrder());
      await settled(codeOf(placed));
      send.mockClear();
      expect((await cancelPlaced(placed, 7)).status).toBe(409);
      await new Promise((resolve) => { setTimeout(resolve, 200); });
      expect(send).not.toHaveBeenCalled();
      expect(await cancelNotices(codeOf(placed))).toHaveLength(0);
    });

    it('does not mail the shop about its own cancellation', async () => {
      const placed = await place(await prepareOrder());
      await settled(codeOf(placed));
      const send = vi.spyOn(mail, 'sendOrderNotice').mockResolvedValue(true);
      const email = adminA;
      const agent = supertest.agent(server);
      const loginToken = (await agent.get('/api/v1/auth/csrf').expect(200)).body.csrfToken as string;
      await agent.post('/api/v1/auth/login').set('Origin', origin).set('X-CSRF-Token', loginToken)
        .send({ email, password: 'notice-only-password-123!' }).expect(200);
      const token = (await agent.get('/api/v1/auth/csrf').expect(200)).body.csrfToken as string;
      await agent.post(`/api/v1/admin/orders/${await orderIdOf(codeOf(placed))}/cancel`).set('Origin', origin).set('X-CSRF-Token', token)
        .set('Idempotency-Key', orderKey()).send({ expectedVersion: 0, reason: 'Shop hết hàng' }).expect(200);
      await new Promise((resolve) => { setTimeout(resolve, 200); });
      expect(send).not.toHaveBeenCalled();
      expect(await cancelNotices(codeOf(placed))).toHaveLength(0);
    });
  });

  it('logs a failure by order code, never by address', async () => {
    const warn = vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    vi.spyOn(mail, 'sendOrderNotice').mockRejectedValue(new Error(`provider refused ${adminA}`));
    const order = await prepareOrder();
    const response = await place(order);
    const code = codeOf(response);
    await settled(code);
    const logged = warn.mock.calls.map((call) => String(call[0])).join('\n');
    expect(logged).toContain(code);
    for (const secret of [adminA, adminB, RECIPIENT, order.body.contact.phone, CUSTOMER_EMAIL]) expect(logged).not.toContain(secret);
  });
});

describe('retrying shop notices (M4.10.2.1)', () => {
  const MINUTE = 60000;
  const after = (from: Date, ms: number) => new Date(from.getTime() + ms);
  const notices = () => app.get(OrderNotificationsService);

  // Only this block's rows stay due, whatever earlier tests left behind in this run-owned database.
  beforeEach(async () => {
    await db.notificationDelivery.deleteMany({});
  });

  /** A real order whose first attempt failed for both admins, as a provider outage would leave it. */
  async function failedOrder() {
    const send = vi.spyOn(mail, 'sendOrderNotice').mockResolvedValue(false);
    const order = await prepareOrder();
    const response = await place(order);
    expect(response.status).toBe(201);
    await settled(codeOf(response));
    send.mockReset();
    return { code: codeOf(response), variantId: order.variantId, send };
  }

  it('schedules the next attempt a minute after the first failure', async () => {
    const before = Date.now();
    const { code } = await failedOrder();
    for (const row of await deliveriesOf(code)) {
      expect(row).toMatchObject({ status: 'FAILED', attempts: 1 });
      expect(row.nextAttemptAt!.getTime()).toBeGreaterThanOrEqual(before + MINUTE);
      expect(row.nextAttemptAt!.getTime()).toBeLessThanOrEqual(Date.now() + MINUTE);
    }
  });

  it('leaves a failed delivery alone until it is due', async () => {
    const { code, send } = await failedOrder();
    await notices().processDue(new Date());
    expect(send).not.toHaveBeenCalled();
    for (const row of await deliveriesOf(code)) expect(row).toMatchObject({ status: 'FAILED', attempts: 1 });
  });

  it('resends on the same delivery once due, without creating another one', async () => {
    const { code, send } = await failedOrder();
    send.mockResolvedValue(true);
    const ids = (await deliveriesOf(code)).map((row) => row.id);
    await notices().processDue(after(new Date(), 2 * MINUTE));
    expect(send).toHaveBeenCalledTimes(2);
    expect(send.mock.calls[0]![1]).toContain(code);
    const rows = await deliveriesOf(code);
    expect(rows.map((row) => row.id)).toEqual(ids);
    for (const row of rows) {
      expect(row).toMatchObject({ status: 'SENT', attempts: 2, nextAttemptAt: null });
      expect(row.sentAt).toBeInstanceOf(Date);
    }
  });

  it('follows the schedule, then gives up after five attempts and logs only the code', async () => {
    const warn = vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    const { code, send } = await failedOrder();
    send.mockResolvedValue(false);
    let clock = new Date();
    for (const [attempt, wait] of [[2, 5], [3, 30], [4, 120]] as const) {
      clock = after(clock, 121 * MINUTE);
      await notices().processDue(clock);
      for (const row of await deliveriesOf(code)) {
        expect(row).toMatchObject({ status: 'FAILED', attempts: attempt });
        expect(row.nextAttemptAt!.getTime()).toBe(clock.getTime() + wait * MINUTE);
      }
    }
    clock = after(clock, 121 * MINUTE);
    await notices().processDue(clock);
    for (const row of await deliveriesOf(code)) expect(row).toMatchObject({ status: 'FAILED', attempts: 5, nextAttemptAt: null });
    send.mockClear();
    await notices().processDue(after(clock, 1000 * MINUTE));
    expect(send).not.toHaveBeenCalled();
    const logged = warn.mock.calls.map((call) => String(call[0])).join('\n');
    expect(logged).toContain(`ORDER_NOTICE_GAVE_UP ${code}`);
    for (const secret of [adminA, adminB, RECIPIENT, CUSTOMER_EMAIL]) expect(logged).not.toContain(secret);
  });

  it('picks up a delivery left behind by a restart, but not one that is merely recent', async () => {
    const { code, send } = await failedOrder();
    send.mockResolvedValue(true);
    const [waiting, sending] = await deliveriesOf(code);
    await db.notificationDelivery.update({ where: { id: waiting!.id }, data: { status: 'PENDING', attempts: 0, nextAttemptAt: null } });
    await db.notificationDelivery.update({ where: { id: sending!.id }, data: { status: 'SENDING', nextAttemptAt: null } });
    const now = new Date();
    await notices().processDue(now);
    expect(send).not.toHaveBeenCalled();
    await notices().processDue(after(now, 10 * MINUTE));
    expect(send).toHaveBeenCalledTimes(2);
    expect(await db.notificationDelivery.findUniqueOrThrow({ where: { id: waiting!.id } })).toMatchObject({ status: 'SENT', attempts: 1 });
    expect(await db.notificationDelivery.findUniqueOrThrow({ where: { id: sending!.id } })).toMatchObject({ status: 'SENT', attempts: 2 });
  });

  it('stops a delivery that crashed on its last attempt instead of sending a sixth', async () => {
    const { code, send } = await failedOrder();
    send.mockResolvedValue(true);
    const [row] = await deliveriesOf(code);
    await db.notificationDelivery.update({ where: { id: row!.id }, data: { status: 'SENDING', attempts: 5, nextAttemptAt: null } });
    await db.notificationDelivery.deleteMany({ where: { orderId: row!.orderId, id: { not: row!.id } } });
    await notices().processDue(after(new Date(), 10 * MINUTE));
    expect(send).not.toHaveBeenCalled();
    expect(await db.notificationDelivery.findUniqueOrThrow({ where: { id: row!.id } })).toMatchObject({ status: 'FAILED', attempts: 5, nextAttemptAt: null });
  });

  it('sends each delivery once when two runs overlap', async () => {
    const { code, send } = await failedOrder();
    send.mockResolvedValue(true);
    const due = after(new Date(), 2 * MINUTE);
    await Promise.all([notices().processDue(due), notices().processDue(due)]);
    expect(send).toHaveBeenCalledTimes(2);
    for (const row of await deliveriesOf(code)) expect(row).toMatchObject({ status: 'SENT', attempts: 2 });
  });

  it('changes nothing about the order or the stock', async () => {
    const { code, variantId, send } = await failedOrder();
    send.mockResolvedValue(false);
    const order = () => db.order.findUniqueOrThrow({ where: { code }, select: { status: true, version: true, updatedAt: true } });
    const stock = () => db.inventory.findUniqueOrThrow({ where: { variantId } });
    const [orderBefore, stockBefore, historyBefore, movementsBefore] = [await order(), await stock(),
      await db.orderStatusHistory.count(), await db.inventoryMovement.count()];
    await notices().processDue(after(new Date(), 2 * MINUTE));
    expect(await order()).toEqual(orderBefore);
    expect(await stock()).toEqual(stockBefore);
    expect(await db.orderStatusHistory.count()).toBe(historyBefore);
    expect(await db.inventoryMovement.count()).toBe(movementsBefore);
  });

  it('keeps going when one delivery cannot be sent at all', async () => {
    const { code, send } = await failedOrder();
    send.mockResolvedValue(true);
    const [first, second] = await deliveriesOf(code);
    await db.notificationDelivery.update({ where: { id: first!.id }, data: { event: 'order.unknown.event' } });
    await notices().processDue(after(new Date(), 2 * MINUTE));
    expect(await db.notificationDelivery.findUniqueOrThrow({ where: { id: first!.id } })).toMatchObject({ status: 'FAILED', nextAttemptAt: null });
    expect(await db.notificationDelivery.findUniqueOrThrow({ where: { id: second!.id } })).toMatchObject({ status: 'SENT' });
    expect(send).toHaveBeenCalledTimes(1);
  });

  it('treats a throwing provider like a refusal and still handles the next delivery', async () => {
    const { code, send } = await failedOrder();
    send.mockRejectedValueOnce(new Error('provider down')).mockResolvedValue(true);
    await notices().processDue(after(new Date(), 2 * MINUTE));
    expect(send).toHaveBeenCalledTimes(2);
    const statuses = (await deliveriesOf(code)).map((row) => row.status).sort();
    expect(statuses).toEqual(['FAILED', 'SENT']);
  });

  it('does not send to an admin who was disabled after the order', async () => {
    const { code, send } = await failedOrder();
    send.mockResolvedValue(true);
    await db.user.update({ where: { email: adminA }, data: { disabledAt: new Date() } });
    try {
      await notices().processDue(after(new Date(), 2 * MINUTE));
      expect(send.mock.calls.map(([to]) => to)).toEqual([adminB]);
      const rows = await deliveriesOf(code);
      expect(rows.find((row) => row.recipient === adminA)).toMatchObject({ status: 'FAILED', nextAttemptAt: null });
      expect(rows.find((row) => row.recipient === adminB)).toMatchObject({ status: 'SENT' });
    } finally {
      await db.user.update({ where: { email: adminA }, data: { disabledAt: null } });
    }
  });

  it('retries a cancellation notice with its own wording', async () => {
    const { code, send } = await failedOrder();
    send.mockResolvedValue(false);
    const [row] = await deliveriesOf(code);
    await db.notificationDelivery.deleteMany({ where: { orderId: row!.orderId, id: { not: row!.id } } });
    await db.notificationDelivery.update({ where: { id: row!.id }, data: { event: 'order.cancelled.shop' } });
    await notices().processDue(after(new Date(), 2 * MINUTE));
    expect(send).toHaveBeenCalledTimes(1);
    expect(send.mock.calls[0]![1]).toBe(`Khách hủy đơn ${code} | ADECY`);
  });
});

describe('customer order email notifications (M4.10)', () => {
  const MINUTE = 60000;
  const after = (from: Date, ms: number) => new Date(from.getTime() + ms);
  const notices = () => app.get(OrderNotificationsService);

  async function loginAdmin() {
    const agent = supertest.agent(server);
    const loginToken = (await agent.get('/api/v1/auth/csrf').expect(200)).body.csrfToken as string;
    await agent.post('/api/v1/auth/login').set('Origin', origin).set('X-CSRF-Token', loginToken)
      .send({ email: adminA, password: 'notice-only-password-123!' }).expect(200);
    return agent;
  }

  async function settledEvent(code: string, event: string) {
    const orderId = await orderIdOf(code);
    await vi.waitFor(async () => {
      const rows = await db.notificationDelivery.findMany({ where: { orderId, event } });
      expect(rows.length).toBeGreaterThan(0);
      expect(rows.every((row) => row.status === 'SENT' || row.status === 'FAILED')).toBe(true);
    }, { timeout: 5000 });
    return db.notificationDelivery.findMany({ where: { orderId, event } });
  }

  it('sends order.created.customer to normalized email without PII or lookupToken', async () => {
    const send = vi.spyOn(mail, 'sendOrderNotice').mockResolvedValue(true);
    const order = await prepareOrder(5, 2, '  KHACH-M410@Example.TEST  ');
    const response = await place(order);
    expect(response.status).toBe(201);
    const code = codeOf(response);
    const rows = await settledEvent(code, 'order.created.customer');
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ recipient: 'khach-m410@example.test', event: 'order.created.customer', status: 'SENT', attempts: 1, occurrenceKey: '' });
    const customerCall = send.mock.calls.find(([to]) => to === 'khach-m410@example.test');
    expect(customerCall).toBeDefined();
    const [, subject, text] = customerCall!;
    expect(subject).toBe(`Đã tiếp nhận đơn hàng ${code} | ADECY`);
    expect(text).toContain(code);
    expect(text).toContain(`${origin}/orders/lookup`);
    const everything = `${subject}\n${text}`;
    for (const secret of [RECIPIENT, order.body.contact.phone, ADDRESS, NOTE, (response.body as { lookupToken: string }).lookupToken]) {
      expect(everything).not.toContain(secret);
    }
  });

  it('skips customer notification row when email is omitted', async () => {
    vi.spyOn(mail, 'sendOrderNotice').mockResolvedValue(true);
    const response = await place(await prepareOrder(5, 1, null));
    expect(response.status).toBe(201);
    const code = codeOf(response);
    await settled(code);
    const customerRows = await db.notificationDelivery.findMany({
      where: { orderId: await orderIdOf(code), event: 'order.created.customer' },
    });
    expect(customerRows).toHaveLength(0);
  });

  it('sends customer notifications on confirm, ship (with tracking), deliver, and skips replays', async () => {
    const send = vi.spyOn(mail, 'sendOrderNotice').mockResolvedValue(true);
    const agent = await loginAdmin();
    const order = await prepareOrder(5, 1, CUSTOMER_EMAIL);
    const response = await place(order);
    expect(response.status).toBe(201);
    const code = codeOf(response);
    const orderId = await orderIdOf(code);
    await settledEvent(code, 'order.created.customer');
    send.mockClear();

    const confirmKey = orderKey();
    const token1 = (await agent.get('/api/v1/auth/csrf').expect(200)).body.csrfToken as string;
    await agent.post(`/api/v1/admin/orders/${orderId}/confirm`).set('Origin', origin).set('X-CSRF-Token', token1)
      .set('Idempotency-Key', confirmKey).send({ expectedVersion: 0 }).expect(200);
    await settledEvent(code, 'order.confirmed.customer');
    expect(send.mock.calls.filter(([to]) => to === CUSTOMER_EMAIL)).toHaveLength(1);

    // Replay confirm must not send a second email
    const token1r = (await agent.get('/api/v1/auth/csrf').expect(200)).body.csrfToken as string;
    await agent.post(`/api/v1/admin/orders/${orderId}/confirm`).set('Origin', origin).set('X-CSRF-Token', token1r)
      .set('Idempotency-Key', confirmKey).send({ expectedVersion: 0 }).expect(200);
    await new Promise((resolve) => { setTimeout(resolve, 150); });
    expect(send.mock.calls.filter(([to]) => to === CUSTOMER_EMAIL)).toHaveLength(1);

    // Pack (no customer email)
    const token2 = (await agent.get('/api/v1/auth/csrf').expect(200)).body.csrfToken as string;
    await agent.post(`/api/v1/admin/orders/${orderId}/pack`).set('Origin', origin).set('X-CSRF-Token', token2)
      .set('Idempotency-Key', orderKey()).send({ expectedVersion: 1 }).expect(200);

    // Ship (includes tracking number)
    send.mockClear();
    const tracking = 'GHN123456789';
    const token3 = (await agent.get('/api/v1/auth/csrf').expect(200)).body.csrfToken as string;
    await agent.post(`/api/v1/admin/orders/${orderId}/ship`).set('Origin', origin).set('X-CSRF-Token', token3)
      .set('Idempotency-Key', orderKey()).send({ expectedVersion: 2, trackingNumber: tracking }).expect(200);
    await settledEvent(code, 'order.shipped.customer');
    const shipCall = send.mock.calls.find(([to]) => to === CUSTOMER_EMAIL);
    expect(shipCall).toBeDefined();
    expect(shipCall![2]).toContain(tracking);

    // Deliver
    send.mockClear();
    const token4 = (await agent.get('/api/v1/auth/csrf').expect(200)).body.csrfToken as string;
    await agent.post(`/api/v1/admin/orders/${orderId}/deliver`).set('Origin', origin).set('X-CSRF-Token', token4)
      .set('Idempotency-Key', orderKey()).send({ expectedVersion: 3, deliveredAt: new Date().toISOString() }).expect(200);
    await settledEvent(code, 'order.delivered.customer');
    expect(send.mock.calls.filter(([to]) => to === CUSTOMER_EMAIL)).toHaveLength(1);
  });

  it('sends order.cancelled.customer when admin cancels an order with email', async () => {
    const send = vi.spyOn(mail, 'sendOrderNotice').mockResolvedValue(true);
    const agent = await loginAdmin();
    const response = await place(await prepareOrder(5, 1, CUSTOMER_EMAIL));
    const code = codeOf(response);
    const orderId = await orderIdOf(code);
    await settledEvent(code, 'order.created.customer');
    send.mockClear();

    const token = (await agent.get('/api/v1/auth/csrf').expect(200)).body.csrfToken as string;
    await agent.post(`/api/v1/admin/orders/${orderId}/cancel`).set('Origin', origin).set('X-CSRF-Token', token)
      .set('Idempotency-Key', orderKey()).send({ expectedVersion: 0, reason: 'Khách yêu cầu hủy' }).expect(200);
    const rows = await settledEvent(code, 'order.cancelled.customer');
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ status: 'SENT', recipient: CUSTOMER_EMAIL });
    expect(send.mock.calls.filter(([to]) => to === CUSTOMER_EMAIL)).toHaveLength(1);
  });

  it('sends order.created.customer for admin Instagram order with email, and skips shop notice', async () => {
    const send = vi.spyOn(mail, 'sendOrderNotice').mockResolvedValue(true);
    const agent = await loginAdmin();
    const variantId = await makeVariant(5);
    const token = (await agent.get('/api/v1/auth/csrf').expect(200)).body.csrfToken as string;
    const res = await agent.post('/api/v1/admin/orders/instagram').set('Origin', origin).set('X-CSRF-Token', token)
      .set('Idempotency-Key', orderKey())
      .send({
        items: [{ variantId, quantity: 1 }],
        contact: { name: 'Khách IG', phone: testPhone(), email: 'ig-customer@example.test' },
        address: { province: 'TP. Hồ Chí Minh', district: '', ward: 'Phường Bến Nghé', addressLine: '1 Lê Lợi' },
      }).expect(201);
    const code = (res.body as { code: string }).code;
    const rows = await settledEvent(code, 'order.created.customer');
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ status: 'SENT', recipient: 'ig-customer@example.test' });
    const shopRows = await db.notificationDelivery.findMany({ where: { orderId: await orderIdOf(code), event: 'order.created.shop' } });
    expect(shopRows).toHaveLength(0);
    expect(send.mock.calls.map(([to]) => to)).toEqual(['ig-customer@example.test']);
  });

  it('retries failed customer emails via processDue even though recipient is not an admin user', async () => {
    await db.notificationDelivery.deleteMany({});
    const send = vi.spyOn(mail, 'sendOrderNotice').mockResolvedValue(false);
    const response = await place(await prepareOrder(5, 1, 'non-admin-guest@example.test'));
    const code = codeOf(response);
    await settledEvent(code, 'order.created.customer');

    send.mockReset();
    send.mockResolvedValue(true);
    await notices().processDue(after(new Date(), 2 * MINUTE));
    expect(send.mock.calls.map(([to]) => to)).toContain('non-admin-guest@example.test');
    const row = await db.notificationDelivery.findFirstOrThrow({
      where: { orderId: await orderIdOf(code), event: 'order.created.customer' },
    });
    expect(row).toMatchObject({ status: 'SENT', attempts: 2, nextAttemptAt: null });
  });
});
