import { BadRequestException, Inject, Injectable, UnauthorizedException } from '@nestjs/common';
import argon2 from 'argon2';
import { timingSafeEqual } from 'node:crypto';
import { APP_CONFIG, type AppConfig } from '../../config/environment.js';
import type { Prisma } from '../../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { recordFailedLoginAttempt } from './auth.service.js';
import { identitySelect, type UserIdentity } from './identity.js';
import {
  buildOtpAuthUri,
  decryptTotpSecret,
  encryptTotpSecret,
  generateBackupCodes,
  generateTotpSecret,
  hashBackupCode,
  verifyTotpCode,
} from './totp.util.js';

export interface TotpStatusResponse {
  enabled: boolean;
  enabledAt: string | null;
  backupCodesRemaining: number;
}

export interface TotpSetupResponse {
  secret: string;
  otpauthUri: string;
  issuer: string;
  accountName: string;
}

export interface TotpEnableResponse {
  enabled: true;
  enabledAt: string;
  backupCodes: string[];
}

export type TotpLoginResult =
  | { ok: true; user: UserIdentity }
  | { ok: false; locked: boolean };

interface SecondFactorUser {
  id: string;
  totpSecretEncrypted: string;
  totpLastUsedStep: number | null;
  totpBackupCodeHashes: string[];
}

const DEFAULT_ISSUER = 'ADECY';

function findMatchingBackupCodeIndex(hashes: string[], candidateHash: string): number {
  const candidateBuf = Buffer.from(candidateHash, 'utf8');
  let foundIndex = -1;
  for (let i = 0; i < hashes.length; i += 1) {
    const storedBuf = Buffer.from(hashes[i]!, 'utf8');
    if (storedBuf.length === candidateBuf.length && timingSafeEqual(storedBuf, candidateBuf)) {
      if (foundIndex === -1) foundIndex = i;
    }
  }
  return foundIndex;
}

@Injectable()
export class AdminSecurityService {
  constructor(
    @Inject(PrismaService) private readonly db: PrismaService,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
  ) {}

  async getStatus(userId: string): Promise<TotpStatusResponse> {
    const user = await this.db.user.findUnique({
      where: { id: userId },
      select: { totpEnabledAt: true, totpBackupCodeHashes: true },
    });
    if (!user) throw new UnauthorizedException({ code: 'AUTH_REQUIRED', message: 'Vui lòng đăng nhập để tiếp tục.' });
    return {
      enabled: user.totpEnabledAt !== null,
      enabledAt: user.totpEnabledAt ? user.totpEnabledAt.toISOString() : null,
      backupCodesRemaining: user.totpEnabledAt ? user.totpBackupCodeHashes.length : 0,
    };
  }

  async setupTotp(userId: string): Promise<TotpSetupResponse> {
    const user = await this.db.user.findUnique({
      where: { id: userId },
      select: { id: true, email: true, role: true, disabledAt: true },
    });
    if (!user || user.disabledAt || user.role !== 'ADMIN') {
      throw new UnauthorizedException({ code: 'AUTH_REQUIRED', message: 'Vui lòng đăng nhập để tiếp tục.' });
    }
    const secret = generateTotpSecret();
    const encrypted = encryptTotpSecret(secret, this.config.sessionSecret);
    await this.db.user.update({
      where: { id: user.id },
      data: { totpPendingSecretEncrypted: encrypted },
    });
    return {
      secret,
      otpauthUri: buildOtpAuthUri(user.email, secret, DEFAULT_ISSUER),
      issuer: DEFAULT_ISSUER,
      accountName: user.email,
    };
  }

  async enableTotp(userId: string, code: string): Promise<TotpEnableResponse> {
    const user = await this.db.user.findUnique({
      where: { id: userId },
      select: { id: true, role: true, disabledAt: true, totpPendingSecretEncrypted: true },
    });
    if (!user || user.disabledAt || user.role !== 'ADMIN') {
      throw new UnauthorizedException({ code: 'AUTH_REQUIRED', message: 'Vui lòng đăng nhập để tiếp tục.' });
    }
    if (!user.totpPendingSecretEncrypted) {
      throw new BadRequestException({
        code: 'TOTP_SETUP_REQUIRED',
        message: 'Vui lòng khởi tạo mã QR trước khi bật xác thực 2 bước.',
      });
    }
    const secret = decryptTotpSecret(user.totpPendingSecretEncrypted, this.config.sessionSecret);
    const verification = verifyTotpCode(secret, code, null);
    if (!verification.valid) {
      throw new BadRequestException({
        code: 'INVALID_TOTP_CODE',
        message: 'Mã xác thực 6 số chưa đúng. Vui lòng thử lại.',
      });
    }
    const { plain, hashes } = generateBackupCodes(8);
    const now = new Date();
    const updated = await this.db.user.updateMany({
      where: { id: user.id, totpPendingSecretEncrypted: user.totpPendingSecretEncrypted },
      data: {
        totpSecretEncrypted: user.totpPendingSecretEncrypted,
        totpPendingSecretEncrypted: null,
        totpEnabledAt: now,
        totpLastUsedStep: verification.step,
        totpBackupCodeHashes: hashes,
      },
    });
    if (updated.count !== 1) {
      throw new BadRequestException({
        code: 'TOTP_SETUP_CHANGED',
        message: 'Cấu hình xác thực 2 bước đã thay đổi. Vui lòng thử lại.',
      });
    }
    return {
      enabled: true,
      enabledAt: now.toISOString(),
      backupCodes: plain,
    };
  }

