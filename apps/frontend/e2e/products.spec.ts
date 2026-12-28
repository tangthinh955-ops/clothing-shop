import { expect, test } from '@playwright/test';
import { hash } from 'argon2';
import { randomUUID } from 'node:crypto';
import { unlink } from 'node:fs/promises';
import path from 'node:path';
import sharp from 'sharp';
import { PrismaService } from '../../backend/dist/modules/prisma/prisma.service.js';
import { readEnvironment } from '../../backend/dist/config/environment.js';

const prefix = `products-${randomUUID()}`;
const shortTag = randomUUID().replaceAll('-', '').slice(0, 8);
const adminEmail = `${prefix}-admin@example.test`;
const customerEmail = `${prefix}-customer@example.test`;
const password = 'products-e2e-only-password-123!';
const multiName = `Áo sơ mi đa size ${shortTag}`;
const multiSlug = `ao-so-mi-da-size-${shortTag}`;
const slugs = [
  `${prefix}-one`, `${prefix}-two`, `${prefix}-edit`, `${prefix}-tab`, `${prefix}-blocked`, `${prefix}-sku-owner`,
  multiSlug, `${prefix}-filter-draft`, `${prefix}-filter-hidden`,
] as const;
const sku = `M33-${randomUUID()}`;
// Valid boundary: 64 characters without hyphens or other natural wrap points.
const editSku = 'W'.repeat(32) + randomUUID().replaceAll('-', '').toUpperCase();
const publishedSku = `M341P-${randomUUID()}`.toUpperCase();
const tabSku = `M341T-${randomUUID()}`.toUpperCase();
const addedSku = `M342A-${randomUUID()}`.toUpperCase();
const takenSku = `M342T-${randomUUID()}`.toUpperCase();
let categoryId = '';
let extraCategoryId = '';
let db: PrismaService | undefined;

function assertTestDatabase() {
  let valid = false;
  try {
    const url = new URL(process.env['DATABASE_URL'] ?? '');
    valid = process.env['NODE_ENV'] === 'test' && ['postgres:', 'postgresql:'].includes(url.protocol)
      && decodeURIComponent(url.pathname).endsWith('_test');
  } catch { /* Do not print credentials. */ }
  if (!valid) throw new Error('Product E2E requires NODE_ENV=test and a PostgreSQL *_test database');
}

test.beforeAll(async () => {
  assertTestDatabase();
  db = new PrismaService(readEnvironment(process.env));
  const passwordHash = await hash(password);
  await db.user.createMany({ data: [
    { email: adminEmail, name: 'Admin sản phẩm thử', role: 'ADMIN', passwordHash, emailVerifiedAt: new Date() },
    { email: customerEmail, name: 'Khách sản phẩm thử', role: 'CUSTOMER', passwordHash, emailVerifiedAt: new Date() },
  ] });
  const category = await db.category.create({ data: { name: 'Danh mục sản phẩm thử', slug: `${prefix}-category`, active: true } });
  categoryId = category.id;
  const extraCategory = await db.category.create({ data: { name: `Danh mục lọc ${shortTag}`, slug: `${prefix}-extra-category`, active: true } });
  extraCategoryId = extraCategory.id;
});

test.afterAll(async () => {
  assertTestDatabase();
  if (!db) return;
  try {
    const products = await db.product.findMany({ where: { slug: { in: [...slugs] } }, select: { id: true } });
    const productIds = products.map((product) => product.id);
    await db.productImage.deleteMany({ where: { productId: { in: productIds } } });
    await db.inventoryMovement.deleteMany({ where: { variant: { productId: { in: productIds } } } });
    await db.inventory.deleteMany({ where: { variant: { productId: { in: productIds } } } });
    await db.variant.deleteMany({ where: { productId: { in: productIds } } });
    await db.product.deleteMany({ where: { id: { in: productIds } } });
    if (categoryId) await db.category.delete({ where: { id: categoryId } });
    if (extraCategoryId) await db.category.delete({ where: { id: extraCategoryId } });
    const users = await db.user.findMany({ where: { email: { in: [adminEmail, customerEmail] } }, select: { id: true } });
    for (const user of users) {
      const assets = await db.uploadAsset.findMany({ where: { ownerId: user.id } });
      await db.uploadAsset.deleteMany({ where: { ownerId: user.id } });
      for (const asset of assets) {
        if (/^[0-9a-f-]{36}\.webp$/.test(asset.storageKey)) {
          await unlink(path.resolve('../../.local/test-uploads', asset.storageKey)).catch(() => undefined);
        }
      }
      await db.session.deleteMany({ where: { sess: { path: ['userId'], equals: user.id } } });
      await db.user.delete({ where: { id: user.id } });
    }
  } finally { await db.$disconnect(); }
});

