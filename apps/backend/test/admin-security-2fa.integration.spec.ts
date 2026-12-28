import { createIsolatedTestDatabase } from '../../../tools/test-database.mjs';
import { randomUUID } from 'node:crypto';
import type { Server } from 'node:http';
import { hash } from 'argon2';
import supertest, { type Agent } from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApplication } from '../dist/application.js';
import { readEnvironment } from '../dist/config/environment.js';
import { generateTotpCode } from '../dist/modules/auth/totp.util.js';
import { PrismaService } from '../dist/modules/prisma/prisma.service.js';

const origin = 'http://localhost:5173';
const password = 'security-2fa-test-password-123!';

let app: Awaited<ReturnType<typeof createApplication>>;
let db: PrismaService;
let isolated: Awaited<ReturnType<typeof createIsolatedTestDatabase>> | undefined;
let server: Server;

async function csrf(agent: Agent): Promise<string> {
  const response = await agent.get('/api/v1/auth/csrf').expect(200);
  const token = (response.body as { csrfToken?: unknown }).csrfToken;
  if (typeof token !== 'string') throw new Error('Missing CSRF token');
  return token;
}

async function postWithCsrf(
  agent: Agent,
  path: string,
  body: Record<string, unknown>,
  extraHeaders: Record<string, string> = {},
) {
  const token = await csrf(agent);
  return agent
    .post(path)
    .set('Origin', origin)
    .set('X-CSRF-Token', token)
    .set(extraHeaders)
    .send(body);
}

beforeAll(async () => {
  isolated = await createIsolatedTestDatabase(process.env.DATABASE_URL!, 'admin2fa');
  process.env.DATABASE_URL = isolated.databaseUrl;
  const config = readEnvironment({ ...process.env, APP_ORIGIN: origin, TRUST_PROXY: '1' });
  app = await createApplication(config);
  await app.listen(0, '127.0.0.1');
  db = app.get(PrismaService);
  server = app.getHttpServer() as Server;
});

afterAll(async () => {
  if (app) await app.close();
  if (isolated) await isolated.cleanup();
});

describe('Per-account login lockout (independent of IP)', () => {
  it('locks the account after 5 failed passwords across different IPs, blocks valid password while locked, and unlocks after expiry', async () => {
    const email = `lockout-${randomUUID().slice(0, 8)}@example.test`;
    const passwordHash = await hash(password);
    const user = await db.user.create({
      data: { email, name: 'Lockout User', role: 'CUSTOMER', passwordHash, emailVerifiedAt: new Date() },
    });

    // 5 failed attempts from 5 different client IPs.
    for (let i = 1; i <= 5; i += 1) {
      const agent = supertest.agent(server);
      const res = await postWithCsrf(
        agent,
        '/api/v1/auth/login',
        { email, password: 'wrong-password-123!' },
        { 'X-Forwarded-For': `198.51.100.${i}` },
      );
      expect(res.status).toBe(401);
      expect((res.body as { code?: string }).code).toBe('INVALID_CREDENTIALS');
    }

    const lockedUser = await db.user.findUniqueOrThrow({ where: { id: user.id } });
    expect(lockedUser.failedLoginAttempts).toBe(5);
    expect(lockedUser.lockedUntil).not.toBeNull();
    expect(lockedUser.lockedUntil!.getTime()).toBeGreaterThan(Date.now());

    // Valid password from yet another IP must still be rejected while locked.
    const blockedAgent = supertest.agent(server);
    const blockedRes = await postWithCsrf(
      blockedAgent,
      '/api/v1/auth/login',
      { email, password },
      { 'X-Forwarded-For': '198.51.100.99' },
    );
    expect(blockedRes.status).toBe(401);
    expect((blockedRes.body as { code?: string }).code).toBe('INVALID_CREDENTIALS');

    // Simulate lock expiration; valid login succeeds and resets counters.
    await db.user.update({
      where: { id: user.id },
      data: { lockedUntil: new Date(Date.now() - 1000) },
    });
    const unlockedAgent = supertest.agent(server);
    const okRes = await postWithCsrf(
      unlockedAgent,
      '/api/v1/auth/login',
      { email, password },
      { 'X-Forwarded-For': '198.51.100.100' },
    );
    expect(okRes.status).toBe(200);
    expect((okRes.body as { email?: string }).email).toBe(email);

    const resetUser = await db.user.findUniqueOrThrow({ where: { id: user.id } });
    expect(resetUser.failedLoginAttempts).toBe(0);
    expect(resetUser.lockedUntil).toBeNull();
  });
});

