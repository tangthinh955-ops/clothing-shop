import { expect, test, type Page } from '@playwright/test';
import { hash } from 'argon2';
import { randomUUID } from 'node:crypto';
import { PrismaService } from '../../backend/dist/modules/prisma/prisma.service.js';
import { readEnvironment } from '../../backend/dist/config/environment.js';

const tag = randomUUID();
const SLUG = `vietqr-prod-${tag}`;
const PRODUCT_NAME = `Áo Khoác VietQR ${tag.slice(0, 8)}`;
const SKU = `VQR-${tag.slice(0, 8).toUpperCase()}`;
const adminEmail = `${tag}-vqr-admin@example.test`;
const password = 'admin-vqr-e2e-password-123!';

let db: PrismaService;
let categoryId = '';
let productId = '';

function assertOwnedDatabase() {
  const url = new URL(process.env['DATABASE_URL'] ?? '');
  const database = decodeURIComponent(url.pathname.slice(1));
  if (
    process.env['NODE_ENV'] !== 'test'
    || !['postgres:', 'postgresql:'].includes(url.protocol)
    || database !== process.env['CLOTHING_TEST_DATABASE']
    || !/^clothing_e2e_[0-9a-f]{16}_test$/.test(database)
  ) {
    throw new Error('VietQR payments E2E requires the isolated test runner database.');
  }
}

test.beforeAll(async () => {
  assertOwnedDatabase();
  db = new PrismaService(readEnvironment(process.env));
  const passwordHash = await hash(password);
  await db.user.create({
    data: { email: adminEmail, name: 'Admin VietQR E2E', role: 'ADMIN', passwordHash, emailVerifiedAt: new Date() },
  });
  await db.shopSettings.upsert({
    where: { id: 'default' },
    create: {
      id: 'default',
      shippingFeeVnd: 30000,
      bankDeadlineMinutes: 120,
      bankName: 'Vietcombank',
      bankBin: '970436',
      bankAccountNumber: '0123456789',
      bankAccountName: 'ADECY STUDIO',
    },
    update: {
      shippingFeeVnd: 30000,
      bankDeadlineMinutes: 120,
      bankName: 'Vietcombank',
      bankBin: '970436',
      bankAccountNumber: '0123456789',
      bankAccountName: 'ADECY STUDIO',
    },
  });
  const category = await db.category.create({ data: { name: 'Danh mục VietQR E2E', slug: `vqr-cat-${tag}`, active: true } });
  categoryId = category.id;
  const product = await db.product.create({
    data: {
      name: PRODUCT_NAME,
      slug: SLUG,
      description: 'Sản phẩm kiểm thử VietQR',
      categoryId,
      status: 'PUBLISHED',
      priceFrom: 300000,
      variants: {
        create: [
          { sku: SKU, size: 'L', color: 'Trắng', price: 300000, active: true, inventory: { create: { onHand: 5, reserved: 0 } } },
        ],
      },
    },
  });
  productId = product.id;
});

test.afterAll(async () => {
  if (!db) return;
  assertOwnedDatabase();
  try {
    const orders = await db.order.findMany({ where: { items: { some: { sku: SKU } } }, select: { id: true } });
    for (const { id } of orders) {
      await db.refund.deleteMany({ where: { orderId: id } });
      await db.refundObligation.deleteMany({ where: { orderId: id } });
      await db.paymentAllocation.deleteMany({ where: { orderId: id } });
      await db.payment.deleteMany({ where: { orderId: id } });
      await db.notificationDelivery.deleteMany({ where: { orderId: id } });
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
  await expect(page).toHaveURL(/\/admin/);
}

test('guest places a VietQR bank transfer order and admin records payment then confirms order', async ({ page }) => {
  test.setTimeout(60000);
  // 1. Guest selects color + size and adds product to cart
  await page.goto(`/products/${SLUG}`);
  await page.getByRole('group', { name: 'Chọn màu' }).getByRole('button', { name: 'Trắng', exact: true }).click();
  await page.getByRole('group', { name: 'Chọn size' }).getByRole('button', { name: 'L', exact: true }).click();
  await page.getByRole('button', { name: 'Thêm vào giỏ' }).click();
  await page.getByRole('button', { name: 'Đóng giỏ hàng' }).click();
  await page.goto('/checkout');

  // 2. Select VietQR bank transfer
  await page.getByLabel('Chuyển khoản ngân hàng (VietQR)').check();
  await expect(page.getByText('330.000')).toBeVisible();

  // 3. Fill shipping details and place order
  await page.getByLabel('Họ tên', { exact: true }).fill('Nguyễn Minh Khang');
  await page.getByLabel('Số điện thoại', { exact: true }).fill('0912345678');
  const province = page.getByRole('combobox', { name: 'Tỉnh/thành' });
  await province.fill('TP. Hồ Chí Minh');
  await page.getByRole('option', { name: 'TP. Hồ Chí Minh', exact: true }).click();
  const ward = page.getByRole('combobox', { name: 'Phường/xã/đặc khu' });
  await ward.fill('Phường Bến Thành');
  await page.getByRole('option', { name: 'Phường Bến Thành', exact: true }).click();
  await page.getByLabel('Địa chỉ cụ thể', { exact: true }).fill('12 Lê Lợi');
  await page.getByRole('button', { name: /Đặt hàng/ }).click();

  // 4. Verify local server-generated VietQR SVG is displayed
  const qrImg = page.getByRole('img', { name: 'Mã VietQR chuyển khoản' });
  await expect(qrImg).toBeVisible();
  const src = await qrImg.getAttribute('src');
  expect(src).toMatch(/^data:image\/svg\+xml/);
  await expect(page.getByText('0123456789')).toBeVisible();

  // Find created order ID in DB
  const createdOrder = await db.order.findFirstOrThrow({
    where: { items: { some: { sku: SKU } } },
    select: { id: true, code: true, method: true, bankDeadlineAt: true },
  });
  expect(createdOrder.method).toBe('BANK_TRANSFER');
  expect(createdOrder.bankDeadlineAt).not.toBeNull();

  // 5. Admin logs in, opens order detail, records full bank payment, and confirms order
  await loginAdmin(page);
  await page.goto(`/admin/orders/${createdOrder.id}`);
  await expect(page.getByText('Thanh toán & Hoàn tiền')).toBeVisible();

  await page.getByRole('button', { name: 'Ghi nhận chuyển khoản' }).click();
  await page.getByLabel('Mã giao dịch / đối soát').fill(`FT20261220${tag.slice(0, 6).toUpperCase()}`);
  await page.getByRole('button', { name: 'Xác nhận ghi nhận' }).click();

  await expect(page.getByText('Đã thanh toán đủ')).toBeVisible();

  // 6. Confirm the paid bank transfer order
  await page.getByRole('button', { name: 'Xác nhận đơn' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Xác nhận' }).click();
  await expect(page.getByText('Đã xác nhận')).toBeVisible();
});
