import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, useLocation } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { App } from '../../../../app/App';
import * as client from '../../../../shared/api/client';
import { authApi, type User } from '../../../auth/api/auth.api';
import { catalogApi } from '../../../catalog/api/catalog.api';

const admin: User = { id: 'orders-admin', name: 'Admin', email: 'orders@example.test', role: 'ADMIN', emailVerified: true };
const customer: User = { ...admin, id: 'orders-customer', role: 'CUSTOMER' };
const order = {
  id: 'order-1', code: 'ABCD2345EFGH', status: 'PENDING', source: 'WEB', method: 'COD', totalVnd: 730000,
  recipientName: 'Nguyễn Thử', phone: '0901234567', itemCount: 3, createdAt: '2026-11-01T03:30:00.000Z',
  hasPendingCancellationRequest: false,
};
const page = (items: unknown[], total = items.length, pageNumber = 1) => ({ items, total, page: pageNumber, pageSize: 20 });

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

function CurrentUrl() {
  return <output data-testid="url">{useLocation().search}</output>;
}

function renderPage(path: string, answer: () => Promise<unknown>, user: User | null = admin) {
  vi.spyOn(catalogApi, 'categories').mockResolvedValue([]);
  vi.spyOn(authApi, 'me').mockResolvedValue(user);
  const request = vi.spyOn(client, 'request').mockImplementation((url: string) => {
    if (url === '/admin/access') return Promise.resolve({ allowed: true });
    return answer();
  });
  render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
    <MemoryRouter initialEntries={[path]}><CurrentUrl /><App /></MemoryRouter>
  </QueryClientProvider>);
  return request;
}