describe('Admin 2FA TOTP full lifecycle', () => {
  it('supports setup, enable, two-step login, replay protection, backup codes, and disable', async () => {
    const email = `admin-2fa-${randomUUID().slice(0, 8)}@example.test`;
    const passwordHash = await hash(password);
    const adminUser = await db.user.create({
      data: { email, name: 'Admin 2FA', role: 'ADMIN', passwordHash, emailVerifiedAt: new Date() },
    });

    const agent = supertest.agent(server);

    // 1. Initial 1-step login works when 2FA is disabled.
    const initialLogin = await postWithCsrf(
      agent,
      '/api/v1/auth/login',
      { email, password },
      { 'X-Forwarded-For': '203.0.113.1' },
    );
    expect(initialLogin.status).toBe(200);

    // 2. Status is initially disabled.
    const initialStatus = await agent.get('/api/v1/admin/security/totp').expect(200);
    expect(initialStatus.body).toEqual({
      enabled: false,
      enabledAt: null,
      backupCodesRemaining: 0,
    });

    // 3. Setup returns secret and otpauth URI; secret is stored encrypted in DB.
    const setupRes = await postWithCsrf(agent, '/api/v1/admin/security/totp/setup', {});
    expect(setupRes.status).toBe(200);
    const setup = setupRes.body as { secret: string; otpauthUri: string; issuer: string; accountName: string };
    expect(setup.secret).toMatch(/^[A-Z2-7]{32}$/);
    expect(setup.otpauthUri).toContain(`secret=${setup.secret}`);
    expect(setup.issuer).toBe('ADECY');
    expect(setup.accountName).toBe(email);

    const afterSetup = await db.user.findUniqueOrThrow({ where: { id: adminUser.id } });
    expect(afterSetup.totpPendingSecretEncrypted).toMatch(/^v1:/);
    expect(afterSetup.totpPendingSecretEncrypted).not.toContain(setup.secret);

    // 4. Enable with real generated TOTP returns 8 backup codes.
    const enableCode = generateTotpCode(setup.secret);
    const enableRes = await postWithCsrf(agent, '/api/v1/admin/security/totp/enable', { code: enableCode });
    expect(enableRes.status).toBe(200);
    const enabled = enableRes.body as { enabled: boolean; enabledAt: string; backupCodes: string[] };
    expect(enabled.enabled).toBe(true);
    expect(typeof enabled.enabledAt).toBe('string');
    expect(enabled.backupCodes).toHaveLength(8);
    const [backupCode1, backupCode2] = enabled.backupCodes;

    // 5. Logout.
    const logout1 = await postWithCsrf(agent, '/api/v1/auth/logout', {});
    expect(logout1.status).toBe(204);

    // 6. Login now returns { requiresTotp: true } and does NOT grant /admin/dashboard.
    const step1 = await postWithCsrf(
      agent,
      '/api/v1/auth/login',
      { email, password },
      { 'X-Forwarded-For': '203.0.113.2' },
    );
    expect(step1.status).toBe(200);
    expect(step1.body).toEqual({ requiresTotp: true });
    await agent.get('/api/v1/admin/dashboard').expect(401);
    await agent.get('/api/v1/me').expect(401);

    // 7. Replaying the exact same TOTP step used during enable fails.
    const replayEnableRes = await postWithCsrf(
      agent,
      '/api/v1/auth/login/totp',
      { code: enableCode },
      { 'X-Forwarded-For': '203.0.113.2' },
    );
    expect(replayEnableRes.status).toBe(401);
    expect((replayEnableRes.body as { code?: string }).code).toBe('INVALID_TOTP_CODE');

    // 8. Login with a valid next-step TOTP succeeds and grants /admin/dashboard.
    const nextStepMs = Date.now() + 30_000;
    const nextCode = generateTotpCode(setup.secret, nextStepMs);
    const step2 = await postWithCsrf(
      agent,
      '/api/v1/auth/login/totp',
      { code: nextCode },
      { 'X-Forwarded-For': '203.0.113.2' },
    );
    expect(step2.status).toBe(200);
    expect((step2.body as { email?: string }).email).toBe(email);
    await agent.get('/api/v1/admin/dashboard').expect(200);

    // 9. Logout and verify backup code works once and fails on reuse.
    expect((await postWithCsrf(agent, '/api/v1/auth/logout', {})).status).toBe(204);
    expect((await postWithCsrf(
      agent,
      '/api/v1/auth/login',
      { email, password },
      { 'X-Forwarded-For': '203.0.113.3' },
    )).status).toBe(200);
    expect((await postWithCsrf(
      agent,
      '/api/v1/auth/login/totp',
      { code: backupCode1! },
      { 'X-Forwarded-For': '203.0.113.3' },
    )).status).toBe(200);
    const statusAfterBackup = await agent.get('/api/v1/admin/security/totp').expect(200);
    expect((statusAfterBackup.body as { backupCodesRemaining: number }).backupCodesRemaining).toBe(7);

    // Reusing backupCode1 must fail.
    expect((await postWithCsrf(agent, '/api/v1/auth/logout', {})).status).toBe(204);
    expect((await postWithCsrf(
      agent,
      '/api/v1/auth/login',
      { email, password },
      { 'X-Forwarded-For': '203.0.113.4' },
    )).status).toBe(200);
    const reuseBackupRes = await postWithCsrf(
      agent,
      '/api/v1/auth/login/totp',
      { code: backupCode1! },
      { 'X-Forwarded-For': '203.0.113.4' },
    );
    expect(reuseBackupRes.status).toBe(401);
    expect((reuseBackupRes.body as { code?: string }).code).toBe('INVALID_TOTP_CODE');

    // Finish login with backupCode2 so we can test disable.
    expect((await postWithCsrf(
      agent,
      '/api/v1/auth/login/totp',
      { code: backupCode2! },
      { 'X-Forwarded-For': '203.0.113.4' },
    )).status).toBe(200);

    // 10. Disable with password + valid code (backup code 3) succeeds.
    const backupCode3 = enabled.backupCodes[2]!;
    const wrongPassDisable = await postWithCsrf(agent, '/api/v1/admin/security/totp/disable', {
      password: 'wrong-password-123!',
      code: backupCode3,
    });
    expect(wrongPassDisable.status).toBe(401);

    const disableRes = await postWithCsrf(agent, '/api/v1/admin/security/totp/disable', {
      password,
      code: backupCode3,
    });
    expect(disableRes.status).toBe(200);
    expect(disableRes.body).toEqual({
      enabled: false,
      enabledAt: null,
      backupCodesRemaining: 0,
    });

    // 11. After disabling, normal 1-step login works again.
    expect((await postWithCsrf(agent, '/api/v1/auth/logout', {})).status).toBe(204);
    const normalLogin = await postWithCsrf(
      agent,
      '/api/v1/auth/login',
      { email, password },
      { 'X-Forwarded-For': '203.0.113.5' },
    );
    expect(normalLogin.status).toBe(200);
    expect((normalLogin.body as { email?: string }).email).toBe(email);
    await agent.get('/api/v1/admin/dashboard').expect(200);
  });
});