async function login(page: import('@playwright/test').Page, email: string) {
  await page.getByLabel('Email', { exact: true }).fill(email);
  await page.getByLabel('Mật khẩu', { exact: true }).fill(password);
  const [response] = await Promise.all([
    page.waitForResponse((answer) => {
      const path = new URL(answer.url()).pathname;
      return path === '/api/v1/auth/login' || (path === '/api/v1/auth/csrf' && !answer.ok());
    }),
    page.getByRole('button', { name: 'Đăng nhập', exact: true }).click(),
  ]);
  expect(response.status(), `Login API: ${new URL(response.url()).pathname}`).toBe(200);
}

test('admin creates one-variant drafts, persists through refresh, handles duplicate identifiers and keeps drafts private', async ({ page }, info) => {
  test.setTimeout(60000); // Several create attempts exercise native validation and two unique constraints.
  await page.goto('/login');
  await login(page, adminEmail);
  await expect(page).toHaveURL(/\/admin$/);
  await page.getByRole('link', { name: 'Sản phẩm', exact: true }).click();
  await page.getByRole('link', { name: 'Thêm sản phẩm', exact: true }).click();
  await page.setViewportSize({ width: 390, height: 844 });
  await page.getByLabel('Tên sản phẩm', { exact: true }).fill('Áo cotton nháp thử');
  await page.getByLabel('Đường dẫn sản phẩm', { exact: true }).fill(slugs[0]);
  await page.getByLabel('Danh mục', { exact: true }).selectOption(categoryId);
  await page.getByLabel('Mô tả', { exact: true }).fill('Mô tả sản phẩm dùng thử');
  await page.getByLabel('Giá bán (VND)', { exact: true }).fill('1.5');
  const firstGroup1 = page.getByRole('region', { name: 'Nhóm màu 1', exact: true });
  await firstGroup1.getByLabel('Màu 1', { exact: true }).fill('Đen');
  const firstSizes = firstGroup1.getByRole('group', { name: 'Chọn size cho màu 1', exact: true });
  await expect(firstSizes.getByRole('button', { name: 'M', exact: true })).toHaveAttribute('aria-pressed', 'true');
  await firstGroup1.getByRole('button', { name: /^Xem \/ sửa mã SKU/ }).click();
  await firstGroup1.getByLabel('SKU Đen - M', { exact: true }).fill(sku.toLowerCase());
  await page.getByRole('button', { name: 'Lưu sản phẩm', exact: true }).click();
  await expect(page).toHaveURL(/\/admin\/products\/new$/);
  await expect(page.getByText('Giá phải là số nguyên từ 1 đến 100.000.000 VND.')).toBeVisible();
  await page.getByLabel('Giá bán (VND)', { exact: true }).fill('250000');
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  await page.screenshot({ path: info.outputPath('product-create-mobile.png'), fullPage: true });
  await page.getByRole('button', { name: 'Lưu sản phẩm', exact: true }).click();
  await expect(page).toHaveURL(/\/admin\/products\/[0-9a-f-]+$/);
  await expect(page.getByText('Đã tạo sản phẩm nháp “Áo cotton nháp thử”. Bạn có thể tải ảnh và xuất bản ngay tại đây.')).toBeVisible();
  await page.getByRole('link', { name: 'Về danh sách sản phẩm', exact: true }).click();
  await expect(page).toHaveURL(/\/admin\/products$/);
  await expect(page.getByRole('heading', { name: 'Áo cotton nháp thử', exact: true })).toBeVisible();
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Áo cotton nháp thử', exact: true })).toBeVisible();
  await expect(page.getByText(sku.toUpperCase(), { exact: true })).toBeVisible();
  if (!db) throw new Error('Missing test DB');
  const saved = await db.product.findUniqueOrThrow({ where: { slug: slugs[0] }, include: { variants: { include: { inventory: true } } } });
  expect(saved.status).toBe('DRAFT');
  expect(saved.variants).toHaveLength(1);
  expect(saved.variants[0]).toMatchObject({ sku: sku.toUpperCase(), size: 'M', color: 'đen', price: expect.anything(), active: true,
    inventory: { onHand: 0, reserved: 0 } });
  expect(Number(saved.variants[0]?.price)).toBe(250000);
  const publicList: { items: { id: string }[] } = await (await page.request.get('/api/v1/products')).json();
  expect(publicList.items.some((row) => row.id === saved.id)).toBe(false);
  expect((await page.request.get(`/api/v1/products/${slugs[0]}`)).status()).toBe(404);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  await page.screenshot({ path: info.outputPath('products-list-mobile.png'), fullPage: true });

  await page.getByRole('link', { name: 'Thêm sản phẩm', exact: true }).click();
  await page.getByLabel('Tên sản phẩm', { exact: true }).fill('Áo cotton nháp thứ hai');
  await page.getByLabel('Đường dẫn sản phẩm', { exact: true }).fill(slugs[1]);
  await page.getByLabel('Danh mục', { exact: true }).selectOption(categoryId);
  await page.getByLabel('Giá bán (VND)', { exact: true }).fill('270000');
  const secondGroup1 = page.getByRole('region', { name: 'Nhóm màu 1', exact: true });
  await secondGroup1.getByLabel('Màu 1', { exact: true }).fill('Trắng');
  await secondGroup1.getByRole('button', { name: /^Xem \/ sửa mã SKU/ }).click();
  await secondGroup1.getByLabel('SKU Trắng - M', { exact: true }).fill(sku);
  await page.getByRole('button', { name: 'Lưu sản phẩm', exact: true }).click();
  await expect(page.getByRole('alert')).toContainText('đã được sử dụng');
  await expect(page.getByLabel('Tên sản phẩm', { exact: true })).toHaveValue('Áo cotton nháp thứ hai');
  await secondGroup1.getByLabel('SKU Trắng - M', { exact: true }).fill(`${sku}-SECOND`);
  await page.getByLabel('Đường dẫn sản phẩm', { exact: true }).fill(slugs[0]);
  await page.getByRole('button', { name: 'Lưu sản phẩm', exact: true }).click();
  await expect(page.getByRole('alert')).toContainText('đã được sử dụng');
  await page.getByLabel('Đường dẫn sản phẩm', { exact: true }).fill(slugs[1]);
  await page.getByRole('button', { name: 'Lưu sản phẩm', exact: true }).click();
  await expect(page).toHaveURL(/\/admin\/products\/[0-9a-f-]+$/);
  await expect(page.getByText('Đã tạo sản phẩm nháp “Áo cotton nháp thứ hai”. Bạn có thể tải ảnh và xuất bản ngay tại đây.')).toBeVisible();
  await page.getByRole('link', { name: 'Về danh sách sản phẩm', exact: true }).click();
  await expect(page).toHaveURL(/\/admin\/products$/);
  await expect(page.getByRole('heading', { name: 'Áo cotton nháp thứ hai', exact: true })).toBeVisible();
  expect(await db.product.count({ where: { slug: { in: [...slugs] } } })).toBe(2);
});

