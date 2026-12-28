import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { authApi, type User } from '../features/auth/api/auth.api';
import * as apiClient from '../shared/api/client';
import { catalogApi } from '../features/catalog/api/catalog.api';
import { App } from './App';

afterEach(() => vi.restoreAllMocks());

function renderApp(path: string) {
  // The store header loads category links on every page; these tests are not about them.
  vi.spyOn(catalogApi, 'categories').mockResolvedValue([]);
  return render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
    <MemoryRouter initialEntries={[path]}><App /></MemoryRouter>
  </QueryClientProvider>);
}
const customer: User = { id: 'test-user', name: 'Khách thử', email: 'router@example.test', role: 'CUSTOMER', emailVerified: true };
const emptyDashboard = {
  range: '7d', generatedAt: '2026-12-15T10:00:00.000Z',
  summary: { deliveredRevenueVnd: 0, deliveredOrdersCount: 0, inProgressValueVnd: 0, inProgressOrdersCount: 0, cancelledOrdersCount: 0, totalOrdersCount: 0 },
  attention: { pendingOrdersCount: 0, packingOrdersCount: 0, pendingCancellationRequestsCount: 0, lowStockVariantsCount: 0, outOfStockVariantsCount: 0 },
  catalog: { publishedProductsCount: 0, draftProductsCount: 0, activeCategoriesCount: 0 },
  revenueSeries: [{ date: '2026-12-15', deliveredRevenueVnd: 0, orderValueVnd: 0, ordersCount: 0 }],
  recentOrders: [], lowStockItems: [],
};

describe('protected routes', () => {
  it('redirects an unauthenticated account request to login', async () => {
    vi.spyOn(authApi, 'me').mockResolvedValue(null);
    renderApp('/account');
    expect(await screen.findByRole('heading', { name: 'Chào bạn trở lại' })).toBeVisible();
    expect(screen.queryByRole('heading', { name: 'Tài khoản của bạn' })).not.toBeInTheDocument();
  });

  it('returns a customer from the admin route to their own account', async () => {
    vi.spyOn(authApi, 'me').mockResolvedValue(customer);
    renderApp('/admin');
    expect(await screen.findByRole('heading', { name: 'Tài khoản của bạn' })).toBeVisible();
    expect(screen.getByText(customer.email)).toBeVisible();
    expect(screen.queryByRole('heading', { name: 'Tổng quan' })).not.toBeInTheDocument();
  });

  it('renders the admin route inside the dedicated admin layout without storefront chrome', async () => {
    vi.spyOn(authApi, 'me').mockResolvedValue({ ...customer, role: 'ADMIN' });
    vi.spyOn(apiClient, 'request').mockResolvedValue(emptyDashboard);
    renderApp('/admin');
    expect(await screen.findByRole('heading', { name: 'Tổng quan', level: 1 })).toBeVisible();
    expect(screen.getByRole('navigation', { name: 'Điều hướng quản trị' })).toBeVisible();
    expect(screen.queryByRole('button', { name: /giỏ hàng/i })).not.toBeInTheDocument();
    expect(screen.queryByRole('contentinfo')).not.toBeInTheDocument();
  });

  it('shows the admin not-found page with a link back to /admin for unknown admin paths', async () => {
    vi.spyOn(authApi, 'me').mockResolvedValue({ ...customer, role: 'ADMIN' });
    renderApp('/admin/khong-ton-tai');
    expect(await screen.findByRole('heading', { name: 'Không tìm thấy trang quản trị', level: 1 })).toBeVisible();
    expect(screen.getByRole('link', { name: 'Về tổng quan' })).toHaveAttribute('href', '/admin');
    expect(screen.queryByRole('link', { name: 'Về bộ sưu tập' })).not.toBeInTheDocument();
  });
});

describe('login and registration with an existing session', () => {
  it.each([
    { role: 'CUSTOMER', path: '/login', heading: 'Tài khoản của bạn' },
    { role: 'CUSTOMER', path: '/register', heading: 'Tài khoản của bạn' },
    { role: 'ADMIN', path: '/login', heading: 'Tổng quan' },
    { role: 'ADMIN', path: '/register', heading: 'Tổng quan' },
  ] as const)('redirects $role from $path', async ({ role, path, heading }) => {
    vi.spyOn(authApi, 'me').mockResolvedValue({ ...customer, role });
    vi.spyOn(apiClient, 'request').mockResolvedValue(emptyDashboard);
    renderApp(path);
    expect(await screen.findByRole('heading', { name: heading })).toBeVisible();
    expect(screen.queryByRole('button', { name: 'Đăng nhập' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Tạo tài khoản' })).not.toBeInTheDocument();
  });

  it.each([
    { path: '/login', heading: 'Chào bạn trở lại' },
    { path: '/register', heading: 'Tạo tài khoản' },
  ])('keeps $path available for guests', async ({ path, heading }) => {
    vi.spyOn(authApi, 'me').mockResolvedValue(null);
    renderApp(path);
    expect(await screen.findByRole('heading', { name: heading })).toBeVisible();
  });

  it('offers optional registration from the login page while keeping checkout account-free', async () => {
    vi.spyOn(authApi, 'me').mockResolvedValue(null);
    renderApp('/login');
    expect(await screen.findByRole('heading', { name: 'Chào bạn trở lại' })).toBeVisible();
    expect(screen.getByRole('link', { name: 'Đăng ký' })).toHaveAttribute('href', '/register');
    expect(screen.getByRole('link', { name: 'Quên mật khẩu?' })).toBeVisible();
  });

  it('waits for the session before presenting a login form', async () => {
    let finish: (user: User | null) => void = () => { throw new Error('Session not requested'); };
    vi.spyOn(authApi, 'me').mockImplementation(() => new Promise((resolve) => { finish = resolve; }));
    renderApp('/login');
    expect(screen.queryByLabelText('Mật khẩu')).not.toBeInTheDocument();
    await act(async () => { finish(customer); });
    expect(await screen.findByRole('heading', { name: 'Tài khoản của bạn' })).toBeVisible();
  });

  it('allows retry after a session lookup error without rendering a misleading login form', async () => {
    vi.spyOn(authApi, 'me').mockRejectedValueOnce(new Error('Network unavailable')).mockResolvedValueOnce(customer);
    renderApp('/register');
    expect(await screen.findByRole('button', { name: 'Kiểm tra lại phiên' })).toBeVisible();
    expect(screen.queryByLabelText('Mật khẩu')).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Kiểm tra lại phiên' }));
    expect(await screen.findByRole('heading', { name: 'Tài khoản của bạn' })).toBeVisible();
  });
});
