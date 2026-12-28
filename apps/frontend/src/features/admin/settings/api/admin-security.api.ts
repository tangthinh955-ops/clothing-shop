import { request } from '../../../../shared/api/client';

export interface AdminTotpStatus {
  enabled: boolean;
  enabledAt: string | null;
  backupCodesRemaining: number;
}

export interface AdminTotpSetup {
  secret: string;
  otpauthUri: string;
  issuer: string;
  accountName: string;
}

export interface AdminTotpEnableResult {
  enabled: true;
  enabledAt: string;
  backupCodes: string[];
}

export const adminTotpKey = ['admin', 'security', 'totp'] as const;

export const adminSecurityApi = {
  status: () => request<AdminTotpStatus>('/admin/security/totp'),
  setup: () => request<AdminTotpSetup>('/admin/security/totp/setup', { method: 'POST' }),
  enable: (code: string) => request<AdminTotpEnableResult>('/admin/security/totp/enable', { method: 'POST', body: { code } }),
  disable: (password: string, code: string) =>
    request<AdminTotpStatus>('/admin/security/totp/disable', { method: 'POST', body: { password, code } }),
};
