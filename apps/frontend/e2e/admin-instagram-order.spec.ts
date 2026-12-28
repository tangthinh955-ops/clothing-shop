import { expect, test, type Page } from '@playwright/test';
import { hash } from 'argon2';
import { randomUUID } from 'node:crypto';
import { PrismaService } from '../../backend/dist/modules/prisma/prisma.service.js';
import { readEnvironment } from '../../backend/dist/config/environment.js';

const tag = randomUUID();
const SLUG = `ig-order-${tag}`;
const PRODUCT_NAME = `Áo Instagram ${tag.slice(0, 8)}`;
const SKU = `IG-${tag.slice(0, 8).toUpperCase()}`;
const adminEmail = `${tag}-ig-admin@example.test`;
const password = 'admin-ig-order-e2e-password-123!';

let db: PrismaService;
let categoryId = '';
let productId = '';
let variantId = '';

function assertOwnedDatabase() {
  const url = new URL(process.env['DATABASE_URL'] ?? '');
  const database = decodeURIComponent(url.pathname.slice(1));
  if (
    process.env['NODE_ENV'] !== 'test'
    || !['postgres:', 'postgresql:'].includes(url.protocol)
    || database !== process.env['CLOTHING_TEST_DATABASE']
    || !/^clothing_e2e_[0-9a-f]{16}_test$/.test(database)
  ) {
    throw new Error('Instagram order E2E requires the isolated test runner database.');
  }
}

test.beforeAll(async () => {
  assertOwnedDatabase();
  db = new PrismaService(readEnvironment(process.env));
  const passwordHash = await hash(password);
  await db.user.create({
    data: { email: adminEmail, name: 'Admin Instagram E2E', role: 'ADMIN', passwordHash, emailVerifiedAt: new Date() },
  });
  await db.shopSettings.create({ data: { id: 'default', shippingFeeVnd: 30000, bankDeadlineMinutes: 120 } });
  const category = await db.category.create({ data: { name: 'Danh mục Instagram E2E', slug: `ig-cat-${tag}`, active: true } });
  categoryId = category.id;
  const product = await db.product.create({
    data: {
      name: PRODUCT_NAME,
      slug: SLUG,
      description: '',
      categoryId,
      status: 'PUBLISHED',
      priceFrom: 250000,
      variants: {
        create: [
          { sku: SKU, size: 'M', color: 'Đen', price: 250000, active: true, inventory: { create: { onHand: 5, reserved: 0 } } },
        ],
      },
    },
    include: { variants: true },
  });
  productId = product.id;
  variantId = product.variants[0]!.id;
});

test.afterAll(async () => {
  if (!db) return;
  assertOwnedDatabase();
  try {
    const orders = await db.order.findMany({ where: { items: { some: { sku: SKU } } }, select: { id: true } });
    for (const { id } of orders) {
      await db.orderNote.deleteMany({ where: { orderId: id } });
      await db.orderStatusHistory.deleteMany({ where: { orderId: id } });
      await db.orderItem.deleteMany({ where: { orderId: id } });
      await db.idempotencyRecord.deleteMany({ where: { resourceId: id } });
      await db.order.delete({ where: { id } });
    }
    await db.inventoryMovement.deleteMany({ where: { variant: { productId } } });
    await db.inventory.deleteMany({ where: { variant: { productId } } });
    await db.variant.deleteMany({ where: { productId } });
    await db.product.deleteMany({ where: { id: productId } });
    await db.category.deleteMany({ where: { id: categoryId } });
    await db.shopSettings.deleteMany({ where: { id: 'default' } });
    await db.user.deleteMany({ where: { email: adminEmail } });
  } finally {
    await db.$disconnect();
  }
});

async function loginAdmin(page: Page) {
  await page.goto('/login');
  await page.getByLabel('Email').fill(adminEmail);
  await page.getByLabel('Mật khẩu').fill(password);
  await page.getByRole('button', { name: 'Đăng nhập' }).click();
  await expect(page).not.toHaveURL(/\/login$/);
}

test('admin creates an Instagram COD order, reserves inventory, and sees customer lookup link', async ({ page }) => {
  await loginAdmin(page);
  await page.goto('/admin/orders');
  await page.getByRole('link', { name: 'Tạo đơn Instagram' }).click();
  await expect(page).toHaveURL(/\/admin\/orders\/new$/);

  await page.getByLabel('Tìm sản phẩm theo tên hoặc SKU').fill(SKU);
  await page.getByRole('button', { name: `Thêm ${SKU}` }).click();
  await page.getByRole('button', { name: `Tăng số lượng ${SKU}` }).click();
  await expect(page.getByLabel(`Số lượng ${SKU}`, { exact: true })).toHaveValue('2');

  await page.getByLabel(/Họ tên người nhận/).fill('Nguyễn Khách IG');
  await page.getByLabel(/Số điện thoại/).fill('0909333444');
  await page.getByLabel(/Tỉnh \/ Thành phố/).fill('TP. Hồ Chí Minh');
  await page.getByLabel(/Phường \/ Xã/).fill('Phường Bến Nghé');
  await page.getByLabel(/Địa chỉ chi tiết/).fill('88 Đồng Khởi');
  await page.getByLabel(/Ghi chú nội bộ/).fill('@khach_ig_e2e');

  await page.getByRole('button', { name: 'Tạo đơn Instagram' }).click();
  await expect(page).toHaveURL(/\/admin\/orders\/[0-9a-f-]+$/i);
  await expect(page.getByText(/Đã tạo đơn Instagram/)).toBeVisible();
  await expect(page.getByRole('button', { name: 'Sao chép link gửi khách' })).toBeVisible();

  const order = await db.order.findFirst({
    where: { items: { some: { sku: SKU } } },
    select: { source: true, method: true, status: true },
  });
  expect(order).toEqual({ source: 'INSTAGRAM', method: 'COD', status: 'PENDING' });

  const inventory = await db.inventory.findUnique({ where: { variantId }, select: { onHand: true, reserved: true } });
  expect(inventory).toEqual({ onHand: 5, reserved: 2 });
});
