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
const password = 'initial-stock-test-password-123!';
const adminName = 'Admin tồn đầu';

interface VariantView {
  id: string;
  sku: string;
  size: string;
  color: string;
  price: number;
  active: boolean;
  available: number;
  inventory: {
    variantId: string;
    onHand: number;
    reserved: number;
    version: number;
  } | null;
}

interface ProductView {
  id: string;
  version: number;
  variants: VariantView[];
}

interface MovementView {
  id: string;
  variantId: string;
  delta: number;
  reason: string;
  before: number;
  after: number;
  reserved: number;
  version: number;
  actorType: string;
  source: string;
  effectKey: string | null;
  actor: { name: string };
}

let app: Awaited<ReturnType<typeof createApplication>>;
let db: PrismaService;
let isolated: Awaited<ReturnType<typeof createIsolatedTestDatabase>> | undefined;
let server: Server;
let admin: Agent;
let categoryId = '';
const originalDatabaseUrl = process.env['DATABASE_URL'];

async function write(path: string, body: object, method: 'post' | 'patch' | 'put' = 'post', key?: string) {
  const token = (await admin.get('/api/v1/auth/csrf').expect(200)).body.csrfToken as string;
  const req = admin[method](`/api/v1${path}`).set('Origin', origin).set('X-CSRF-Token', token);
  if (key) req.set('Idempotency-Key', key);
  return req.send(body);
}

beforeAll(async () => {
  isolated = await createIsolatedTestDatabase(process.env['DATABASE_URL']!, 'prodinit');
  process.env['DATABASE_URL'] = isolated.databaseUrl;
  app = await createApplication(readEnvironment({ ...process.env, APP_ORIGIN: origin }));
  await app.listen(0, '127.0.0.1');
  db = app.get(PrismaService);
  server = app.getHttpServer() as Server;

  const prefix = randomUUID().slice(0, 8);
  const adminEmail = `${prefix}-admin@example.test`;
  await db.user.create({
    data: {
      email: adminEmail,
      name: adminName,
      role: 'ADMIN',
      passwordHash: await hash(password),
      emailVerifiedAt: new Date(),
    },
  });

  admin = supertest.agent(server);
  const csrf = (await admin.get('/api/v1/auth/csrf').expect(200)).body.csrfToken as string;
  await admin
    .post('/api/v1/auth/login')
    .set('Origin', origin)
    .set('X-CSRF-Token', csrf)
    .send({ email: adminEmail, password })
    .expect(200);

  const category = await db.category.create({
    data: { name: 'Áo sơ mi', slug: `init-stock-cat-${prefix}`, active: true },
  });
  categoryId = category.id;
});

afterAll(async () => {
  await app?.close();
  await isolated?.cleanup();
  if (originalDatabaseUrl !== undefined) {
    process.env['DATABASE_URL'] = originalDatabaseUrl;
  }
});