test('anonymous and CUSTOMER cannot list or create admin products', async ({ page }) => {
  await page.goto('/admin/products/new');
  await expect(page).toHaveURL(/\/login$/);
  expect((await page.request.get('/api/v1/admin/products')).status()).toBe(401);
  const anonymousToken: { csrfToken: string } = await (await page.request.get('/api/v1/auth/csrf')).json();
  const payload = { name: 'Không được tạo', slug: slugs[0], description: '', categoryId,
    variants: [{ sku, size: 'M', color: 'đen', price: 250000, active: true }] };
  const patchPayload = { name: 'Không được sửa', slug: slugs[0], description: '', categoryId,
    variants: [{ id: randomUUID(), sku, size: 'M', color: 'đen', price: 250000, active: true }], expectedVersion: 0 };
  expect((await page.request.post('/api/v1/admin/products', { data: payload,
    headers: { Origin: 'http://127.0.0.1:5174', 'X-CSRF-Token': anonymousToken.csrfToken },
  })).status()).toBe(401);
  expect((await page.request.patch(`/api/v1/admin/products/${randomUUID()}`, { data: patchPayload,
    headers: { Origin: 'http://127.0.0.1:5174', 'X-CSRF-Token': anonymousToken.csrfToken },
  })).status()).toBe(401);
  await login(page, customerEmail);
  await expect(page).toHaveURL(/\/account$/);
  await page.goto('/admin/products');
  await expect(page).toHaveURL(/\/account$/);
  await page.goto('/admin/products/new');
  await expect(page).toHaveURL(/\/account$/);
  expect((await page.request.get('/api/v1/admin/products')).status()).toBe(403);
  const token: { csrfToken: string } = await (await page.request.get('/api/v1/auth/csrf')).json();
  expect((await page.request.post('/api/v1/admin/products', { data: payload,
    headers: { Origin: 'http://127.0.0.1:5174', 'X-CSRF-Token': token.csrfToken },
  })).status()).toBe(403);
  expect((await page.request.patch(`/api/v1/admin/products/${randomUUID()}`, { data: patchPayload,
    headers: { Origin: 'http://127.0.0.1:5174', 'X-CSRF-Token': token.csrfToken },
  })).status()).toBe(403);
});

