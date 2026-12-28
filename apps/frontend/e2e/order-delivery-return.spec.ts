import { expect, test, type Page } from '@playwright/test';
import { hash } from 'argon2';
import { randomUUID } from 'node:crypto';
import { readEnvironment } from '../../backend/dist/config/environment.js';
import { PrismaService } from '../../backend/dist/modules/prisma/prisma.service.js';

const tag = randomUUID();
const adminEmail = `${tag}-return-admin@example.test`.toLowerCase();
const password = 'return-e2e-only-password-123!';
const SLUG = `ao-hoan-${tag}`;
const SKU = `RET-${tag}`.toUpperCase();
const NAME = `Áo hoàn thử ${tag.slice(0, 8)}`;
const CODE = `RET${tag.replaceAll('-', '').slice(0, 9).toUpperCase()}`;
let categoryId = '';
let productId = '';
let variantId = '';
let orderId = '';
let db: PrismaService;

function assertTestDatabase() {
  const url = new URL(process.env['DATABASE_URL'] ?? '');
  if (process.env['NODE_ENV'] !== 'test' || !['postgres:', 'postgresql:'].includes(url.protocol)
    || !decodeURIComponent(url.pathname).endsWith('_test')) {
    throw new Error('Order delivery/return E2E requires NODE_ENV=test and a *_test PostgreSQL database');
  }
}

async function login(page: Page) {
  await page.goto('/login');
  await page.getByLabel('Email', { exact: true }).fill(adminEmail);
  await page.getByLabel('Mật khẩu', { exact: true }).fill(password);
  await page.getByRole('button', { name: 'Đăng nhập', exact: true }).click();
  await expect(page).toHaveURL(/\/admin$/);
}

test.beforeAll(async () => {
  assertTestDatabase();
  db = new PrismaService(readEnvironment(process.env));
  const passwordHash = await hash(password);
  await db.user.create({
    data: { email: adminEmail, name: 'Admin hoàn thử', role: 'ADMIN', passwordHash, emailVerifiedAt: new Date() },
  });
  const category = await db.category.create({ data: { name: 'Danh mục hoàn thử', slug: `dm-hoan-${tag}` } });
  categoryId = category.id;
  const product = await db.product.create({
    data: {
      name: NAME,
      slug: SLUG,
      description: '',
      categoryId,
      status: 'PUBLISHED',
      priceFrom: 200000,
      variants: {
        create: [{ sku: SKU, size: 'M', color: 'Đen', price: 200000, active: true, inventory: { create: { onHand: 8, reserved: 0 } } }],
      },
    },
    include: { variants: true },
  });
  productId = product.id;
  variantId = product.variants[0]!.id;
  const order = await db.order.create({
    data: {
      code: CODE,
      lookupTokenHash: randomUUID().replaceAll('-', '') + randomUUID().replaceAll('-', ''),
      status: 'SHIPPED',
      method: 'COD',
      source: 'WEB',
      recipientName: 'Khách thử hoàn hàng',
      phone: '0909888777',
      province: 'Thành phố Hồ Chí Minh',
      district: 'Quận 1',
      ward: 'Phường Bến Nghé',
      addressLine: '12 Nguyễn Huệ',
      subtotalVnd: 400000,
      shippingFeeVnd: 30000,
      totalVnd: 430000,
      trackingNumber: `GHN-FAIL-${tag.slice(0, 8)}`,
      settingsVersion: 0,
      version: 3,
      items: {
        create: [{
          variantId,
          productName: NAME,
          sku: SKU,
          size: 'M',
          color: 'Đen',
          unitPriceVnd: 200000,
          quantity: 2,
          lineTotalVnd: 400000,
        }],
      },
      history: {
        create: [{ fromStatus: 'PACKING', toStatus: 'SHIPPED', actorType: 'ADMIN', version: 3 }],
      },
    },
    select: { id: true },
  });
  orderId = order.id;
});

test.afterAll(async () => {
  if (!db) return;
  assertTestDatabase();
  try {
    if (orderId) {
      await db.orderStatusHistory.deleteMany({ where: { orderId } });
      await db.orderItem.deleteMany({ where: { orderId } });
      await db.idempotencyRecord.deleteMany({ where: { resourceId: orderId } });
      await db.order.deleteMany({ where: { id: orderId } });
    }
    if (productId) {
      await db.inventoryMovement.deleteMany({ where: { variant: { productId } } });
      await db.inventory.deleteMany({ where: { variant: { productId } } });
      await db.variant.deleteMany({ where: { productId } });
      await db.product.deleteMany({ where: { id: productId } });
    }
    if (categoryId) await db.category.deleteMany({ where: { id: categoryId } });
    const users = await db.user.findMany({ where: { email: adminEmail }, select: { id: true } });
    for (const user of users) {
      await db.session.deleteMany({ where: { sess: { path: ['userId'], equals: user.id } } });
      await db.user.deleteMany({ where: { id: user.id } });
    }
  } finally {
    await db.$disconnect();
  }
});

test('admin marks delivery failed without changing stock, then receives partial return back to shop', async ({ page }) => {
  test.setTimeout(60000);
  const held = () => db.inventory.findUniqueOrThrow({ where: { variantId }, select: { onHand: true, reserved: true } });
  const shippedStock = await held();

  await login(page);
  await page.goto(`/admin/orders/${orderId}`);
  await expect(page.getByRole('button', { name: 'Giao thất bại', exact: true })).toBeVisible();

  // Step 1: mark delivery failed — stock must NOT change.
  await page.getByRole('button', { name: 'Giao thất bại', exact: true }).click();
  const failDialog = page.getByRole('dialog');
  await failDialog.getByLabel(/Lý do giao thất bại/).fill(`Khách không nhận ${tag.slice(0, 8)}`);
  await failDialog.getByRole('button', { name: 'Giao thất bại', exact: true }).click();

  const history = page.getByRole('region', { name: 'Lịch sử trạng thái' });
  await expect(history).toContainText('Đã bàn giao vận chuyển → Giao thất bại');
  await expect(page.getByRole('button', { name: 'Nhận hàng hoàn về shop', exact: true })).toBeVisible();
  expect(await held()).toEqual(shippedStock);

  // Step 2: receive return with partial restock (2 received, 1 restockable).
  await page.getByRole('button', { name: 'Nhận hàng hoàn về shop', exact: true }).click();
  const returnDialog = page.getByRole('dialog');
  await returnDialog.getByLabel(`Bán lại được (${SKU})`).fill('1');
  await expect(returnDialog.getByRole('status')).toContainText('Sẽ cộng lại vào tồn kho: 1 sản phẩm');
  const returnReason = `Hoàn 1 bán lại, 1 lỗi ${tag.slice(0, 8)}`;
  await returnDialog.getByLabel(/Lý do \/ ghi chú kiểm hàng/).fill(returnReason);
  await returnDialog.getByRole('button', { name: 'Xác nhận nhận hoàn', exact: true }).click();

  await expect(history).toContainText('Giao thất bại → Đã trả về cửa hàng');
  await expect(history).toContainText(returnReason);
  await expect(page.getByRole('button', { name: 'Nhận hàng hoàn về shop', exact: true })).toHaveCount(0);
  expect(await held()).toEqual({ onHand: shippedStock.onHand + 1, reserved: shippedStock.reserved });

  const movement = await db.inventoryMovement.findUniqueOrThrow({
    where: { effectKey: `order:${orderId}:return-restock` },
  });
  expect(movement.delta).toBe(1);
  expect(movement.reason).toBe(`Nhận lại hàng hoàn đơn ${CODE}`);
});
