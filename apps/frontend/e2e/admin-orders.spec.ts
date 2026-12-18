import { expect, test, type Page } from '@playwright/test';
import { hash } from 'argon2';
import { randomUUID } from 'node:crypto';
import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import { PrismaService } from '../../backend/dist/modules/prisma/prisma.service.js';
import { readEnvironment } from '../../backend/dist/config/environment.js';

// M4.5.1 admin order list: an order a guest really places through checkout shows up for the admin,
// who can filter and search it; a customer account stays out. Runs only through tools/test-e2e.mjs.

const tag = randomUUID();
const SLUG = `admin-orders-${tag}`;
const NAME = `Áo đơn quản trị ${tag.slice(0, 8)}`;
const SKU = `ADO-${tag.toUpperCase()}`;
const PHONE = '0917000555';
const RECIPIENT = 'Nguyễn Thử Đơn Admin';
const adminEmail = `${tag}-admin@example.test`;
const customerEmail = `${tag}-customer@example.test`;
const password = 'admin-orders-e2e-only-password-123!';

let db: PrismaService;
let categoryId = '';
let productId = '';

function assertOwnedDatabase() {
  const url = new URL(process.env['DATABASE_URL'] ?? '');
  const database = decodeURIComponent(url.pathname.slice(1));
  if (process.env['NODE_ENV'] !== 'test' || !['postgres:', 'postgresql:'].includes(url.protocol)
    || database !== process.env['CLOTHING_TEST_DATABASE'] || !/^clothing_e2e_[0-9a-f]{16}_test$/.test(database)) {
    throw new Error('Admin orders E2E requires the isolated test runner database.');
  }
}

test.beforeAll(async () => {
  assertOwnedDatabase();
  db = new PrismaService(readEnvironment(process.env));
  const passwordHash = await hash(password);
  await db.user.createMany({ data: [
    { email: adminEmail, name: 'Admin đơn thử', role: 'ADMIN', passwordHash, emailVerifiedAt: new Date() },
    { email: customerEmail, name: 'Khách đơn thử', role: 'CUSTOMER', passwordHash, emailVerifiedAt: new Date() },
  ] });
  await db.shopSettings.create({ data: { id: 'default', shippingFeeVnd: 30000, bankDeadlineMinutes: 120 } });
  const category = await db.category.create({ data: { name: 'Danh mục đơn quản trị', slug: `ado-${tag}`, active: true } });
  categoryId = category.id;
  const product = await db.product.create({ data: { name: NAME, slug: SLUG, description: '', categoryId,
    status: 'PUBLISHED', priceFrom: 200000, variants: { create: [
      { sku: SKU, size: 'M', color: 'Đen', price: 200000, active: true, inventory: { create: { onHand: 5, reserved: 0 } } }] } } });
  productId = product.id;
});