test('admin edits draft variants: keeps ids and stock, adds a variant, turns one off and gets server conflicts for taken SKUs', async ({ page }, info) => {
  test.setTimeout(60000);
  if (!db) throw new Error('Missing test DB');
  const draft = await db.product.create({ data: { name: 'Áo cotton cần sửa thử', slug: slugs[2], description: 'Mô tả trước khi sửa', categoryId,
    priceFrom: 250000, variants: { create: { sku: editSku, size: 'M', color: 'đen', price: 250000, active: true, inventory: { create: {} } } } } });
  await db.product.create({ data: { name: 'Sản phẩm giữ SKU thử', slug: slugs[5], description: '', categoryId,
    priceFrom: 100000, variants: { create: { sku: takenSku, size: 'M', color: 'xám', price: 100000, active: true, inventory: { create: {} } } } } });
  const variant = await db.variant.findUniqueOrThrow({ where: { sku: editSku } });
  await page.goto('/login');
  await login(page, adminEmail);
  await expect(page).toHaveURL(/\/admin$/);
  await page.goto('/admin/products');
  await page.getByRole('link', { name: 'Sửa Áo cotton cần sửa thử', exact: true }).click();
  await expect(page).toHaveURL(new RegExp(`/admin/products/${draft.id}$`));
  await expect(page.getByLabel('Tên sản phẩm', { exact: true })).toHaveValue('Áo cotton cần sửa thử');
  await expect(page.getByLabel('Đường dẫn sản phẩm', { exact: true })).toHaveValue(slugs[2]);
  await expect(page.getByLabel('Danh mục', { exact: true })).toHaveValue(categoryId);
  await expect(page.getByLabel('Mô tả', { exact: true })).toHaveValue('Mô tả trước khi sửa');
  await expect(page.getByLabel('Giá bán (VND)', { exact: true })).toHaveValue('250000');
  const editGroup1 = page.getByRole('region', { name: 'Nhóm màu 1', exact: true });
  await expect(editGroup1.getByLabel('Màu 1', { exact: true })).toHaveValue('đen');
  await editGroup1.getByRole('button', { name: /^Xem \/ sửa mã SKU/ }).click();
  await expect(editGroup1.getByLabel('SKU đen - M', { exact: true })).toHaveValue(editSku);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.getByLabel('Tên sản phẩm', { exact: true }).fill('Áo cotton đã sửa thử');
  await page.getByLabel('Mô tả', { exact: true }).fill('Mô tả đã sửa thử');
  await page.getByLabel('Giá bán (VND)', { exact: true }).fill('199000');
  const editSizes = editGroup1.getByRole('group', { name: 'Chọn size cho màu 1', exact: true });
  await editSizes.getByRole('button', { name: 'L', exact: true }).click();
  await expect(editGroup1.getByLabel('SL đen - L', { exact: true })).toHaveValue('0');
  await editGroup1.getByLabel('SL đen - L', { exact: true }).fill('5');
  await editGroup1.getByLabel('SKU đen - L', { exact: true }).fill(takenSku);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  await page.screenshot({ path: info.outputPath('product-edit-variants-mobile.png'), fullPage: true });
  await page.getByRole('button', { name: 'Lưu thay đổi', exact: true }).click();
  await expect(page.getByText('Sản phẩm đã thay đổi, hoặc đường dẫn, SKU hoặc tổ hợp size/màu bị trùng. Hãy tải dữ liệu mới, kiểm tra lại rồi thử lại.')).toBeVisible();
  await expect(editGroup1.getByLabel('SKU đen - L', { exact: true })).toHaveValue(takenSku);
  await expect(editGroup1.getByLabel('SL đen - L', { exact: true })).toHaveValue('5');
  await expect(page.getByLabel('Giá bán (VND)', { exact: true })).toHaveValue('199000');
  const unchanged = await db.product.findUniqueOrThrow({ where: { id: draft.id }, include: { variants: true } });
  expect(unchanged.version).toBe(0);
  expect(unchanged.variants).toHaveLength(1);
  expect(Number(unchanged.variants[0]?.price)).toBe(250000);
  await editGroup1.getByLabel('SKU đen - L', { exact: true }).fill(addedSku);
  await editSizes.getByRole('button', { name: 'M', exact: true }).click();
  await expect(editSizes.getByRole('button', { name: 'M (đang tắt)', exact: true })).toHaveAttribute('aria-pressed', 'false');
  await page.getByRole('button', { name: 'Lưu thay đổi', exact: true }).click();
  await expect(page).toHaveURL(/\/admin\/products$/);
  await expect(page.getByText('Đã cập nhật sản phẩm “Áo cotton đã sửa thử”.')).toBeVisible();
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Áo cotton đã sửa thử', exact: true })).toBeVisible();
  const saved = await db.product.findUniqueOrThrow({ where: { id: draft.id }, include: { variants: { include: { inventory: true } } } });
  expect(saved).toMatchObject({ name: 'Áo cotton đã sửa thử', description: 'Mô tả đã sửa thử', status: 'DRAFT', version: 1, slug: slugs[2] });
  expect(Number(saved.priceFrom)).toBe(199000);
  expect(saved.variants).toHaveLength(2);
  const original = saved.variants.find((row) => row.id === variant.id);
  expect(original).toMatchObject({ sku: editSku, size: 'M', color: 'đen', active: false, inventory: { onHand: 0, reserved: 0 } });
  expect(Number(original?.price)).toBe(199000);
  const added = saved.variants.find((row) => row.sku === addedSku);
  expect(added).toMatchObject({ size: 'L', color: 'đen', active: true, inventory: { onHand: 5, reserved: 0 } });
  expect(Number(added?.price)).toBe(199000);
  await page.goto(`/admin/products/${draft.id}`);
  await expect(page.getByLabel('Giá bán (VND)', { exact: true })).toHaveValue('199000');
  const reloadedGroup1 = page.getByRole('region', { name: 'Nhóm màu 1', exact: true });
  const reloadedSizes = reloadedGroup1.getByRole('group', { name: 'Chọn size cho màu 1', exact: true });
  await expect(reloadedSizes.getByRole('button', { name: 'M (đang tắt)', exact: true })).toHaveAttribute('aria-pressed', 'false');
  await expect(reloadedSizes.getByRole('button', { name: 'L', exact: true })).toHaveAttribute('aria-pressed', 'true');
  await expect(reloadedGroup1.getByText('Còn bán: 5', { exact: true })).toBeVisible();
  await expect(reloadedGroup1.getByText('(Thực có 5 · Đang giữ 0)', { exact: true })).toBeVisible();
  await expect(reloadedGroup1.getByRole('link', { name: `Điều chỉnh kho ${addedSku}`, exact: true }))
    .toHaveAttribute('href', `/admin/inventory?variantId=${added!.id}`);
  await reloadedGroup1.getByRole('button', { name: /^Xem \/ sửa mã SKU/ }).click();
  await expect(reloadedGroup1.getByLabel('SKU đen - M', { exact: true })).toHaveValue(editSku);
  await expect(reloadedGroup1.getByLabel('SKU đen - L', { exact: true })).toHaveValue(addedSku);
  await expect(reloadedGroup1.getByRole('button', { name: /Xóa màu/ })).toHaveCount(0);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
});

