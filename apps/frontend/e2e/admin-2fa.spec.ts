import { expect, test } from '@playwright/test';
import { hash } from 'argon2';
import { randomUUID } from 'node:crypto';
import { PrismaService } from '../../backend/dist/modules/prisma/prisma.service.js';
import { readEnvironment } from '../../backend/dist/config/environment.js';
import { generateTotpCode } from '../../backend/dist/modules/auth/totp.util.js';

const tag = randomUUID();
const adminEmail = `${tag}-2fa-admin@example.test`;
const password = 'admin-2fa-e2e-password-123!';

let db: PrismaService;

function assertOwnedDatabase() {
  const url = new URL(process.env['DATABASE_URL'] ?? '');
  const database = decodeURIComponent(url.pathname.slice(1));
  if (
    process.env['NODE_ENV'] !== 'test'
    || !['postgres:', 'postgresql:'].includes(url.protocol)
    || database !== process.env['CLOTHING_TEST_DATABASE']
    || !/^clothing_e2e_[0-9a-f]{16}_test$/.test(database)
  ) {
    throw new Error('Admin 2FA E2E requires the isolated test runner database.');
  }
}

test.beforeAll(async () => {
  assertOwnedDatabase();
  db = new PrismaService(readEnvironment(process.env));
  const passwordHash = await hash(password);
  await db.user.create({
    data: { email: adminEmail, name: 'Admin 2FA E2E', role: 'ADMIN', passwordHash, emailVerifiedAt: new Date() },
  });
});

test.afterAll(async () => {
  if (!db) return;
  assertOwnedDatabase();
  try {
    await db.user.deleteMany({ where: { email: adminEmail } });
  } finally {
    await db.$disconnect();
  }
});

test('admin enables 2FA in settings, logs in with TOTP challenge, and disables 2FA', async ({ page }) => {
  // 1. Login without 2FA
  await page.goto('/login');
  await page.getByLabel('Email').fill(adminEmail);
  await page.getByLabel('Mật khẩu').fill(password);
  await page.getByRole('button', { name: 'Đăng nhập' }).click();
  await expect(page).toHaveURL(/\/admin/);

  // 2. Navigate to Settings and enable 2FA
  await page.goto('/admin/settings');
  await expect(page.getByRole('heading', { name: 'Xác thực 2 bước (2FA)' })).toBeVisible();
  await page.getByRole('button', { name: 'Bật xác thực 2 bước (2FA)' }).click();

  const secretElement = page.locator('code').first();
  await expect(secretElement).toBeVisible();
  const secret = (await secretElement.textContent())?.trim() ?? '';
  expect(secret).toMatch(/^[A-Z2-7]{16,}$/);

  const enableCode = generateTotpCode(secret);
  await page.getByLabel('Mã xác thực 6 số').fill(enableCode);
  await page.getByRole('button', { name: 'Xác nhận bật 2FA' }).click();

  // 3. Backup codes displayed once
  await expect(page.getByText(/Lưu lại các mã dự phòng này ngay bây giờ/)).toBeVisible();
  const firstBackupCode = (await page.locator('code').first().textContent())?.trim() ?? '';
  expect(firstBackupCode).toMatch(/^[A-Z0-9]{4}-[A-Z0-9]{4}$/);
  await page.getByRole('button', { name: 'Tôi đã lưu mã dự phòng' }).click();

  // 4. Logout
  await page.getByRole('button', { name: 'Đăng xuất' }).click();
  await expect(page).toHaveURL(/\/login/);

  // 5. Login again — requires 2FA step
  await page.getByLabel('Email').fill(adminEmail);
  await page.getByLabel('Mật khẩu').fill(password);
  await page.getByRole('button', { name: 'Đăng nhập' }).click();

  await expect(page.getByRole('heading', { name: 'Xác thực 2 bước' })).toBeVisible();
  await page.getByLabel('Mã xác thực').fill(firstBackupCode);
  await page.getByRole('button', { name: 'Xác nhận đăng nhập' }).click();
  await expect(page).toHaveURL(/\/admin/);

  // 6. Disable 2FA using password + backup code #1 (generate a fresh code for next step or use second backup code)
  await page.goto('/admin/settings');
  await expect(page.getByText('Còn 7 mã dự phòng')).toBeVisible();
  await page.getByRole('button', { name: 'Tắt xác thực 2 bước' }).click();
  await page.getByLabel('Mật khẩu hiện tại').fill(password);
  // Advance 30s if needed or compute code for next step (+30s is within ±1 window!)
  const disableCode = generateTotpCode(secret, Date.now() + 30_000);
  await page.getByLabel('Mã xác thực 6 số hoặc mã dự phòng').fill(disableCode);
  await page.getByRole('button', { name: 'Xác nhận tắt 2FA' }).click();
  await expect(page.getByText('Chưa bật')).toBeVisible();
});
