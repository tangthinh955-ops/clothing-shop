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
const password = 'instagram-order-test-password-123!';

let app: Awaited<ReturnType<typeof createApplication>>;
let db: PrismaService;
let isolated: Awaited<ReturnType<typeof createIsolatedTestDatabase>> | undefined;
let server: Server;
let admin: Agent;
let customer: Agent;
let guest: Agent;
let adminUserId = '';
let activeVariantId = '';
let inactiveVariantId = '';
let draftVariantId = '';

const idempotencyKey = () => `ig-order-${randomUUID()}`;

interface CreateOrderBody {
  id: string;
  code: string;
  status: string;
  source: string;
  method: string;
  subtotalVnd: number;
  shippingFeeVnd: number;
  totalVnd: number;
  lookupToken?: string;
}

async function postInstagram(
  agent: Agent,
  body: Record<string, unknown>,
  key: string | null = idempotencyKey(),
) {
  const csrfRes = await agent.get('/api/v1/auth/csrf').expect(200);
  let req = agent
    .post('/api/v1/admin/orders/instagram')
    .set('Origin', origin)
    .set('X-CSRF-Token', csrfRes.body.csrfToken as string);
  if (key !== null) {
    req = req.set('Idempotency-Key', key);
  }
  return req.send(body);
}

function validPayload(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    items: [{ variantId: activeVariantId, quantity: 2 }],
    contact: {
      name: 'Nguyễn Khách Instagram',
      phone: '+84 912 345 678',
      email: 'ig-customer@example.test',
    },
    address: {
      province: 'TP. Hồ Chí Minh',
      district: 'Quận 3',
      ward: 'Phường Võ Thị Sáu',
      addressLine: '45 Hai Bà Trưng',
    },
    note: 'Giao giờ hành chính',
    internalNote: 'DM @khach_ig đã chốt size M',
    method: 'COD',
    ...overrides,
  };
}

beforeAll(async () => {
  isolated = await createIsolatedTestDatabase(process.env.DATABASE_URL!, 'instord');
  process.env.DATABASE_URL = isolated.databaseUrl;
  app = await createApplication(readEnvironment({ ...process.env, APP_ORIGIN: origin }));
  await app.listen(0, '127.0.0.1');
  db = app.get(PrismaService);
  server = app.getHttpServer() as Server;

  const passwordHash = await hash(password);
  const prefix = randomUUID();
  const adminUser = await db.user.create({
    data: {
      email: `${prefix}-admin@example.test`,
      name: 'Admin Instagram',
      role: 'ADMIN',
      passwordHash,
      emailVerifiedAt: new Date(),
    },
  });
  adminUserId = adminUser.id;
  await db.user.create({
    data: {
      email: `${prefix}-customer@example.test`,
      name: 'Customer Test',
      role: 'CUSTOMER',
      passwordHash,
      emailVerifiedAt: new Date(),
    },
  });

  admin = supertest.agent(server);
  customer = supertest.agent(server);
  guest = supertest.agent(server);

  const login = async (agent: Agent, email: string) => {
    const csrfToken = (await agent.get('/api/v1/auth/csrf').expect(200)).body.csrfToken as string;
    await agent
      .post('/api/v1/auth/login')
      .set('Origin', origin)
      .set('X-CSRF-Token', csrfToken)
      .send({ email, password })
      .expect(200);
  };
  await login(admin, `${prefix}-admin@example.test`);
  await login(customer, `${prefix}-customer@example.test`);

  await db.shopSettings.create({
    data: { id: 'default', shippingFeeVnd: 35000, bankDeadlineMinutes: 120 },
  });

  const category = await db.category.create({
    data: { name: 'Áo Instagram', slug: `ig-cat-${prefix}`, active: true },
  });

  const published = await db.product.create({
    data: {
      name: 'Áo thun Instagram',
      slug: `ig-prod-${prefix}`,
      description: 'Mô tả',
      categoryId: category.id,
      status: 'PUBLISHED',
      priceFrom: 250000,
      variants: {
        create: [
          {
            sku: `IG-ACT-${prefix}`.toUpperCase().slice(0, 60),
            size: 'M',
            color: 'Đen',
            price: 250000,
            active: true,
            inventory: { create: { onHand: 5, reserved: 0 } },
          },
          {
            sku: `IG-INA-${prefix}`.toUpperCase().slice(0, 60),
            size: 'L',
            color: 'Trắng',
            price: 250000,
            active: false,
            inventory: { create: { onHand: 5, reserved: 0 } },
          },
        ],
      },
    },
    include: { variants: true },
  });
  activeVariantId = published.variants.find((variant) => variant.active)!.id;
  inactiveVariantId = published.variants.find((variant) => !variant.active)!.id;

  const draft = await db.product.create({
    data: {
      name: 'Áo nháp',
      slug: `ig-draft-${prefix}`,
      description: '',
      categoryId: category.id,
      status: 'DRAFT',
      priceFrom: 300000,
      variants: {
        create: [
          {
            sku: `IG-DRF-${prefix}`.toUpperCase().slice(0, 60),
            size: 'M',
            color: 'Xám',
            price: 300000,
            active: true,
            inventory: { create: { onHand: 5, reserved: 0 } },
          },
        ],
      },
    },
    include: { variants: true },
  });
  draftVariantId = draft.variants[0]!.id;
});

afterAll(async () => {
  try {
    if (app) await app.close();
  } finally {
    await isolated?.cleanup();
  }
});