test('two tabs editing the same draft: the stale one is rejected and only rebases through Tải dữ liệu mới', async ({ page, context }) => {
  test.setTimeout(60000);
  if (!db) throw new Error('Missing test DB');
  const draft = await db.product.create({ data: { name: 'Áo hai tab thử', slug: slugs[3], description: '', categoryId,
    priceFrom: 250000, variants: { create: { sku: tabSku, size: 'L', color: 'trắng', price: 300000, active: true, inventory: { create: {} } } } } });
  await page.goto('/login');
  await login(page, adminEmail);
  await expect(page).toHaveURL(/\/admin$/);
  await page.goto(`/admin/products/${draft.id}`);
  const first = page.getByRole('form', { name: 'Sửa sản phẩm nháp', exact: true });
  await expect(first.getByLabel('Tên sản phẩm', { exact: true })).toHaveValue('Áo hai tab thử');
  await first.getByLabel('Tên sản phẩm', { exact: true }).fill('Bản nhập tab một');
  const other = await context.newPage();
  try {
    await other.goto(`/admin/products/${draft.id}`);
    const second = other.getByRole('form', { name: 'Sửa sản phẩm nháp', exact: true });
    await second.getByLabel('Tên sản phẩm', { exact: true }).fill('Tab hai đã lưu');
    await second.getByRole('button', { name: 'Lưu thay đổi', exact: true }).click();
    await expect(other).toHaveURL(/\/admin\/products$/);
    await page.bringToFront();
    await first.getByRole('button', { name: 'Lưu thay đổi', exact: true }).click();
    await expect(page.getByText('Sản phẩm đã thay đổi, hoặc đường dẫn, SKU hoặc tổ hợp size/màu bị trùng. Hãy tải dữ liệu mới, kiểm tra lại rồi thử lại.')).toBeVisible();
    await expect(first.getByLabel('Tên sản phẩm', { exact: true })).toHaveValue('Bản nhập tab một');
    expect(await db.product.findUniqueOrThrow({ where: { id: draft.id } })).toMatchObject({ name: 'Tab hai đã lưu', version: 1 });
    await page.getByRole('button', { name: 'Tải dữ liệu mới', exact: true }).click();
    await expect(first.getByLabel('Tên sản phẩm', { exact: true })).toHaveValue('Tab hai đã lưu');
    await first.getByLabel('Tên sản phẩm', { exact: true }).fill('Tab một lưu sau khi tải mới');
    await first.getByRole('button', { name: 'Lưu thay đổi', exact: true }).click();
    await expect(page).toHaveURL(/\/admin\/products$/);
    await expect(page.getByText('Đã cập nhật sản phẩm “Tab một lưu sau khi tải mới”.')).toBeVisible();
    expect(await db.product.findUniqueOrThrow({ where: { id: draft.id } })).toMatchObject({ name: 'Tab một lưu sau khi tải mới', version: 2 });
  } finally { await other.close(); }
});