test.afterAll(async () => {
  if (!db) return;
  assertOwnedDatabase();
  try {
    const orders = await db.order.findMany({ where: { items: { some: { sku: SKU } } }, select: { id: true } });
    for (const { id } of orders) {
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
    await db.user.deleteMany({ where: { email: { in: [adminEmail, customerEmail] } } });
  } finally { await db.$disconnect(); }
});

/** The province is a searchable picker: typing filters, clicking the option commits the value. */
async function pickProvince(page: Page, name: string) {
  const province = page.getByRole('combobox', { name: 'Tỉnh/thành' });
  await province.fill(name);
  await page.getByRole('option', { name, exact: true }).click();
}

/** The ward is a searchable picker populated once a province is picked. */
async function pickWard(page: Page, name: string) {
  const ward = page.getByRole('combobox', { name: 'Phường/xã/đặc khu' });
  await ward.fill(name);
  await page.getByRole('option', { name, exact: true }).click();
}

async function placeCodOrder(page: Page): Promise<string> {
  await page.goto(`/products/${SLUG}`);
  await page.getByRole('group', { name: 'Chọn màu' }).getByRole('button', { name: 'Đen', exact: true }).click();
  await page.getByRole('group', { name: 'Chọn size' }).getByRole('button', { name: 'M', exact: true }).click();
  await page.getByLabel('Số lượng', { exact: true }).fill('2');
  await page.getByRole('button', { name: 'Thêm vào giỏ' }).click();
  await page.getByRole('button', { name: 'Đóng giỏ hàng' }).click();
  await page.goto('/checkout');
  await expect(page.getByRole('heading', { name: 'Thông tin nhận hàng' })).toBeVisible();
  await page.getByLabel('Họ tên', { exact: true }).fill(RECIPIENT);
  await page.getByLabel('Số điện thoại', { exact: true }).fill(PHONE);
  await pickProvince(page, 'TP. Hồ Chí Minh');
  await pickWard(page, 'Phường Bến Thành');
  await page.getByLabel('Địa chỉ cụ thể', { exact: true }).fill('12 Nguyễn Huệ, Quận 1');
  await page.getByRole('button', { name: 'Đặt hàng COD' }).click();
  await expect(page.getByText(/Đã tạo đơn hàng COD/)).toBeVisible();
  const code = await page.getByText(/^[A-HJ-NP-Z2-9]{12}$/).first().textContent();
  if (!code) throw new Error('The confirmation screen did not show an order code.');
  return code;
}

async function orderNoticeFor(email: string, code: string): Promise<string | null> {
  const directory = path.resolve('../../.local/test-mailbox');
  for (const filename of await readdir(directory).catch(() => [])) {
    if (!filename.endsWith('.json')) continue;
    // The backend may still be writing this file while the test polls: the next poll reads it whole.
    const value: unknown = await readFile(path.join(directory, filename), 'utf8').then((raw) => JSON.parse(raw) as unknown).catch(() => null);
    if (!value || typeof value !== 'object' || !('to' in value) || value.to !== email) continue;
    if ('text' in value && typeof value.text === 'string' && value.text.includes(code)) return value.text;
  }
  return null;
}

async function login(page: Page, email: string) {
  await page.goto('/login');
  await page.getByLabel('Email', { exact: true }).fill(email);
  await page.getByLabel('Mật khẩu', { exact: true }).fill(password);
  await Promise.all([
    page.waitForResponse((answer) => new URL(answer.url()).pathname === '/api/v1/auth/login' && answer.ok()),
    page.getByRole('button', { name: 'Đăng nhập', exact: true }).click(),
  ]);
}

test('a guest order reaches the admin list, which filters and searches it', async ({ page, browser }, info) => {
  test.setTimeout(60000);
  const code = await placeCodOrder(page);

  // M4.10.1.1: the order reaches the shop's mailbox without carrying the customer's details.
  await expect.poll(() => orderNoticeFor(adminEmail, code), { timeout: 10000 }).not.toBeNull();
  const notice = await orderNoticeFor(adminEmail, code);
  expect(notice).toContain('/admin/orders/');
  expect(notice).toMatch(/430\.000/);
  for (const secret of [RECIPIENT, PHONE, 'Nguyễn Huệ']) expect(notice).not.toContain(secret);
  expect(await orderNoticeFor(customerEmail, code)).toBeNull();

  const adminContext = await browser.newContext({ baseURL: info.project.use.baseURL ?? 'http://127.0.0.1:5174',
    extraHTTPHeaders: info.project.use.extraHTTPHeaders ?? {} });
  const admin = await adminContext.newPage();
  try {
    await login(admin, adminEmail);
    await admin.goto('/admin');
    await admin.getByRole('link', { name: 'Đơn hàng', exact: true }).click();
    await expect(admin).toHaveURL(/\/admin\/orders$/);

    const row = admin.getByRole('row', { name: code, exact: true });
    await expect(row).toContainText('Chờ xác nhận');
    await expect(row).toContainText(RECIPIENT);
    await expect(row).toContainText(PHONE);
    await expect(row).toContainText(/430\.000\s*₫/);
    await expect(row).toContainText('2 sản phẩm');
    await expect(row).not.toContainText('Nguyễn Huệ');

    // The status tab filter lives on the URL and survives a reload; an order in another state is filtered out.
    await admin.getByRole('tab', { name: 'Đã hủy', exact: true }).click();
    await expect(admin).toHaveURL(/status=CANCELLED/);
    await expect(admin.getByText('Không có đơn phù hợp bộ lọc.')).toBeVisible();
    await admin.reload();
    await expect(admin.getByRole('tab', { name: 'Đã hủy', exact: true })).toHaveAttribute('aria-selected', 'true');
    await admin.getByRole('tab', { name: 'Chờ xác nhận', exact: true }).click();
    await expect(admin).toHaveURL(/status=PENDING/);
    await expect(row).toBeVisible();
    await admin.reload();
    await expect(admin.getByRole('tab', { name: 'Chờ xác nhận', exact: true })).toHaveAttribute('aria-selected', 'true');
    await expect(row).toBeVisible();
    await admin.getByRole('button', { name: 'Xóa lọc' }).click();
    await expect(row).toBeVisible();

    await admin.getByLabel('Tìm theo mã đơn, SĐT hoặc tên').fill(`+84 ${PHONE.slice(1)}`);
    await admin.keyboard.press('Enter');
    await expect(admin).toHaveURL(/q=/);
    await expect(row).toBeVisible();

    await admin.setViewportSize({ width: 390, height: 844 });
    expect(await admin.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    await admin.screenshot({ path: info.outputPath('admin-orders-mobile.png'), fullPage: true, animations: 'disabled' });

    // M4.5.2: the code opens the full snapshot; a note survives a reload and the way back keeps the search.
    await admin.setViewportSize({ width: 1280, height: 720 });
    await admin.getByRole('link', { name: code, exact: true }).click();
    await expect(admin.getByRole('heading', { name: code, level: 1 })).toBeVisible();
    const recipient = admin.getByRole('region', { name: 'Người nhận' });
    await expect(recipient).toContainText(RECIPIENT);
    await expect(recipient).toContainText('12 Nguyễn Huệ, Quận 1, Phường Bến Thành, TP. Hồ Chí Minh');
    await expect(admin.getByRole('region', { name: 'Sản phẩm' })).toContainText(`${SKU} · M · Đen`);
    await expect(admin.getByRole('region', { name: 'Lịch sử trạng thái' })).toContainText('Khách đặt hàng');

    const note = `Ghi chú thử ${tag.slice(0, 8)}`;
    await admin.getByLabel('Thêm ghi chú').fill(note);
    await admin.getByRole('button', { name: 'Lưu ghi chú' }).click();
    const notes = admin.getByRole('region', { name: 'Ghi chú nội bộ' });
    await expect(notes.getByText(note, { exact: true })).toBeVisible();
    await expect(admin.getByLabel('Thêm ghi chú')).toHaveValue('');
    await admin.reload();
    await expect(notes.getByText(note, { exact: true })).toBeVisible();
    await expect(notes).toContainText('Admin đơn thử');

    // M4.5.3: confirming moves the order on, records who did it, and keeps the same stock on hold.
    const held = await db.inventory.findFirstOrThrow({ where: { variant: { productId } }, select: { onHand: true, reserved: true } });
    await admin.getByRole('button', { name: 'Xác nhận đơn' }).click();
    await admin.getByRole('dialog').getByRole('button', { name: 'Xác nhận', exact: true }).click();
    await expect(admin.getByRole('button', { name: 'Xác nhận đơn' })).toHaveCount(0);
    const history = admin.getByRole('region', { name: 'Lịch sử trạng thái' });
    await expect(history).toContainText('Chờ xác nhận → Đã xác nhận');
    await expect(history).toContainText('Admin đơn thử');
    await admin.reload();
    await expect(history).toContainText('Chờ xác nhận → Đã xác nhận');
    await expect(admin.getByRole('button', { name: 'Xác nhận đơn' })).toHaveCount(0);
    expect(await db.inventory.findFirstOrThrow({ where: { variant: { productId } }, select: { onHand: true, reserved: true } })).toEqual(held);

    await admin.setViewportSize({ width: 390, height: 844 });
    expect(await admin.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    await admin.screenshot({ path: info.outputPath('admin-order-detail-mobile.png'), fullPage: true, animations: 'disabled' });

    await admin.getByRole('link', { name: 'Về danh sách đơn' }).click();
    await expect(admin).toHaveURL(/\/admin\/orders\?.*q=/);
  } finally {
    await adminContext.close();
  }
});

// M4.5.7: the shop cancels an order it can no longer fill; the stock comes back and the customer sees why.
test('an admin cancels an order, which gives the stock back and tells the customer', async ({ page, browser }, info) => {
  test.setTimeout(60000);
  const held = () => db.inventory.findFirstOrThrow({ where: { variant: { productId } }, select: { onHand: true, reserved: true } });
  const before = await held();
  const code = await placeCodOrder(page);
  const orderLink = await page.getByRole('link', { name: 'Xem đơn hàng' }).getAttribute('href');
  if (!orderLink) throw new Error('The confirmation screen did not link to the order.');
  expect(await held()).toEqual({ onHand: before.onHand, reserved: before.reserved + 2 });

  const adminContext = await browser.newContext({ baseURL: info.project.use.baseURL ?? 'http://127.0.0.1:5174',
    extraHTTPHeaders: info.project.use.extraHTTPHeaders ?? {} });
  const admin = await adminContext.newPage();
  try {
    await login(admin, adminEmail);
    await admin.goto(`/admin/orders?q=${code}`);
    await admin.getByRole('link', { name: code, exact: true }).click();

    await admin.getByRole('button', { name: 'Hủy đơn', exact: true }).click();
    const dialog = admin.getByRole('dialog');
    await dialog.getByRole('button', { name: 'Hủy đơn', exact: true }).click();
    await expect(dialog.getByText('Nhập lý do từ 3 đến 500 ký tự.')).toBeVisible();

    await admin.setViewportSize({ width: 390, height: 844 });
    expect(await admin.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    await admin.screenshot({ path: info.outputPath('admin-order-cancel-dialog-mobile.png'), animations: 'disabled' });
    await admin.setViewportSize({ width: 1280, height: 720 });

    const reason = `Hết hàng lỗi ${tag.slice(0, 8)}`;
    await dialog.getByLabel(/Lý do hủy/).fill(reason);
    await dialog.getByRole('button', { name: 'Hủy đơn', exact: true }).click();
    await expect(admin.getByRole('button', { name: 'Hủy đơn', exact: true })).toHaveCount(0);
    await expect(admin.getByText(`Lý do hủy: ${reason}`)).toBeVisible();
    const history = admin.getByRole('region', { name: 'Lịch sử trạng thái' });
    await expect(history).toContainText('Chờ xác nhận → Đã hủy');
    await expect(history).toContainText('Admin đơn thử');
    await admin.reload();
    await expect(admin.getByText(`Lý do hủy: ${reason}`)).toBeVisible();
    await expect(admin.getByRole('button', { name: 'Hủy đơn', exact: true })).toHaveCount(0);
    expect(await held()).toEqual(before);

    await page.goto(orderLink);
    await expect(page.getByText('Đã hủy').first()).toBeVisible();
    await expect(page.getByText(new RegExp(reason))).toBeVisible();
    await expect(page.getByText('Admin đơn thử')).toHaveCount(0);
  } finally {
    await adminContext.close();
  }
});

// M4.5.4: confirm, then pack; packing keeps the stock on hold, and the shop can still cancel before handover.
test('an admin packs a confirmed order and can still cancel it', async ({ page, browser }, info) => {
  test.setTimeout(60000);
  const held = () => db.inventory.findFirstOrThrow({ where: { variant: { productId } }, select: { onHand: true, reserved: true } });
  const before = await held();
  const code = await placeCodOrder(page);
  const orderLink = await page.getByRole('link', { name: 'Xem đơn hàng' }).getAttribute('href');
  if (!orderLink) throw new Error('The confirmation screen did not link to the order.');

  const adminContext = await browser.newContext({ baseURL: info.project.use.baseURL ?? 'http://127.0.0.1:5174',
    extraHTTPHeaders: info.project.use.extraHTTPHeaders ?? {} });
  const admin = await adminContext.newPage();
  try {
    await login(admin, adminEmail);
    await admin.goto(`/admin/orders?q=${code}`);
    await admin.getByRole('link', { name: code, exact: true }).click();
    await expect(admin.getByRole('button', { name: 'Đóng gói', exact: true })).toHaveCount(0);

    await admin.getByRole('button', { name: 'Xác nhận đơn' }).click();
    await admin.getByRole('dialog').getByRole('button', { name: 'Xác nhận', exact: true }).click();
    await admin.getByRole('button', { name: 'Đóng gói', exact: true }).click();
    await admin.getByRole('dialog').getByRole('button', { name: 'Đóng gói', exact: true }).click();

    const history = admin.getByRole('region', { name: 'Lịch sử trạng thái' });
    await expect(history).toContainText('Đã xác nhận → Đang đóng gói');
    await expect(admin.getByRole('button', { name: 'Đóng gói', exact: true })).toHaveCount(0);
    await admin.reload();
    await expect(history).toContainText('Đã xác nhận → Đang đóng gói');
    expect(await held()).toEqual({ onHand: before.onHand, reserved: before.reserved + 2 });

    await page.goto(orderLink);
    await expect(page.getByText('Đang đóng gói').first()).toBeVisible();

    // M4.4.4: the customer can only ask now; asking moves nothing until the shop answers.
    await page.getByRole('button', { name: 'Xin hủy đơn', exact: true }).click();
    const askDialog = page.getByRole('dialog');
    const asked = `Đổi ý ${tag.slice(0, 8)}`;
    await page.setViewportSize({ width: 390, height: 844 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    await page.screenshot({ path: info.outputPath('customer-cancel-request-mobile.png'), animations: 'disabled' });
    await page.setViewportSize({ width: 1280, height: 720 });
    await askDialog.getByLabel(/Lý do xin hủy/).fill(asked);
    await askDialog.getByRole('button', { name: 'Xin hủy đơn', exact: true }).click();
    await expect(page.getByText(/Đã gửi yêu cầu hủy/)).toBeVisible();
    await page.reload();
    await expect(page.getByText(/Đã gửi yêu cầu hủy/)).toBeVisible();
    await expect(page.getByRole('button', { name: 'Xin hủy đơn', exact: true })).toHaveCount(0);
    expect(await held()).toEqual({ onHand: before.onHand, reserved: before.reserved + 2 });

    await admin.reload();
    await expect(admin.getByRole('status', { name: 'Khách xin hủy đơn' })).toContainText(asked);
    await admin.getByRole('link', { name: 'Về danh sách đơn' }).click();
    await expect(admin.getByRole('row', { name: code, exact: true })).toContainText('Khách xin hủy');
    await admin.getByRole('link', { name: code, exact: true }).click();
    await expect(admin.getByRole('status', { name: 'Khách xin hủy đơn' })).toBeVisible();

    await admin.setViewportSize({ width: 390, height: 844 });
    expect(await admin.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    await admin.screenshot({ path: info.outputPath('admin-order-packing-mobile.png'), fullPage: true, animations: 'disabled' });
    await admin.setViewportSize({ width: 1280, height: 720 });

    await admin.getByRole('button', { name: 'Hủy đơn', exact: true }).click();
    const dialog = admin.getByRole('dialog');
    await dialog.getByLabel(/Lý do hủy/).fill('Sản phẩm bị lỗi khi đóng gói');
    await dialog.getByRole('button', { name: 'Hủy đơn', exact: true }).click();
    await expect(history).toContainText('Đang đóng gói → Đã hủy');
    expect(await held()).toEqual(before);
    const closed = await db.cancellationRequest.findFirstOrThrow({ where: { order: { code } }, select: { status: true } });
    expect(closed.status).toBe('APPROVED');
    await expect(admin.getByRole('status', { name: 'Khách xin hủy đơn' })).toHaveCount(0);

    await page.reload();
    await expect(page.getByText('Đã hủy').first()).toBeVisible();
    await expect(page.getByText(/Đã gửi yêu cầu hủy/)).toHaveCount(0);
  } finally {
    await adminContext.close();
  }
});

// M4.5.8: the shop refuses the waiting request without moving the order; the customer reads why,
// asks again, and each ask carries its own shop notice.
test('an admin refuses a cancellation request, the customer reads why and asks again', async ({ page, browser }, info) => {
  test.setTimeout(90000);
  const held = () => db.inventory.findFirstOrThrow({ where: { variant: { productId } }, select: { onHand: true, reserved: true } });
  const before = await held();
  const code = await placeCodOrder(page);
  const orderLink = await page.getByRole('link', { name: 'Xem đơn hàng' }).getAttribute('href');
  if (!orderLink) throw new Error('The confirmation screen did not link to the order.');
  const noticeCount = async () => {
    const directory = path.resolve('../../.local/test-mailbox');
    const files = await readdir(directory).catch(() => [] as string[]);
    let count = 0;
    for (const filename of files) {
      if (!filename.endsWith('.json')) continue;
      const value: unknown = await readFile(path.join(directory, filename), 'utf8').then((raw) => JSON.parse(raw) as unknown).catch(() => null);
      if (value && typeof value === 'object' && 'to' in value && value.to === adminEmail
        && 'text' in value && typeof value.text === 'string' && value.text.includes(code)) count += 1;
    }
    return count;
  };

  const adminContext = await browser.newContext({ baseURL: info.project.use.baseURL ?? 'http://127.0.0.1:5174',
    extraHTTPHeaders: info.project.use.extraHTTPHeaders ?? {} });
  const admin = await adminContext.newPage();
  try {
    await login(admin, adminEmail);
    await admin.goto(`/admin/orders?q=${code}`);
    await admin.getByRole('link', { name: code, exact: true }).click();
    await admin.getByRole('button', { name: 'Xác nhận đơn' }).click();
    await admin.getByRole('dialog').getByRole('button', { name: 'Xác nhận', exact: true }).click();
    await admin.getByRole('button', { name: 'Đóng gói', exact: true }).click();
    await admin.getByRole('dialog').getByRole('button', { name: 'Đóng gói', exact: true }).click();
    await expect(admin.getByRole('region', { name: 'Lịch sử trạng thái' })).toContainText('Đã xác nhận → Đang đóng gói');

    // R1: the customer asks while the order packs.
    await page.goto(orderLink);
    await page.getByRole('button', { name: 'Xin hủy đơn', exact: true }).click();
    const askDialog = page.getByRole('dialog');
    const firstAsk = `Xin hủy lần một ${tag.slice(0, 8)}`;
    await askDialog.getByLabel(/Lý do xin hủy/).fill(firstAsk);
    await askDialog.getByRole('button', { name: 'Xin hủy đơn', exact: true }).click();
    await expect(page.getByText(/Đã gửi yêu cầu hủy/)).toBeVisible();
    // Two mails so far: the new-order notice and this first ask.
    await expect.poll(noticeCount, { timeout: 10000 }).toBe(2);

    // The shop refuses instead of handing over: the order stays packing, goods and money untouched.
    await admin.reload();
    await expect(admin.getByRole('status', { name: 'Khách xin hủy đơn' })).toContainText(firstAsk);
    await admin.getByRole('button', { name: 'Từ chối yêu cầu hủy', exact: true }).click();
    const dialog = admin.getByRole('dialog');
    await dialog.getByRole('button', { name: 'Từ chối yêu cầu hủy', exact: true }).click();
    await expect(dialog.getByText('Nhập lý do từ 3 đến 500 ký tự.')).toBeVisible();
    await admin.setViewportSize({ width: 390, height: 844 });
    expect(await admin.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    await admin.screenshot({ path: info.outputPath('admin-refuse-dialog-mobile.png'), animations: 'disabled' });
    await admin.setViewportSize({ width: 1280, height: 720 });

    const refusal = `Mẫu đặt riêng ${tag.slice(0, 8)}`;
    await dialog.getByLabel(/Lý do từ chối/).fill(refusal);
    await dialog.getByRole('button', { name: 'Từ chối yêu cầu hủy', exact: true }).click();
    await expect(admin.getByText(`Lý do từ chối: ${refusal}`)).toBeVisible();
    const record = admin.getByRole('region', { name: 'Yêu cầu hủy của khách' });
    await expect(record.getByText(/Không đồng ý/)).toBeVisible();
    await expect(record.getByText(/Admin đơn thử/)).toBeVisible();
    await expect(admin.getByRole('status', { name: 'Khách xin hủy đơn' })).toHaveCount(0);
    const history = admin.getByRole('region', { name: 'Lịch sử trạng thái' });
    await expect(history).not.toContainText('Đang đóng gói → Đang đóng gói');
    await admin.reload();
    await expect(admin.getByText(`Lý do từ chối: ${refusal}`)).toBeVisible();
    expect(await held()).toEqual({ onHand: before.onHand, reserved: before.reserved + 2 });
    const [refusedRow] = await db.cancellationRequest.findMany({ where: { order: { code } }, orderBy: { createdAt: 'asc' } });
    expect(refusedRow).toMatchObject({ status: 'REJECTED', decisionReason: refusal });
    expect(refusedRow.decidedById).toBeTruthy();
    const refusedOrder = await db.order.findFirstOrThrow({ where: { code }, select: { status: true, version: true, totalVnd: true } });
    expect({ status: refusedOrder.status, version: refusedOrder.version, totalVnd: Number(refusedOrder.totalVnd) })
      .toEqual({ status: 'PACKING', version: 3, totalVnd: 430000 });
    expect(await noticeCount()).toBe(2); // a refusal mails nobody

    // The customer reads the refusal and may ask again; the new ask replaces it as the current state.
    await page.reload();
    await expect(page.getByText('Shop chưa đồng ý hủy đơn này.')).toBeVisible();
    await expect(page.getByText(refusal)).toBeVisible();
    await page.getByRole('button', { name: 'Xin hủy đơn', exact: true }).click();
    const againDialog = page.getByRole('dialog');
    const secondAsk = `Xin hủy lần hai ${tag.slice(0, 8)}`;
    await page.setViewportSize({ width: 390, height: 844 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    await page.screenshot({ path: info.outputPath('customer-reask-after-refusal-mobile.png'), animations: 'disabled' });
    await page.setViewportSize({ width: 1280, height: 720 });
    await againDialog.getByLabel(/Lý do xin hủy/).fill(secondAsk);
    await againDialog.getByRole('button', { name: 'Xin hủy đơn', exact: true }).click();
    await expect(page.getByText(/Đã gửi yêu cầu hủy/)).toBeVisible();
    await expect(page.getByText('Shop chưa đồng ý hủy đơn này.')).toHaveCount(0);

    // R2 stands alone: its own waiting notice on the admin page and its own mail row.
    await admin.reload();
    await expect(admin.getByRole('status', { name: 'Khách xin hủy đơn' })).toContainText(secondAsk);
    await expect.poll(noticeCount, { timeout: 10000 }).toBe(3);
    const rows = await db.cancellationRequest.findMany({ where: { order: { code } }, orderBy: { createdAt: 'asc' } });
    expect(rows).toHaveLength(2);
    expect(rows[0]).toMatchObject({ status: 'REJECTED', decisionReason: refusal });
    expect(rows[1]).toMatchObject({ status: 'PENDING', reason: secondAsk, decisionReason: null });
    const notices = await db.notificationDelivery.findMany({ where: { order: { code }, event: 'order.cancel-requested.shop' } });
    expect(notices.map((row) => row.occurrenceKey).sort()).toEqual([rows[0]!.id, rows[1]!.id].sort());
    await expect.poll(() => Promise.all(notices.map(async (row) =>
      (await db.notificationDelivery.findUniqueOrThrow({ where: { id: row.id }, select: { status: true } })).status)), { timeout: 10000 })
      .toEqual(['SENT', 'SENT']);

    // The full circle: this time the shop agrees, cancelling through the second request (M4.5.7 path).
    await admin.getByRole('button', { name: 'Hủy đơn', exact: true }).click();
    const cancelDialog = admin.getByRole('dialog');
    await cancelDialog.getByLabel(/Lý do hủy/).fill(`Đồng ý lần hai ${tag.slice(0, 8)}`);
    await cancelDialog.getByRole('button', { name: 'Hủy đơn', exact: true }).click();
    await expect(history).toContainText('Đang đóng gói → Đã hủy');
    expect(await held()).toEqual(before);
    const [approved] = await db.cancellationRequest.findMany({ where: { order: { code }, status: 'APPROVED' } });
    expect(approved).toMatchObject({ id: rows[1]!.id, decisionReason: null });
    expect(approved.decidedById).toBeTruthy();
    await page.reload();
    await expect(page.getByText('Đã hủy').first()).toBeVisible();
  } finally {
    await adminContext.close();
  }
});

// M4.5.5: handing over takes the goods out of stock once, ends the way to cancel and tells the customer the tracking number.
test('an admin hands a packed order over, which takes it out of stock', async ({ page, browser }, info) => {
  test.setTimeout(60000);
  const held = () => db.inventory.findFirstOrThrow({ where: { variant: { productId } }, select: { onHand: true, reserved: true } });
  const before = await held();
  const code = await placeCodOrder(page);
  const orderLink = await page.getByRole('link', { name: 'Xem đơn hàng' }).getAttribute('href');
  if (!orderLink) throw new Error('The confirmation screen did not link to the order.');

  const adminContext = await browser.newContext({ baseURL: info.project.use.baseURL ?? 'http://127.0.0.1:5174',
    extraHTTPHeaders: info.project.use.extraHTTPHeaders ?? {} });
  const admin = await adminContext.newPage();
  try {
    await login(admin, adminEmail);
    await admin.goto(`/admin/orders?q=${code}`);
    await admin.getByRole('link', { name: code, exact: true }).click();
    await admin.getByRole('button', { name: 'Xác nhận đơn' }).click();
    await admin.getByRole('dialog').getByRole('button', { name: 'Xác nhận', exact: true }).click();
    await admin.getByRole('button', { name: 'Đóng gói', exact: true }).click();
    await admin.getByRole('dialog').getByRole('button', { name: 'Đóng gói', exact: true }).click();

    await admin.getByRole('button', { name: 'Bàn giao', exact: true }).click();
    const dialog = admin.getByRole('dialog');
    await dialog.getByRole('button', { name: 'Bàn giao', exact: true }).click();
    await expect(dialog.getByText('Chỉ gồm chữ, số, - _ . (3–100 ký tự).')).toBeVisible();

    await admin.setViewportSize({ width: 390, height: 844 });
    expect(await admin.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    await admin.screenshot({ path: info.outputPath('admin-order-ship-dialog-mobile.png'), animations: 'disabled' });
    await admin.setViewportSize({ width: 1280, height: 720 });

    const tracking = `GHN-${tag.slice(0, 8)}`;
    await dialog.getByLabel(/Mã vận đơn/).fill(tracking);
    await dialog.getByRole('button', { name: 'Bàn giao', exact: true }).click();
    await expect(admin.getByText(`Mã vận đơn: ${tracking}`)).toBeVisible();
    const history = admin.getByRole('region', { name: 'Lịch sử trạng thái' });
    await expect(history).toContainText('Đang đóng gói → Đã bàn giao vận chuyển');
    await expect(history).toContainText('Admin đơn thử');
    await expect(admin.getByRole('button', { name: 'Hủy đơn', exact: true })).toHaveCount(0);
    await admin.reload();
    await expect(admin.getByText(`Mã vận đơn: ${tracking}`)).toBeVisible();
    await expect(admin.getByRole('button', { name: 'Bàn giao', exact: true })).toHaveCount(0);
    expect(await held()).toEqual({ onHand: before.onHand - 2, reserved: before.reserved });

    await page.goto(orderLink);
    await expect(page.getByText('Đã bàn giao vận chuyển').first()).toBeVisible();
    await expect(page.getByText(`Mã vận đơn: ${tracking}`)).toBeVisible();
    await expect(page.getByText('Admin đơn thử')).toHaveCount(0);

    // M4.5.6: the delivery closes the order at the time shown in the field, read as Vietnam time, with no further stock change.
    const shippedStock = await held();
    await admin.getByRole('button', { name: 'Giao thành công', exact: true }).click();
    const deliveryDialog = admin.getByRole('dialog');
    const chosen = await deliveryDialog.getByLabel(/Thời điểm giao/).inputValue();
    await admin.setViewportSize({ width: 390, height: 844 });
    expect(await admin.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    await admin.screenshot({ path: info.outputPath('admin-order-deliver-dialog-mobile.png'), animations: 'disabled' });
    await admin.setViewportSize({ width: 1280, height: 720 });
    await deliveryDialog.getByRole('button', { name: 'Giao thành công', exact: true }).click();
    await expect(admin.getByText(/^Đã giao lúc:/)).toBeVisible();
    await expect(history).toContainText('Đã bàn giao vận chuyển → Đã giao');
    await expect(admin.getByRole('button', { name: 'Giao thành công', exact: true })).toHaveCount(0);
    const saved = await db.order.findUniqueOrThrow({ where: { code }, select: { status: true, deliveredAt: true } });
    expect(saved.status).toBe('DELIVERED');
    expect(saved.deliveredAt?.toISOString()).toBe(new Date(`${chosen}:00+07:00`).toISOString());
    expect(await held()).toEqual(shippedStock);

    await page.reload();
    await expect(page.getByText('Đã giao', { exact: true }).first()).toBeVisible();
    await expect(page.getByText(/^Đã giao lúc:/)).toBeVisible();
  } finally {
    await adminContext.close();
  }
});

test('a customer account cannot open the order list', async ({ page }) => {
  await login(page, customerEmail);
  await page.goto('/admin/orders');
  await expect(page.getByRole('heading', { name: 'Đơn hàng', level: 1 })).toHaveCount(0);
  await expect(page).not.toHaveURL(/\/admin\/orders/);
});