describe('Admin product initial stock on create/update (AD.9.1)', () => {
  it('initializes positive stock with movement and leaves omitted/zero stock at version 0 without movement', async () => {
    const tag = randomUUID().slice(0, 8).toUpperCase();
    const skuPositive = `INIT-POS-${tag}`;
    const skuOmitted = `INIT-OMIT-${tag}`;
    const skuZero = `INIT-ZERO-${tag}`;

    const res = await write('/admin/products', {
      name: 'Áo sơ mi tồn đầu',
      slug: `ao-so-mi-ton-dau-${tag.toLowerCase()}`,
      description: 'Thử tồn kho ban đầu khi tạo sản phẩm.',
      categoryId,
      variants: [
        { sku: skuPositive.toLowerCase(), size: 'M', color: 'Trắng', price: 290000, active: true, initialStock: 12 },
        { sku: skuOmitted, size: 'L', color: 'Trắng', price: 290000, active: true },
        { sku: skuZero, size: 'XL', color: 'Đen', price: 310000, active: true, initialStock: 0 },
      ],
    });

    expect(res.status).toBe(201);
    const created = res.body as ProductView;
    const positive = created.variants.find((v) => v.sku === skuPositive);
    const omitted = created.variants.find((v) => v.sku === skuOmitted);
    const zero = created.variants.find((v) => v.sku === skuZero);

    expect(positive).toBeDefined();
    expect(omitted).toBeDefined();
    expect(zero).toBeDefined();

    expect(positive!.available).toBe(12);
    expect(positive!.inventory).toEqual({ variantId: positive!.id, onHand: 12, reserved: 0, version: 1 });

    expect(omitted!.available).toBe(0);
    expect(omitted!.inventory).toEqual({ variantId: omitted!.id, onHand: 0, reserved: 0, version: 0 });

    expect(zero!.available).toBe(0);
    expect(zero!.inventory).toEqual({ variantId: zero!.id, onHand: 0, reserved: 0, version: 0 });

    const posMovements = await admin
      .get(`/api/v1/admin/inventory/movements?variantId=${positive!.id}`)
      .expect(200);
    const posItems = posMovements.body.items as MovementView[];
    expect(posItems).toHaveLength(1);
    expect(posItems[0]).toMatchObject({
      variantId: positive!.id,
      delta: 12,
      before: 0,
      after: 12,
      reserved: 0,
      version: 1,
      reason: 'Nhập tồn ban đầu',
      actorType: 'ADMIN',
      source: 'ADMIN_ADJUSTMENT',
      effectKey: `initial-stock:${positive!.id}`,
      actor: { name: adminName },
    });

    const omitMovements = await admin
      .get(`/api/v1/admin/inventory/movements?variantId=${omitted!.id}`)
      .expect(200);
    expect(omitMovements.body.items).toHaveLength(0);

    const zeroMovements = await admin
      .get(`/api/v1/admin/inventory/movements?variantId=${zero!.id}`)
      .expect(200);
    expect(zeroMovements.body.items).toHaveLength(0);

    // Subsequent admin inventory adjustment must continue cleanly from version 1.
    const adjustRes = await write(
      '/admin/inventory/adjustments',
      { variantId: positive!.id, delta: 3, reason: 'Nhập bổ sung', expectedVersion: 1 },
      'post',
      randomUUID(),
    );
    expect(adjustRes.status).toBe(201);
    expect(adjustRes.body).toMatchObject({ onHand: 15, reserved: 0, available: 15, version: 2 });
  });

  it('initializes stock for newly added variants on PATCH while leaving existing variants untouched', async () => {
    const tag = randomUUID().slice(0, 8).toUpperCase();
    const skuExisting = `PATCH-EX-${tag}`;
    const skuNewStock = `PATCH-NEW7-${tag}`;
    const skuNewZero = `PATCH-NEW0-${tag}`;

    const createRes = await write('/admin/products', {
      name: 'Quần tây cơ bản',
      slug: `quan-tay-co-ban-${tag.toLowerCase()}`,
      description: 'Sản phẩm dùng thử PATCH.',
      categoryId,
      variants: [{ sku: skuExisting, size: 'M', color: 'Đen', price: 350000, active: true, initialStock: 5 }],
    });
    expect(createRes.status).toBe(201);
    const created = createRes.body as ProductView;
    const existingVariant = created.variants[0]!;

    const patchRes = await write(
      `/admin/products/${created.id}`,
      {
        name: 'Quần tây cơ bản',
        slug: `quan-tay-co-ban-${tag.toLowerCase()}`,
        description: 'Thêm biến thể mới có tồn ban đầu.',
        categoryId,
        expectedVersion: created.version,
        variants: [
          { id: existingVariant.id, sku: skuExisting, size: 'M', color: 'đen', price: 360000, active: true },
          { sku: skuNewStock, size: 'L', color: 'đen', price: 360000, active: true, initialStock: 7 },
          { sku: skuNewZero, size: 'XL', color: 'xám', price: 370000, active: true },
        ],
      },
      'patch',
    );
    expect(patchRes.status).toBe(200);
    const updated = patchRes.body as ProductView;
    expect(updated.version).toBe(1);

    const existingAfter = updated.variants.find((v) => v.id === existingVariant.id)!;
    const addedWithStock = updated.variants.find((v) => v.sku === skuNewStock)!;
    const addedZero = updated.variants.find((v) => v.sku === skuNewZero)!;

    expect(existingAfter.price).toBe(360000);
    expect(existingAfter.available).toBe(5);
    expect(existingAfter.inventory).toEqual({ variantId: existingVariant.id, onHand: 5, reserved: 0, version: 1 });

    expect(addedWithStock.available).toBe(7);
    expect(addedWithStock.inventory).toEqual({ variantId: addedWithStock.id, onHand: 7, reserved: 0, version: 1 });

    expect(addedZero.available).toBe(0);
    expect(addedZero.inventory).toEqual({ variantId: addedZero.id, onHand: 0, reserved: 0, version: 0 });

    const existingMovements = await admin
      .get(`/api/v1/admin/inventory/movements?variantId=${existingVariant.id}`)
      .expect(200);
    expect(existingMovements.body.items).toHaveLength(1);

    const addedMovements = await admin
      .get(`/api/v1/admin/inventory/movements?variantId=${addedWithStock.id}`)
      .expect(200);
    expect(addedMovements.body.items).toHaveLength(1);
    expect(addedMovements.body.items[0]).toMatchObject({
      variantId: addedWithStock.id,
      delta: 7,
      before: 0,
      after: 7,
      reserved: 0,
      version: 1,
      reason: 'Nhập tồn ban đầu',
      actor: { name: adminName },
    });

    const addedZeroMovements = await admin
      .get(`/api/v1/admin/inventory/movements?variantId=${addedZero.id}`)
      .expect(200);
    expect(addedZeroMovements.body.items).toHaveLength(0);
  });

  it('rejects initialStock (even 0 or 5) on an existing variant during PATCH without mutating inventory or version', async () => {
    const tag = randomUUID().slice(0, 8).toUpperCase();
    const skuExisting = `EXIST-REJ-${tag}`;
    const slug = `chan-ton-cu-${tag.toLowerCase()}`;

    const createRes = await write('/admin/products', {
      name: 'Áo khoác thử chặn tồn',
      slug,
      description: '',
      categoryId,
      variants: [{ sku: skuExisting, size: 'L', color: 'Be', price: 450000, active: true, initialStock: 4 }],
    });
    expect(createRes.status).toBe(201);
    const created = createRes.body as ProductView;
    const existingVariant = created.variants[0]!;

    for (const initialStock of [0, 5]) {
      const res = await write(
        `/admin/products/${created.id}`,
        {
          name: 'Áo khoác đổi tên bị chặn',
          slug,
          description: '',
          categoryId,
          expectedVersion: created.version,
          variants: [
            { id: existingVariant.id, sku: skuExisting, size: 'L', color: 'be', price: 450000, active: true, initialStock },
          ],
        },
        'patch',
      );
      expect(res.status).toBe(400);
      expect(res.body).toMatchObject({
        code: 'VALIDATION_ERROR',
        message: 'Không thể đặt tồn ban đầu cho biến thể đã lưu. Hãy điều chỉnh trong mục Tồn kho.',
      });
    }

    const detail = await admin.get(`/api/v1/admin/products/${created.id}`).expect(200);
    const current = detail.body as ProductView;
    expect(current.version).toBe(0);
    expect(current.variants[0]!.inventory).toEqual({
      variantId: existingVariant.id,
      onHand: 4,
      reserved: 0,
      version: 1,
    });

    const movements = await admin
      .get(`/api/v1/admin/inventory/movements?variantId=${existingVariant.id}`)
      .expect(200);
    expect(movements.body.items).toHaveLength(1);
  });

  it('rejects invalid initialStock values (-1, 1000001, 1.5) with 400', async () => {
    for (const invalidStock of [-1, 1000001, 1.5]) {
      const tag = randomUUID().slice(0, 8).toUpperCase();
      const slug = `invalid-stock-${tag.toLowerCase()}`;
      const res = await write('/admin/products', {
        name: 'Sản phẩm tồn lỗi',
        slug,
        description: '',
        categoryId,
        variants: [
          { sku: `INV-${tag}`, size: 'M', color: 'Đen', price: 200000, active: true, initialStock: invalidStock },
        ],
      });
      expect(res.status).toBe(400);
      expect(res.body.fieldErrors).toEqual(
        expect.arrayContaining([expect.objectContaining({ field: 'variants.0.initialStock' })]),
      );
      expect(await db.product.findUnique({ where: { slug } })).toBeNull();
    }
  });

  it('rolls back product, variants, inventory and movements when create or update fails mid-transaction', async () => {
    const tag = randomUUID().slice(0, 8).toUpperCase();
    const existingSku = `RB-TAKEN-${tag}`;
    const seedRes = await write('/admin/products', {
      name: 'Sản phẩm giữ SKU',
      slug: `rb-seed-${tag.toLowerCase()}`,
      description: '',
      categoryId,
      variants: [{ sku: existingSku, size: 'S', color: 'Đen', price: 180000, active: true, initialStock: 2 }],
    });
    expect(seedRes.status).toBe(201);
    const seedProduct = seedRes.body as ProductView;

    // 1. Duplicate SKU on second variant in POST /admin/products
    const dupSlug = `rb-dup-${tag.toLowerCase()}`;
    const dupFreshSku = `RB-FRESH-${tag}`;
    const dupRes = await write('/admin/products', {
      name: 'Sản phẩm trùng SKU',
      slug: dupSlug,
      description: '',
      categoryId,
      variants: [
        { sku: dupFreshSku, size: 'M', color: 'Trắng', price: 220000, active: true, initialStock: 9 },
        { sku: existingSku, size: 'L', color: 'Đen', price: 220000, active: true, initialStock: 3 },
      ],
    });
    expect(dupRes.status).toBe(409);
    expect(await db.product.findUnique({ where: { slug: dupSlug } })).toBeNull();
    expect(await db.variant.findUnique({ where: { sku: dupFreshSku } })).toBeNull();
    expect(await db.inventoryMovement.findMany({ where: { variant: { sku: dupFreshSku } } })).toHaveLength(0);

    // 2. Non-existent categoryId in POST /admin/products
    const badCatSlug = `rb-badcat-${tag.toLowerCase()}`;
    const badCatSku = `RB-BADCAT-${tag}`;
    const badCatRes = await write('/admin/products', {
      name: 'Sản phẩm sai danh mục',
      slug: badCatSlug,
      description: '',
      categoryId: randomUUID(),
      variants: [{ sku: badCatSku, size: 'M', color: 'Đen', price: 210000, active: true, initialStock: 10 }],
    });
    expect(badCatRes.status).toBe(409);
    expect(await db.product.findUnique({ where: { slug: badCatSlug } })).toBeNull();
    expect(await db.variant.findUnique({ where: { sku: badCatSku } })).toBeNull();

    // 3. Failed PATCH after creating a new variant with initialStock must roll back the new variant, inventory, movement and version
    const otherProductRes = await write('/admin/products', {
      name: 'Sản phẩm thử rollback PATCH',
      slug: `rb-patch-${tag.toLowerCase()}`,
      description: '',
      categoryId,
      variants: [{ sku: `RB-OTHER-${tag}`, size: 'M', color: 'Xanh', price: 260000, active: true }],
    });
    expect(otherProductRes.status).toBe(201);
    const otherProduct = otherProductRes.body as ProductView;
    const otherExisting = otherProduct.variants[0]!;

    const patchFreshSku = `RB-PATCH-FRESH-${tag}`;
    const failedPatch = await write(
      `/admin/products/${otherProduct.id}`,
      {
        name: 'Sản phẩm thử rollback PATCH',
        slug: `rb-patch-${tag.toLowerCase()}`,
        description: '',
        categoryId,
        expectedVersion: otherProduct.version,
        variants: [
          { id: otherExisting.id, sku: otherExisting.sku, size: 'M', color: 'xanh', price: 260000, active: true },
          { sku: patchFreshSku, size: 'L', color: 'xanh', price: 260000, active: true, initialStock: 8 },
          { sku: seedProduct.variants[0]!.sku, size: 'XL', color: 'đen', price: 260000, active: true, initialStock: 4 },
        ],
      },
      'patch',
    );
    expect(failedPatch.status).toBe(409);
    expect(await db.variant.findUnique({ where: { sku: patchFreshSku } })).toBeNull();
    const otherAfter = await db.product.findUniqueOrThrow({
      where: { id: otherProduct.id },
      include: { variants: { include: { inventory: true, movements: true } } },
    });
    expect(otherAfter.version).toBe(0);
    expect(otherAfter.variants).toHaveLength(1);
    expect(otherAfter.variants[0]!.movements).toHaveLength(0);
  });
});