test('admin edits a published product and the shop shows the change at once', async ({ page }) => {
  if (!db) throw new Error('Missing test DB');
  const published = await db.product.create({ data: { name: 'Áo đã xuất bản thử', slug: slugs[4], description: '', categoryId,
    status: 'PUBLISHED', priceFrom: 250000,
    variants: { create: { sku: publishedSku, size: 'M', color: 'xanh', price: 250000, active: true, inventory: { create: {} } } } } });
  await page.goto('/login');
  await login(page, adminEmail);
  await expect(page).toHaveURL(/\/admin$/);
  await page.goto(`/admin/products/${published.id}`);
  await expect(page.getByRole('heading', { name: 'Sửa sản phẩm đang bán', level: 1 })).toBeVisible();
  await expect(page.getByText(/Khách đang xem sản phẩm này/)).toBeVisible();
  await page.getByLabel('Tên sản phẩm', { exact: true }).fill('Áo đang bán đã sửa thử');
  await page.getByLabel('Giá bán (VND)', { exact: true }).fill('270000');
  await page.getByRole('button', { name: 'Lưu thay đổi', exact: true }).click();
  await expect(page.getByText('Đã cập nhật sản phẩm “Áo đang bán đã sửa thử”.')).toBeVisible();
  expect(await db.product.findUniqueOrThrow({ where: { id: published.id } })).toMatchObject({ status: 'PUBLISHED', version: 1 });
  await page.goto(`/products/${slugs[4]}`);
  await expect(page.getByRole('heading', { name: 'Áo đang bán đã sửa thử', exact: true })).toBeVisible();
  await expect(page.getByText(/^270\.000\s*₫$/)).toBeVisible();
});