  async verifyLoginTotp(userId: string, code: string): Promise<TotpLoginResult> {
    const now = new Date();
    return this.db.$transaction(async (tx) => {
      const user = await tx.user.findUnique({
        where: { id: userId },
        select: {
          ...identitySelect,
          lockedUntil: true,
          totpEnabledAt: true,
          totpSecretEncrypted: true,
          totpLastUsedStep: true,
          totpBackupCodeHashes: true,
        },
      });
      if (!user || user.disabledAt || user.role !== 'ADMIN' || !user.totpEnabledAt || !user.totpSecretEncrypted) {
        return { ok: false, locked: true };
      }
      if (user.lockedUntil && user.lockedUntil > now) {
        return { ok: false, locked: true };
      }
      const valid = await this.consumeSecondFactor(tx, {
        id: user.id,
        totpSecretEncrypted: user.totpSecretEncrypted,
        totpLastUsedStep: user.totpLastUsedStep,
        totpBackupCodeHashes: user.totpBackupCodeHashes,
      }, code, now);
      if (!valid) {
        const locked = await recordFailedLoginAttempt(tx, user.id, now);
        return { ok: false, locked };
      }
      await tx.user.update({
        where: { id: user.id },
        data: { failedLoginAttempts: 0, lockedUntil: null },
      });
      return { ok: true, user };
    });
  }

  async disableTotp(userId: string, password: string, code: string): Promise<TotpStatusResponse> {
    const user = await this.db.user.findUnique({
      where: { id: userId },
      select: {
        id: true,
        role: true,
        disabledAt: true,
        passwordHash: true,
        totpEnabledAt: true,
      },
    });
    if (!user || user.disabledAt || user.role !== 'ADMIN') {
      throw new UnauthorizedException({ code: 'AUTH_REQUIRED', message: 'Vui lòng đăng nhập để tiếp tục.' });
    }
    const passwordOk = await argon2.verify(user.passwordHash, password);
    if (!passwordOk) {
      throw new UnauthorizedException({ code: 'INVALID_CREDENTIALS', message: 'Mật khẩu hiện tại chưa đúng.' });
    }
    if (!user.totpEnabledAt) {
      throw new BadRequestException({ code: 'TOTP_NOT_ENABLED', message: 'Xác thực 2 bước hiện chưa được bật.' });
    }
    const now = new Date();
    const disabled = await this.db.$transaction(async (tx) => {
      const current = await tx.user.findUnique({
        where: { id: user.id },
        select: {
          id: true,
          totpEnabledAt: true,
          totpSecretEncrypted: true,
          totpLastUsedStep: true,
          totpBackupCodeHashes: true,
        },
      });
      if (!current || !current.totpEnabledAt || !current.totpSecretEncrypted) {
        return false;
      }
      const valid = await this.consumeSecondFactor(tx, {
        id: current.id,
        totpSecretEncrypted: current.totpSecretEncrypted,
        totpLastUsedStep: current.totpLastUsedStep,
        totpBackupCodeHashes: current.totpBackupCodeHashes,
      }, code, now);
      if (!valid) return false;
      await tx.user.update({
        where: { id: current.id },
        data: {
          totpSecretEncrypted: null,
          totpPendingSecretEncrypted: null,
          totpEnabledAt: null,
          totpLastUsedStep: null,
          totpBackupCodeHashes: [],
        },
      });
      return true;
    });
    if (!disabled) {
      throw new UnauthorizedException({
        code: 'INVALID_TOTP_CODE',
        message: 'Mã xác thực 2 bước không đúng hoặc đã được sử dụng.',
      });
    }
    return { enabled: false, enabledAt: null, backupCodesRemaining: 0 };
  }

  private async consumeSecondFactor(
    tx: Prisma.TransactionClient,
    user: SecondFactorUser,
    rawCode: string,
    now: Date,
  ): Promise<boolean> {
    const compact = rawCode.replace(/\s+/g, '');
    if (/^\d{6}$/.test(compact)) {
      const secret = decryptTotpSecret(user.totpSecretEncrypted, this.config.sessionSecret);
      const verification = verifyTotpCode(secret, compact, user.totpLastUsedStep, now.getTime());
      if (!verification.valid) return false;
      const changed = await tx.user.updateMany({
        where: {
          id: user.id,
          OR: [
            { totpLastUsedStep: null },
            { totpLastUsedStep: { lt: verification.step } },
          ],
        },
        data: { totpLastUsedStep: verification.step },
      });
      return changed.count === 1;
    }

    if (user.totpBackupCodeHashes.length === 0) return false;
    const candidateHash = hashBackupCode(rawCode);
    const matchIndex = findMatchingBackupCodeIndex(user.totpBackupCodeHashes, candidateHash);
    if (matchIndex === -1) return false;
    const remaining = user.totpBackupCodeHashes.filter((_, index) => index !== matchIndex);
    const changed = await tx.user.updateMany({
      where: {
        id: user.id,
        totpBackupCodeHashes: { equals: user.totpBackupCodeHashes },
      },
      data: { totpBackupCodeHashes: remaining },
    });
    return changed.count === 1;
  }
}
