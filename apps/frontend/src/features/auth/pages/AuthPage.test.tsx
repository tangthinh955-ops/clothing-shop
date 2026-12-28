import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useNavigate } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ApiError } from '../../../shared/api/client';
import { authApi, type User } from '../api/auth.api';
import { currentUserKey } from '../hooks/useCurrentUser';
import { AuthPage } from './AuthPage';

afterEach(() => vi.restoreAllMocks());

function NextResetLink() {
  const navigate = useNavigate();
  return <button onClick={() => { void navigate('/reset-password#token=new-reset-token'); }}>Mở liên kết reset mới</button>;
}

it('shows a fresh password form for a new reset link after an earlier success', async () => {
  const reset = vi.spyOn(authApi, 'reset').mockResolvedValue({ message: 'Mật khẩu đã được cập nhật.' });
  render(<QueryClientProvider client={new QueryClient()}><MemoryRouter initialEntries={['/reset-password#token=old-reset-token']}>
    <NextResetLink /><AuthPage mode="reset" />
  </MemoryRouter></QueryClientProvider>);
  fireEvent.change(screen.getByLabelText('Mật khẩu mới'), { target: { value: 'first-password-123!' } });
  fireEvent.click(screen.getByRole('button', { name: 'Lưu mật khẩu mới' }));
  await screen.findByText('Mật khẩu đã được cập nhật.');
  fireEvent.click(screen.getByRole('button', { name: 'Mở liên kết reset mới' }));
  const input = await screen.findByLabelText('Mật khẩu mới');
  expect(input).toHaveValue('');
  fireEvent.change(input, { target: { value: 'second-password-123!' } });
  fireEvent.click(screen.getByRole('button', { name: 'Lưu mật khẩu mới' }));
  await waitFor(() => expect(reset).toHaveBeenLastCalledWith('new-reset-token', 'second-password-123!'));
});

describe('admin 2FA TOTP login step', () => {
  const adminUser: User = {
    id: 'admin-1',
    email: 'admin@example.com',
    name: 'Quản trị viên',
    role: 'ADMIN',
    emailVerified: true,
  };

  function renderLoginPage(queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } })) {
    vi.spyOn(authApi, 'me').mockResolvedValue(null);
    render(
      <QueryClientProvider client={queryClient}>
        <MemoryRouter initialEntries={['/login']}>
          <Routes>
            <Route path="/login" element={<AuthPage mode="login" />} />
            <Route path="/admin" element={<div>Trang quản trị</div>} />
            <Route path="/account" element={<div>Trang tài khoản</div>} />
          </Routes>
        </MemoryRouter>
      </QueryClientProvider>,
    );
    return queryClient;
  }

  it('transitions to TOTP step on requiresTotp and navigates to /admin after verification', async () => {
    const queryClient = renderLoginPage();
    vi.spyOn(authApi, 'login').mockResolvedValue({ requiresTotp: true });
    const verifySpy = vi.spyOn(authApi, 'verifyTotpLogin').mockResolvedValue(adminUser);

    fireEvent.change(await screen.findByLabelText('Email'), { target: { value: 'admin@example.com' } });
    fireEvent.change(screen.getByLabelText('Mật khẩu'), { target: { value: 'correct-horse-battery' } });
    fireEvent.click(screen.getByRole('button', { name: 'Đăng nhập' }));

    await screen.findByRole('heading', { name: 'Xác thực 2 bước' });
    expect(queryClient.getQueryData(currentUserKey)).toBeNull();
    expect(screen.queryByText('Trang quản trị')).not.toBeInTheDocument();

    const codeInput = screen.getByLabelText('Mã xác thực');
    fireEvent.change(codeInput, { target: { value: ' 123456 ' } });
    fireEvent.click(screen.getByRole('button', { name: 'Xác nhận đăng nhập' }));

    await screen.findByText('Trang quản trị');
    expect(verifySpy).toHaveBeenCalledWith('123456');
    expect(queryClient.getQueryData(currentUserKey)).toEqual(adminUser);
  });

  it('validates non-empty code, shows API errors, and allows returning to login', async () => {
    renderLoginPage();
    vi.spyOn(authApi, 'login').mockResolvedValue({ requiresTotp: true });
    const verifySpy = vi.spyOn(authApi, 'verifyTotpLogin')
      .mockRejectedValueOnce(new ApiError('INVALID_TOTP', 'Mã xác thực không hợp lệ.', 401))
      .mockRejectedValueOnce(new ApiError('TOTP_SESSION_EXPIRED', 'Phiên xác thực đã hết hạn.', 401));

    fireEvent.change(await screen.findByLabelText('Email'), { target: { value: 'admin@example.com' } });
    fireEvent.change(screen.getByLabelText('Mật khẩu'), { target: { value: 'correct-horse-battery' } });
    fireEvent.click(screen.getByRole('button', { name: 'Đăng nhập' }));

    await screen.findByRole('heading', { name: 'Xác thực 2 bước' });

    // Empty code is rejected client-side without calling API
    fireEvent.change(screen.getByLabelText('Mã xác thực'), { target: { value: '   ' } });
    fireEvent.click(screen.getByRole('button', { name: 'Xác nhận đăng nhập' }));
    await screen.findByText('Vui lòng nhập mã xác thực.');
    expect(verifySpy).not.toHaveBeenCalled();

    // Invalid TOTP error
    fireEvent.change(screen.getByLabelText('Mã xác thực'), { target: { value: '000000' } });
    fireEvent.click(screen.getByRole('button', { name: 'Xác nhận đăng nhập' }));
    await screen.findByText('Mã xác thực không hợp lệ.');

    // Expired TOTP session error prompts user to go back
    fireEvent.change(screen.getByLabelText('Mã xác thực'), { target: { value: '111111' } });
    fireEvent.click(screen.getByRole('button', { name: 'Xác nhận đăng nhập' }));
    await screen.findByText(/Phiên xác thực đã hết hạn\..*quay lại đăng nhập/i);

    // Go back to login form
    fireEvent.click(screen.getByRole('button', { name: 'Quay lại đăng nhập' }));
    await screen.findByRole('heading', { name: 'Chào bạn trở lại' });
  });
});