test('admin creates multi-size product with auto-slug/SKU in one save, views cover thumbnail, and persists filters on reload', async ({ page }) => {
  test.setTimeout(90000);
  if (!db) throw new Error('Missing test DB');
  const filterDraftSku = `FD-${shortTag}`.toUpperCase();
  const filterHiddenSku = `FH-${shortTag}`.toUpperCase();
  const filterDraftName = `Quần lọc nháp ${shortTag}`;
  const filterHiddenName = `Váy lọc ẩn ${shortTag}`;

  await page.goto('/login');
  await login(page, adminEmail);
  await expect(page).toHaveURL(/\/admin$/);

  await page.goto('/admin/products/new');
  await page.setViewportSize({ width: 390, height: 844 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  await page.setViewportSize({ width: 1280, height: 720 });

  await page.getByLabel('Tên sản phẩm', { exact: true }).fill(multiName);
  await expect(page.getByLabel('Đường dẫn sản phẩm', { exact: true })).toHaveValue(multiSlug);
  await page.getByLabel('Danh mục', { exact: true }).selectOption(categoryId);
  await page.getByLabel('Giá bán (VND)', { exact: true }).fill('320000');

  const multiGroup1 = page.getByRole('region', { name: 'Nhóm màu 1', exact: true });
  await multiGroup1.getByLabel('Màu 1', { exact: true }).fill('Đen');
  const multiSizes1 = multiGroup1.getByRole('group', { name: 'Chọn size cho màu 1', exact: true });
  await multiSizes1.getByRole('button', { name: 'S', exact: true }).click();
  await expect(multiSizes1.getByRole('button', { name: 'S', exact: true })).toHaveAttribute('aria-pressed', 'true');
  await expect(multiSizes1.getByRole('button', { name: 'M', exact: true })).toHaveAttribute('aria-pressed', 'true');
  await expect(multiGroup1.getByLabel('SL Đen - S', { exact: true })).toHaveValue('0');
  await expect(multiGroup1.getByLabel('SL Đen - M', { exact: true })).toHaveValue('0');
  await multiGroup1.getByLabel('SL Đen - M', { exact: true }).fill('10');

  await page.getByRole('button', { name: 'Thêm màu khác', exact: true }).click();
  await expect(page.getByRole('region', { name: 'Nhóm màu 2', exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Xóa màu 2', exact: true }).click();
  await expect(page.getByRole('region', { name: 'Nhóm màu 2', exact: true })).toHaveCount(0);

  await multiGroup1.getByRole('button', { name: 'Xem / sửa mã SKU (2 size)', exact: true }).click();
  const expectedSku1 = `${multiSlug.toUpperCase()}-DEN-M`;
  const expectedSku2 = `${multiSlug.toUpperCase()}-DEN-S`;
  await expect(multiGroup1.getByLabel('SKU Đen - M', { exact: true })).toHaveValue(expectedSku1);
  await expect(multiGroup1.getByLabel('SKU Đen - S', { exact: true })).toHaveValue(expectedSku2);

  await page.getByRole('button', { name: 'Lưu sản phẩm', exact: true }).click();
  await expect(page).toHaveURL(/\/admin\/products\/[0-9a-f-]+$/);
  await expect(page.getByText(`Đã tạo sản phẩm nháp “${multiName}”. Bạn có thể tải ảnh và xuất bản ngay tại đây.`)).toBeVisible();
  await page.getByRole('link', { name: 'Về danh sách sản phẩm', exact: true }).click();
  await expect(page).toHaveURL(/\/admin\/products$/);
  const table = page.getByRole('table', { name: 'Bảng sản phẩm' });
  const createdRow = table.getByRole('row').filter({ hasText: multiName });
  await expect(createdRow).toBeVisible();
  await expect(createdRow.getByRole('cell').nth(3)).toHaveText('10');
  await expect(createdRow).toContainText('2 size');
  await expect(createdRow).not.toContainText('2 biến thể');
  await expect(createdRow).toContainText(/320\.000\s*₫/);
  await expect(createdRow).not.toContainText('Từ ');
  await expect(createdRow).toContainText('Nháp');

  const saved = await db.product.findUniqueOrThrow({ where: { slug: multiSlug }, include: { variants: { include: { inventory: true } } } });
  expect(saved.status).toBe('DRAFT');
  expect(saved.variants.map((variant) => variant.size).sort()).toEqual(['M', 'S']);
  expect(saved.variants.map((variant) => variant.sku).sort()).toEqual([expectedSku1, expectedSku2].sort());
  const savedM = saved.variants.find((variant) => variant.size === 'M');
  const savedS = saved.variants.find((variant) => variant.size === 'S');
  expect(savedM?.inventory).toMatchObject({ onHand: 10, reserved: 0 });
  expect(savedS?.inventory).toMatchObject({ onHand: 0, reserved: 0 });

  // 2-column edit layout, saved stock display, cover image upload, publish, and Inventory deep-link.
  await page.goto(`/admin/products/${saved.id}`);
  await expect(page.getByRole('heading', { name: 'Thông tin sản phẩm', level: 2 })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Trạng thái', level: 2 })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Ảnh sản phẩm', level: 2 })).toBeVisible();
  const editMultiGroup1 = page.getByRole('region', { name: 'Nhóm màu 1', exact: true });
  await expect(editMultiGroup1.getByText('Còn bán: 10', { exact: true })).toBeVisible();
  await expect(editMultiGroup1.getByText('(Thực có 10 · Đang giữ 0)', { exact: true })).toBeVisible();
  await expect(editMultiGroup1.getByText('Còn bán: 0', { exact: true })).toBeVisible();
  const adjustLink = editMultiGroup1.getByRole('link', { name: `Điều chỉnh kho ${expectedSku1}`, exact: true });
  await expect(adjustLink).toHaveAttribute('href', `/admin/inventory?variantId=${savedM!.id}`);
  await page.setViewportSize({ width: 390, height: 844 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  await page.setViewportSize({ width: 1280, height: 720 });

  const coverPng = await sharp({ create: { width: 300, height: 400, channels: 3, background: '#355c7d' } }).png().toBuffer();
  await page.getByLabel('Tải ảnh sản phẩm').setInputFiles({ name: 'cover.png', mimeType: 'image/png', buffer: coverPng });
  await expect(page.getByRole('img', { name: `Ảnh 1 của ${multiName} (chưa lưu)` })).toBeVisible();
  await page.getByRole('button', { name: 'Lưu thứ tự ảnh', exact: true }).click();
  await expect(page.getByText('Đã lưu ảnh sản phẩm.')).toBeVisible();
  await page.getByRole('button', { name: 'Xuất bản', exact: true }).click();
  await expect(page.getByText('Đã xuất bản sản phẩm.')).toBeVisible();

  await adjustLink.click();
  await expect(page).toHaveURL(new RegExp(`/admin/inventory\\?variantId=${savedM!.id}$`));
  const inventoryRow = page.getByRole('table', { name: 'Bảng tồn kho' }).getByRole('row', { name: expectedSku1, exact: true });
  await expect(inventoryRow).toBeVisible();
  await expect(inventoryRow.getByRole('cell').nth(1)).toHaveText('10');
  await expect(inventoryRow.getByRole('cell').nth(2)).toHaveText('0');
  await expect(inventoryRow.getByRole('cell').nth(3)).toHaveText('10');

  await db.product.create({ data: {
    name: filterDraftName, slug: `${prefix}-filter-draft`, description: '', categoryId: extraCategoryId, status: 'DRAFT', priceFrom: 180000,
    variants: { create: { sku: filterDraftSku, size: 'M', color: 'trắng', price: 180000, active: true, inventory: { create: {} } } },
  } });
  await db.product.create({ data: {
    name: filterHiddenName, slug: `${prefix}-filter-hidden`, description: '', categoryId, status: 'HIDDEN', priceFrom: 210000,
    variants: { create: { sku: filterHiddenSku, size: 'L', color: 'be', price: 210000, active: true, inventory: { create: {} } } },
  } });

  await page.goto('/admin/products');
  const publishedRow = table.getByRole('row').filter({ hasText: multiName });
  await expect(publishedRow).toBeVisible();
  const coverImg = publishedRow.getByRole('img', { name: `Ảnh bìa ${multiName}`, exact: true });
  await expect(coverImg).toBeVisible();
  await expect.poll(() => coverImg.evaluate((element: HTMLImageElement) => element.naturalWidth)).toBeGreaterThan(0);

  // Search by SKU and verify reload persistence.
  const searchBox = page.getByLabel('Tìm theo tên hoặc SKU', { exact: true });
  await searchBox.fill(filterDraftSku);
  await page.getByRole('button', { name: 'Tìm', exact: true }).click();
  await expect(page).toHaveURL(new RegExp(`q=${filterDraftSku}`));
  await expect(table.getByRole('row').filter({ hasText: filterDraftName })).toBeVisible();
  await expect(publishedRow).toHaveCount(0);
  await page.reload();
  await expect(page.getByLabel('Tìm theo tên hoặc SKU', { exact: true })).toHaveValue(filterDraftSku);
  await expect(table.getByRole('row').filter({ hasText: filterDraftName })).toBeVisible();

  // Search by name.
  await page.getByLabel('Tìm theo tên hoặc SKU', { exact: true }).fill(multiName);
  await page.getByRole('button', { name: 'Tìm', exact: true }).click();
  await expect(publishedRow).toBeVisible();
  await expect(table.getByRole('row').filter({ hasText: filterDraftName })).toHaveCount(0);

  // Clear filters, then filter by status (Đang bán / Đã ẩn) and reload.
  await page.getByRole('button', { name: 'Xóa bộ lọc', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Xóa bộ lọc', exact: true })).toHaveCount(0);
  await expect(page).toHaveURL(/\/admin\/products$/);
  const statusGroup = page.getByRole('group', { name: 'Lọc trạng thái sản phẩm' });
  await statusGroup.getByRole('button', { name: 'Đang bán', exact: true }).click();
  await expect(page).toHaveURL(/status=PUBLISHED/);
  await expect(publishedRow).toBeVisible();
  await expect(table.getByRole('row').filter({ hasText: filterDraftName })).toHaveCount(0);
  await expect(table.getByRole('row').filter({ hasText: filterHiddenName })).toHaveCount(0);
  await page.reload();
  await expect(statusGroup.getByRole('button', { name: 'Đang bán', exact: true })).toHaveAttribute('aria-pressed', 'true');
  await expect(publishedRow).toBeVisible();

  await statusGroup.getByRole('button', { name: 'Đã ẩn', exact: true }).click();
  await expect(page).toHaveURL(/status=HIDDEN/);
  await expect(table.getByRole('row').filter({ hasText: filterHiddenName })).toBeVisible();
  await expect(publishedRow).toHaveCount(0);

  // Filter by category and verify reload persistence.
  await page.getByRole('button', { name: 'Xóa bộ lọc', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Xóa bộ lọc', exact: true })).toHaveCount(0);
  await expect(page).toHaveURL(/\/admin\/products$/);
  await page.getByLabel('Danh mục', { exact: true }).selectOption(extraCategoryId);
  await expect(page).toHaveURL(new RegExp(`categoryId=${extraCategoryId}`));
  await expect(table.getByRole('row').filter({ hasText: filterDraftName })).toBeVisible();
  await expect(publishedRow).toHaveCount(0);
  await page.reload();
  await expect(page.getByLabel('Danh mục', { exact: true })).toHaveValue(extraCategoryId);
  await expect(table.getByRole('row').filter({ hasText: filterDraftName })).toBeVisible();

  await page.setViewportSize({ width: 390, height: 844 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
});
