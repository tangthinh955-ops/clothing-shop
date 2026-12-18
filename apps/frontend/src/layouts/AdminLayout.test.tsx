import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { authApi, type User } from '../features/auth/api/auth.api';
import { AdminLayout } from './AdminLayout';

const admin: User = { id: 'admin-1', name: 'Chủ shop', email: 'owner@example.test', role: 'ADMIN', emailVerified: true };

afterEach(() => vi.restoreAllMocks());

function renderAdmin(path = '/admin') {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(<QueryClientProvider client={queryClient}>
    <MemoryRouter initialEntries={[path]}>
      <Routes>
        <Route path="admin" element={<AdminLayout user={admin} />}>
          <Route index element={<h1>Nội dung tổng quan</h1>} />
          <Route path="categories" element={<h1>Nội dung danh mục</h1>} />
          <Route path="orders" element={<h1>Nội dung đơn hàng</h1>} />
        </Route>
        <Route path="login" element={<h1>Trang đăng nhập</h1>} />
      </Routes>
    </MemoryRouter>
  </QueryClientProvider>);
}

describe('AdminLayout', () => {
  it('renders the dedicated admin sidebar with 6 navigation links and marks the active section', () => {
    renderAdmin('/admin/categories');
    const nav = screen.getByRole('navigation', { name: 'Điều hướng quản trị' });
    for (const label of ['Tổng quan', 'Đơn hàng', 'Sản phẩm', 'Danh mục', 'Tồn kho', 'Cài đặt']) {
      expect(within(nav).getByRole('link', { name: label })).toBeVisible();
    }
    expect(within(nav).getByRole('link', { name: 'Danh mục' })).toHaveAttribute('aria-current', 'page');
    expect(within(nav).getByRole('link', { name: 'Tổng quan' })).not.toHaveAttribute('aria-current');
    expect(screen.getByRole('link', { name: 'Chủ shop' })).toHaveAttribute('href', '/account');
    expect(screen.getByRole('link', { name: 'Xem cửa hàng' })).toHaveAttribute('href', '/');
    expect(screen.queryByRole('button', { name: /giỏ hàng/i })).not.toBeInTheDocument();
  });

  it('opens and closes the mobile navigation drawer and navigates between admin pages', async () => {
    const user = userEvent.setup();
    renderAdmin('/admin');
    await user.click(screen.getByRole('button', { name: 'Mở menu quản trị' }));
    const drawer = await screen.findByRole('dialog', { name: 'Menu quản trị' });
    await user.click(within(drawer).getByRole('link', { name: 'Đơn hàng' }));
    expect(await screen.findByRole('heading', { name: 'Nội dung đơn hàng' })).toBeVisible();
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Menu quản trị' })).not.toBeInTheDocument());
  });

  it('signs out directly from the admin shell and redirects to login', async () => {
    const user = userEvent.setup();
    const logout = vi.spyOn(authApi, 'logout').mockResolvedValue();
    renderAdmin('/admin');
    await user.click(screen.getAllByRole('button', { name: 'Đăng xuất' })[0]!);
    expect(logout).toHaveBeenCalledTimes(1);
    expect(await screen.findByRole('heading', { name: 'Trang đăng nhập' })).toBeVisible();
  });
});
