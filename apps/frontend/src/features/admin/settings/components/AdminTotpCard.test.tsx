import { ThemeProvider } from '@mui/material/styles';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ApiError } from '../../../../shared/api/client';
import { adminTheme } from '../../../../theme/adminTheme';
import { adminSecurityApi } from '../api/admin-security.api';
import { AdminTotpCard } from './AdminTotpCard';

afterEach(() => vi.restoreAllMocks());

function renderCard() {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <ThemeProvider theme={adminTheme}>
      <QueryClientProvider client={queryClient}>
        <AdminTotpCard />
      </QueryClientProvider>
    </ThemeProvider>,
  );
  return queryClient;
}

describe('AdminTotpCard', () => {
  it('shows disabled state and completes setup -> enable -> backup codes flow', async () => {
    const statusSpy = vi.spyOn(adminSecurityApi, 'status')
      .mockResolvedValueOnce({ enabled: false, enabledAt: null, backupCodesRemaining: 0 })
      .mockResolvedValueOnce({ enabled: true, enabledAt: '2026-12-19T10:00:00.000Z', backupCodesRemaining: 8 });

    const setupSpy = vi.spyOn(adminSecurityApi, 'setup').mockResolvedValue({
      secret: 'JBSWY3DPEHPK3PXP',
      otpauthUri: 'otpauth://totp/ADECY:admin@example.com?secret=JBSWY3DPEHPK3PXP&issuer=ADECY',
      issuer: 'ADECY',
      accountName: 'admin@example.com',
    });

    const backupCodes = [
      'AAAA-1111', 'BBBB-2222', 'CCCC-3333', 'DDDD-4444',
      'EEEE-5555', 'FFFF-6666', 'GGGG-7777', 'HHHH-8888',
    ];
    const enableSpy = vi.spyOn(adminSecurityApi, 'enable').mockResolvedValue({
      enabled: true,
      enabledAt: '2026-12-19T10:00:00.000Z',
      backupCodes,
    });

    renderCard();

    await screen.findByText('Chưa bật');
    await userEvent.click(screen.getByRole('button', { name: 'Bật xác thực 2 bước (2FA)' }));

    expect(setupSpy).toHaveBeenCalledTimes(1);
    await screen.findByText('JBSWY3DPEHPK3PXP');
    expect(screen.getByText(/otpauth:\/\/totp\/ADECY:admin@example\.com/)).toBeInTheDocument();

    await userEvent.type(screen.getByLabelText('Mã xác thực 6 số'), ' 654321 ');
    await userEvent.click(screen.getByRole('button', { name: 'Xác nhận bật 2FA' }));

    expect(enableSpy).toHaveBeenCalledWith('654321');
    await screen.findByText(/Lưu lại các mã dự phòng này ngay bây giờ/);
    for (const code of backupCodes) {
      expect(screen.getByText(code)).toBeInTheDocument();
    }

    await userEvent.click(screen.getByRole('button', { name: 'Tôi đã lưu mã dự phòng' }));
    await screen.findByText('Đã bật xác thực 2 bước cho tài khoản quản trị.');
    await screen.findByText('Đang bật');
    expect(screen.getByText('Còn 8 mã dự phòng')).toBeInTheDocument();
    expect(statusSpy).toHaveBeenCalledTimes(2);
  });

  it('shows enabled status and disables 2FA through the confirmation dialog', async () => {
    vi.spyOn(adminSecurityApi, 'status')
      .mockResolvedValueOnce({ enabled: true, enabledAt: '2026-12-19T10:00:00.000Z', backupCodesRemaining: 6 })
      .mockResolvedValueOnce({ enabled: false, enabledAt: null, backupCodesRemaining: 0 });

    const disableSpy = vi.spyOn(adminSecurityApi, 'disable').mockResolvedValue({
      enabled: false,
      enabledAt: null,
      backupCodesRemaining: 0,
    });

    renderCard();

    await screen.findByText('Đang bật');
    expect(screen.getByText('Còn 6 mã dự phòng')).toBeInTheDocument();

    await userEvent.click(screen.getByRole('button', { name: 'Tắt xác thực 2 bước' }));
    await screen.findByRole('dialog', { name: 'Tắt xác thực 2 bước' });

    await userEvent.type(screen.getByLabelText('Mật khẩu hiện tại'), 'admin-secret-pass');
    await userEvent.type(screen.getByLabelText('Mã xác thực 6 số hoặc mã dự phòng'), '123456');
    await userEvent.click(screen.getByRole('button', { name: 'Xác nhận tắt 2FA' }));

    expect(disableSpy).toHaveBeenCalledWith('admin-secret-pass', '123456');
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    await screen.findByText('Đã tắt xác thực 2 bước cho tài khoản quản trị.');
    await screen.findByText('Chưa bật');
  });

  it('shows error state and retries loading status', async () => {
    const statusSpy = vi.spyOn(adminSecurityApi, 'status')
      .mockRejectedValueOnce(new ApiError('NETWORK_ERROR', 'Không tải được trạng thái 2FA.', 0))
      .mockResolvedValueOnce({ enabled: false, enabledAt: null, backupCodesRemaining: 0 });

    renderCard();

    await screen.findByText('Không tải được trạng thái 2FA.');
    await userEvent.click(screen.getByRole('button', { name: 'Tải lại trạng thái 2FA' }));

    await screen.findByText('Chưa bật');
    expect(statusSpy).toHaveBeenCalledTimes(2);
  });
});