describe('admin order list', () => {
  it('shows each order with delivery status, money, recipient and how it was placed in the desktop table', async () => {
    const request = renderPage('/admin/orders', () => Promise.resolve(page([order])));
    const table = await screen.findByRole('table', { name: 'Bảng đơn hàng' });
    const row = within(table).getByRole('row', { name: order.code });
    expect(within(row).getByText('Chờ xác nhận')).toBeVisible();
    expect(within(row).getByText(/730\.000\s*₫/)).toBeVisible();
    expect(within(row).getByText('Nguyễn Thử')).toBeVisible();
    expect(within(row).getByText('0901234567')).toBeVisible();
    expect(within(row).getByText(/COD/)).toBeVisible();
    expect(within(row).getByText(/Website/)).toBeVisible();
    expect(within(row).getByText('3 sản phẩm')).toBeVisible();
    expect(within(row).getByRole('link', { name: 'Chi tiết' })).toHaveAttribute('href', `/admin/orders/${order.id}`);
    expect(screen.getByText('1 đơn hàng')).toHaveAttribute('role', 'status');
    expect(request).toHaveBeenCalledWith('/admin/orders?page=1&pageSize=20');
    expect(document.title).toBe('Đơn hàng | Quản trị | ADECY');
  });

  it('renders mobile order cards with prominent cancel badge when viewport is under 600px', async () => {
    vi.stubGlobal('matchMedia', vi.fn().mockImplementation((query: string) => ({
      matches: query.includes('max-width'),
      media: query,
      onchange: null,
      addListener: vi.fn(),
      removeListener: vi.fn(),
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      dispatchEvent: vi.fn(),
    })));
    const asking = { ...order, id: 'asking-order', code: 'ASKS2345CANC', status: 'PACKING', hasPendingCancellationRequest: true };
    renderPage('/admin/orders', () => Promise.resolve(page([asking])));
    const list = await screen.findByRole('list', { name: 'Danh sách đơn hàng' });
    const card = within(list).getByRole('listitem', { name: asking.code });
    expect(within(card).getByText('Khách xin hủy')).toBeVisible();
    expect(within(card).getByText('Đang đóng gói')).toBeVisible();
    expect(within(card).getByRole('link', { name: 'Chi tiết' })).toHaveAttribute('href', `/admin/orders/${asking.id}`);
  });

  it('marks only the order whose customer is asking to cancel (M4.4.4)', async () => {
    const asking = { ...order, id: 'asking-order', code: 'ASKS2345CANC', status: 'PACKING', hasPendingCancellationRequest: true };
    const quiet = { ...order, hasPendingCancellationRequest: false };
    renderPage('/admin/orders', () => Promise.resolve(page([asking, quiet])));
    expect(within(await screen.findByRole('row', { name: asking.code })).getByText('Khách xin hủy')).toBeVisible();
    expect(within(screen.getByRole('row', { name: quiet.code })).queryByText('Khách xin hủy')).not.toBeInTheDocument();
  });

  it('opens an order from its code and comes back to the same filtered list', async () => {
    const user = userEvent.setup();
    const detail = {
      ...order, currency: 'VND', version: 0, bankDeadlineAt: null, trackingNumber: null, deliveredAt: null, cancelledAt: null,
      cancelReason: null, recipient: { name: 'Nguyễn Thử', phone: '0901234567', email: null },
      address: { province: 'Hà Nội', district: '', ward: 'Phường A', addressLine: '1 Phố B' }, customerNote: null,
      subtotalVnd: 700000, shippingFeeVnd: 30000, items: [], history: [], notes: [], cancellationRequests: [],
    };
    vi.spyOn(catalogApi, 'categories').mockResolvedValue([]);
    vi.spyOn(authApi, 'me').mockResolvedValue(admin);
    vi.spyOn(client, 'request').mockImplementation((url: string) =>
      Promise.resolve(url === `/admin/orders/${order.id}` ? detail : page([order])));
    render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter initialEntries={['/admin/orders?status=PENDING']}><CurrentUrl /><App /></MemoryRouter>
    </QueryClientProvider>);
    await user.click(await screen.findByRole('link', { name: order.code }));
    expect(await screen.findByRole('heading', { name: order.code, level: 1 })).toBeVisible();
    await user.click(screen.getByRole('link', { name: 'Về danh sách đơn' }));
    expect(await screen.findByRole('row', { name: order.code })).toBeVisible();
    expect(screen.getByTestId('url')).toHaveTextContent('?status=PENDING');
  });

  it('is reachable from the admin home page', async () => {
    renderPage('/admin', () => Promise.resolve(page([])));
    expect(await screen.findByRole('link', { name: 'Đơn hàng' })).toHaveAttribute('href', '/admin/orders');
  });

  it('renders quick status tabs and restores filters from the URL', async () => {
    const request = renderPage('/admin/orders?status=CONFIRMED&q=0901&page=2', () => Promise.resolve(page([order], 21, 2)));
    await screen.findByRole('row', { name: order.code });
    expect(request).toHaveBeenCalledWith('/admin/orders?status=CONFIRMED&q=0901&page=2&pageSize=20');
    const tablist = screen.getByRole('tablist', { name: 'Lọc trạng thái đơn hàng' });
    expect(within(tablist).getByRole('tab', { name: 'Đã xác nhận' })).toHaveAttribute('aria-selected', 'true');
    expect(within(tablist).getByRole('tab', { name: 'Tất cả' })).toHaveAttribute('aria-selected', 'false');
    expect(screen.getByLabelText('Tìm theo mã đơn, SĐT hoặc tên')).toHaveValue('0901');
  });

  it('changes the status filter via tab click on the URL and returns to the first page', async () => {
    const user = userEvent.setup();
    const request = renderPage('/admin/orders?page=2', () => Promise.resolve(page([order], 21, 2)));
    await screen.findByRole('row', { name: order.code });
    await user.click(screen.getByRole('tab', { name: 'Đã hủy' }));
    await waitFor(() => expect(request).toHaveBeenLastCalledWith('/admin/orders?status=CANCELLED&page=1&pageSize=20'));
    expect(screen.getByTestId('url')).toHaveTextContent('status=CANCELLED');
    expect(screen.getByTestId('url')).toHaveTextContent('page=1');
  });

  it('searches on submit with a trimmed term', async () => {
    const user = userEvent.setup();
    const request = renderPage('/admin/orders', () => Promise.resolve(page([order])));
    await screen.findByRole('row', { name: order.code });
    await user.type(screen.getByLabelText('Tìm theo mã đơn, SĐT hoặc tên'), '  abcd  {Enter}');
    await waitFor(() => expect(request).toHaveBeenLastCalledWith('/admin/orders?q=abcd&page=1&pageSize=20'));
  });

  it('pages through results and keeps the filters', async () => {
    const user = userEvent.setup();
    renderPage('/admin/orders?status=PENDING', () => Promise.resolve(page([order], 45)));
    await screen.findByRole('row', { name: order.code });
    await user.click(screen.getByRole('button', { name: 'Trang 2' }));
    expect(screen.getByTestId('url')).toHaveTextContent('status=PENDING');
    expect(screen.getByTestId('url')).toHaveTextContent('page=2');
  });

  it('tells an empty shop from an empty filter, and offers clearing only the filter', async () => {
    const user = userEvent.setup();
    renderPage('/admin/orders?status=DELIVERED', () => Promise.resolve(page([])));
    expect(await screen.findByText('Không có đơn phù hợp bộ lọc.')).toBeVisible();
    await user.click(screen.getByRole('button', { name: 'Xóa bộ lọc' }));
    expect(await screen.findByText('Chưa có đơn hàng nào.')).toBeVisible();
    expect(screen.queryByRole('button', { name: 'Xóa bộ lọc' })).not.toBeInTheDocument();
    expect(screen.getByTestId('url')).toHaveTextContent(/^$/);
  });

  it('explains a failed load and retries on request', async () => {
    const user = userEvent.setup();
    let calls = 0;
    renderPage('/admin/orders', () => {
      calls += 1;
      return calls === 1
        ? Promise.reject(new client.ApiError('SERVICE_UNAVAILABLE', 'Dịch vụ chưa sẵn sàng.', 503))
        : Promise.resolve(page([order]));
    });
    expect(await screen.findByRole('alert')).toHaveTextContent('Dịch vụ chưa sẵn sàng.');
    await user.click(screen.getByRole('button', { name: 'Tải lại đơn hàng' }));
    expect(await screen.findByRole('row', { name: order.code })).toBeVisible();
  });

  it.each([
    ['/admin/orders?status=PAID', 'Bộ lọc không hợp lệ.'],
    ['/admin/orders?page=abc', 'Bộ lọc không hợp lệ.'],
    [`/admin/orders?q=${'x'.repeat(81)}`, 'Bộ lọc không hợp lệ.'],
  ])('guards %s without calling the API', async (path, message) => {
    const user = userEvent.setup();
    const request = renderPage(path, () => Promise.resolve(page([order])));
    expect(await screen.findByRole('alert')).toHaveTextContent(message);
    expect(request).not.toHaveBeenCalled();
    await user.click(screen.getByRole('button', { name: 'Xóa bộ lọc' }));
    expect(await screen.findByRole('row', { name: order.code })).toBeVisible();
  });

  it('shows tab badge counts and cancel request count when statusCounts is provided', async () => {
    const statusCounts = {
      all: 12,
      PENDING: 3,
      CONFIRMED: 2,
      PACKING: 1,
      SHIPPED: 2,
      DELIVERED: 3,
      CANCELLED: 1,
      DELIVERY_FAILED: 0,
      RETURNED_TO_SHOP: 0,
      pendingCancelRequests: 2,
    };
    renderPage('/admin/orders', () => Promise.resolve({ ...page([order], 12), statusCounts }));
    await screen.findByRole('row', { name: order.code });
    const tablist = screen.getByRole('tablist', { name: 'Lọc trạng thái đơn hàng' });
    expect(within(tablist).getByRole('tab', { name: 'Tất cả (12)' })).toBeVisible();
    expect(within(tablist).getByRole('tab', { name: 'Chờ xác nhận (3)' })).toBeVisible();
    expect(within(tablist).getByRole('tab', { name: 'Đã hủy (1)' })).toBeVisible();
    expect(screen.getByRole('button', { name: 'Khách xin hủy (2)' })).toBeVisible();
  });

  it('toggles hasCancelRequest and syncs from/to date filters with URL, clearing all with Xóa bộ lọc', async () => {
    const user = userEvent.setup();
    const request = renderPage('/admin/orders?page=2', () => Promise.resolve(page([order], 21, 2)));
    await screen.findByRole('row', { name: order.code });

    const cancelToggle = screen.getByRole('button', { name: 'Khách xin hủy' });
    expect(cancelToggle).toHaveAttribute('aria-pressed', 'false');
    await user.click(cancelToggle);
    await waitFor(() =>
      expect(request).toHaveBeenLastCalledWith('/admin/orders?hasCancelRequest=true&page=1&pageSize=20'),
    );
    expect(cancelToggle).toHaveAttribute('aria-pressed', 'true');

    await user.type(screen.getByLabelText('Từ ngày'), '2026-11-01');
    await waitFor(() =>
      expect(request).toHaveBeenLastCalledWith('/admin/orders?from=2026-11-01&hasCancelRequest=true&page=1&pageSize=20'),
    );
    await user.type(screen.getByLabelText('Đến ngày'), '2026-11-10');
    await waitFor(() =>
      expect(request).toHaveBeenLastCalledWith(
        '/admin/orders?from=2026-11-01&to=2026-11-10&hasCancelRequest=true&page=1&pageSize=20',
      ),
    );

    await user.click(screen.getByRole('button', { name: 'Xóa bộ lọc' }));
    await waitFor(() => expect(request).toHaveBeenLastCalledWith('/admin/orders?page=1&pageSize=20'));
    expect(screen.getByTestId('url')).toHaveTextContent(/^$/);
  });

  it('validates from <= to without calling the API when the date range is reversed', async () => {
    const request = renderPage('/admin/orders?from=2026-11-15&to=2026-11-01', () => Promise.resolve(page([order])));
    expect(await screen.findByRole('alert')).toHaveTextContent('Từ ngày phải nhỏ hơn hoặc bằng Đến ngày.');
    expect(request).not.toHaveBeenCalledWith(expect.stringMatching(/^\/admin\/orders/));
  });

  it('keeps a customer out of the page without loading any order', async () => {
    const request = renderPage('/admin/orders', () => Promise.resolve(page([order])), customer);
    await waitFor(() => expect(screen.queryByRole('heading', { name: 'Đơn hàng', level: 1 })).not.toBeInTheDocument());
    expect(request).not.toHaveBeenCalledWith(expect.stringMatching(/^\/admin\/orders/));
  });
});