describe('POST /admin/orders/instagram (M4.8.1)', () => {
  it('creates an INSTAGRAM PENDING order atomically, reserves stock, writes history and internal note, and returns a working lookupToken', async () => {
    const before = await db.inventory.findUniqueOrThrow({ where: { variantId: activeVariantId } });
    const response = await postInstagram(admin, validPayload());
    expect(response.status).toBe(201);
    const body = response.body as CreateOrderBody;

    expect(body.id).toBeTruthy();
    expect(body.code).toMatch(/^[A-Z2-9]{12}$/);
    expect(body.status).toBe('PENDING');
    expect(body.source).toBe('INSTAGRAM');
    expect(body.method).toBe('COD');
    expect(body.subtotalVnd).toBe(500000);
    expect(body.shippingFeeVnd).toBe(35000);
    expect(body.totalVnd).toBe(535000);
    expect(body.lookupToken).toBeTruthy();

    const order = await db.order.findUniqueOrThrow({
      where: { id: body.id },
      include: { items: true, history: true, notes: true },
    });
    expect(order.source).toBe('INSTAGRAM');
    expect(order.status).toBe('PENDING');
    expect(order.phone).toBe('0912345678');
    expect(order.userId).toBeNull();
    expect(order.note).toBe('Giao giờ hành chính');
    expect(order.items).toHaveLength(1);
    expect(order.items[0]!.quantity).toBe(2);
    expect(Number(order.items[0]!.unitPriceVnd)).toBe(250000);
    expect(order.history).toHaveLength(1);
    expect(order.history[0]!.actorType).toBe('ADMIN');
    expect(order.history[0]!.actorId).toBe(adminUserId);
    expect(order.history[0]!.toStatus).toBe('PENDING');
    expect(order.notes).toHaveLength(1);
    expect(order.notes[0]!.body).toBe('DM @khach_ig đã chốt size M');
    expect(order.notes[0]!.authorId).toBe(adminUserId);

    const after = await db.inventory.findUniqueOrThrow({ where: { variantId: activeVariantId } });
    expect(after.reserved).toBe(before.reserved + 2);
    expect(after.onHand).toBe(before.onHand);

    const lookupRes = await supertest(server)
      .get(`/api/v1/orders/${body.code}`)
      .set('X-Order-Token', body.lookupToken!)
      .expect(200);
    expect(lookupRes.body.order.code).toBe(body.code);
    expect(lookupRes.body.order.status).toBe('PENDING');
    expect(lookupRes.body.order.total).toBe(535000);
  });

  it('rolls back completely when stock is insufficient or variant is inactive/draft', async () => {
    const ordersBefore = await db.order.count();
    const invBefore = await db.inventory.findUniqueOrThrow({ where: { variantId: activeVariantId } });

    const outOfStockRes = await postInstagram(
      admin,
      validPayload({ items: [{ variantId: activeVariantId, quantity: 10 }] }),
    );
    expect(outOfStockRes.status).toBe(409);

    const inactiveRes = await postInstagram(
      admin,
      validPayload({ items: [{ variantId: inactiveVariantId, quantity: 1 }] }),
    );
    expect(inactiveRes.status).toBe(409);

    const draftRes = await postInstagram(
      admin,
      validPayload({ items: [{ variantId: draftVariantId, quantity: 1 }] }),
    );
    expect(draftRes.status).toBe(409);

    expect(await db.order.count()).toBe(ordersBefore);
    const invAfter = await db.inventory.findUniqueOrThrow({ where: { variantId: activeVariantId } });
    expect(invAfter.reserved).toBe(invBefore.reserved);
  });

  it('replays idempotently without double-reserving or re-issuing lookupToken, and rejects different payload with same key', async () => {
    const key = idempotencyKey();
    const payload = validPayload({ items: [{ variantId: activeVariantId, quantity: 1 }], internalNote: '' });
    const invBefore = await db.inventory.findUniqueOrThrow({ where: { variantId: activeVariantId } });

    const first = await postInstagram(admin, payload, key);
    expect(first.status).toBe(201);
    const firstBody = first.body as CreateOrderBody;
    expect(firstBody.lookupToken).toBeTruthy();

    const replay = await postInstagram(admin, payload, key);
    expect(replay.status).toBe(201);
    const replayBody = replay.body as CreateOrderBody;
    expect(replayBody.id).toBe(firstBody.id);
    expect(replayBody.code).toBe(firstBody.code);
    expect(replayBody.lookupToken).toBeUndefined();

    const invAfter = await db.inventory.findUniqueOrThrow({ where: { variantId: activeVariantId } });
    expect(invAfter.reserved).toBe(invBefore.reserved + 1);

    const mismatch = await postInstagram(
      admin,
      validPayload({ items: [{ variantId: activeVariantId, quantity: 2 }], internalNote: '' }),
      key,
    );
    expect(mismatch.status).toBe(409);
  });

  it('rejects BANK_TRANSFER, invalid phone, empty items, invalid idempotency key, and non-admin/guest callers', async () => {
    expect((await postInstagram(admin, validPayload({ method: 'BANK_TRANSFER' }))).status).toBe(400);
    expect(
      (await postInstagram(admin, validPayload({ contact: { name: 'Test', phone: '12345678' } }))).status,
    ).toBe(400);
    expect((await postInstagram(admin, validPayload({ items: [] }))).status).toBe(400);
    expect((await postInstagram(admin, validPayload(), 'short')).status).toBe(400);
    expect((await postInstagram(admin, validPayload(), null)).status).toBe(400);
    expect((await postInstagram(customer, validPayload())).status).toBe(403);
    expect((await postInstagram(guest, validPayload())).status).toBe(401);
  });
});
