import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, useLocation, useNavigate } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { catalogApi } from '../../../catalog/api/catalog.api';
import { App } from '../../../../app/App';
import * as client from '../../../../shared/api/client';
import { authApi, type User } from '../../../auth/api/auth.api';

const variantIdFixture = '1a02c70e-28ec-4f92-b3ec-1241a80a2f01';
const admin: User = { id: 'inventory-admin', name: 'Admin', email: 'inventory@example.test', role: 'ADMIN', emailVerified: true };
const stock = { variantId: variantIdFixture, sku: 'AO-M-DEN', size: 'M', color: 'đen', productName: 'Áo cotton',
  onHand: 12, reserved: 2, available: 10, version: 3 };
const result = { items: [stock], total: 1, page: 1, pageSize: 24 };

afterEach(() => vi.restoreAllMocks());

function Navigation() {
  const location = useLocation();
  const navigate = useNavigate();
  return <>
    <output data-testid="url">{location.pathname}{location.search}</output>
    <button onClick={() => { void navigate(-1); }}>Quay lại URL trước</button>
  </>;
}

function renderPage(path = '/admin/inventory', user: User | null = admin) {
  // The store header loads category links on every page; these tests are not about them.
  vi.spyOn(catalogApi, 'categories').mockResolvedValue([]);
  vi.spyOn(authApi, 'me').mockResolvedValue(user);
  const cache = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(<QueryClientProvider client={cache}>
    <MemoryRouter initialEntries={[path]}><Navigation /><App /></MemoryRouter>
  </QueryClientProvider>);
  return cache;
}

describe('admin inventory list', () => {
  it('shows server stock quantities and variant identity', async () => {
    const request = vi.spyOn(client, 'request').mockResolvedValue(result);
    renderPage();
    expect(await screen.findByRole('heading', { name: 'Tồn kho' })).toBeVisible();
    const table = await screen.findByRole('table', { name: 'Bảng tồn kho' });
    for (const header of ['Sản phẩm / SKU', 'Tồn thực có', 'Đang giữ', 'Còn bán', 'Thao tác']) {
      expect(within(table).getByRole('columnheader', { name: header })).toBeVisible();
    }
    const row = within(table).getByRole('row', { name: stock.sku });
    for (const text of ['Áo cotton', stock.sku, 'M · đen', '12', '2', '10']) {
      expect(within(row).getByText(text, { exact: true })).toBeVisible();
    }
    expect(request).toHaveBeenCalledWith('/admin/inventory?page=1&pageSize=24');
  });

  it('shows loading until the inventory response arrives', async () => {
    let finish: (value: typeof result) => void = () => { throw new Error('List not requested'); };
    vi.spyOn(client, 'request').mockImplementation(() => new Promise((resolve) => { finish = resolve; }));
    renderPage();
    expect(await screen.findByText('Đang tải tồn kho…')).toHaveAttribute('role', 'status');
    await act(async () => { finish(result); });
    expect(await screen.findByRole('row', { name: stock.sku })).toBeVisible();
  });

  it('reads q/page from URL, encodes the search and preserves filters during pagination', async () => {
    const request = vi.spyOn(client, 'request').mockResolvedValue({ ...result, total: 49, page: 2 });
    renderPage('/admin/inventory?q=%C3%81o%20%26%20M&page=2&source=trial');
    expect(await screen.findByLabelText('Tìm theo SKU hoặc tên sản phẩm')).toHaveValue('Áo & M');
    await screen.findByRole('row', { name: stock.sku });
    expect(request).toHaveBeenCalledWith('/admin/inventory?q=%C3%81o+%26+M&page=2&pageSize=24');
    await userEvent.click(screen.getByRole('button', { name: 'Trang 3' }));
    await waitFor(() => expect(request).toHaveBeenCalledWith('/admin/inventory?q=%C3%81o+%26+M&page=3&pageSize=24'));
    expect(screen.getByTestId('url')).toHaveTextContent('source=trial');
    expect(screen.getByTestId('url')).toHaveTextContent('page=3');
  });

  it('searches only on submit, trims input, resets page and restores search on browser Back', async () => {
    const request = vi.spyOn(client, 'request').mockResolvedValue({ ...result, total: 49 });
    renderPage('/admin/inventory?q=old&page=2');
    const field = await screen.findByLabelText('Tìm theo SKU hoặc tên sản phẩm');
    await screen.findByRole('row', { name: stock.sku });
    await userEvent.clear(field);
    await userEvent.type(field, '  AO-M  ');
    expect(request).toHaveBeenCalledTimes(1);
    await userEvent.keyboard('{Enter}');
    await waitFor(() => expect(request).toHaveBeenCalledWith('/admin/inventory?q=AO-M&page=1&pageSize=24'));
    expect(screen.getByLabelText('Tìm theo SKU hoặc tên sản phẩm')).toHaveValue('AO-M');
    await userEvent.click(screen.getByRole('button', { name: 'Quay lại URL trước' }));
    await waitFor(() => expect(screen.getByLabelText('Tìm theo SKU hoặc tên sản phẩm')).toHaveValue('old'));
    expect(screen.getByTestId('url')).toHaveTextContent('q=old&page=2');
  });

  it('clears search and returns to the first page', async () => {
    const request = vi.spyOn(client, 'request').mockResolvedValue(result);
    renderPage('/admin/inventory?q=missing&page=3');
    await screen.findByLabelText('Tìm theo SKU hoặc tên sản phẩm');
    await userEvent.click(screen.getByRole('button', { name: 'Xóa tìm kiếm' }));
    await waitFor(() => expect(request).toHaveBeenCalledWith('/admin/inventory?page=1&pageSize=24'));
    expect(screen.getByLabelText('Tìm theo SKU hoặc tên sản phẩm')).toHaveValue('');
  });

  it.each([
    { path: '/admin/inventory', message: 'Chưa có SKU nào. Hãy tạo sản phẩm và biến thể trước.' },
    { path: '/admin/inventory?q=missing', message: 'Không có SKU khớp từ khóa tìm kiếm.' },
  ])('explains an empty list at $path', async ({ path, message }) => {
    vi.spyOn(client, 'request').mockResolvedValue({ ...result, items: [], total: 0 });
    renderPage(path);
    expect(await screen.findByText(message)).toBeVisible();
  });

  it('offers a first-page recovery for an empty page beyond existing results', async () => {
    const request = vi.spyOn(client, 'request').mockResolvedValueOnce({ ...result, items: [], total: 1, page: 5 })
      .mockResolvedValueOnce(result);
    renderPage('/admin/inventory?page=5');
    expect(await screen.findByText('Trang này không có SKU.')).toBeVisible();
    await userEvent.click(screen.getByRole('button', { name: 'Về trang đầu' }));
    expect(await screen.findByRole('row', { name: stock.sku })).toBeVisible();
    expect(request).toHaveBeenLastCalledWith('/admin/inventory?page=1&pageSize=24');
  });

  it('displays a server error and supports explicit retry', async () => {
    vi.spyOn(client, 'request').mockRejectedValueOnce(new client.ApiError('NETWORK_ERROR', 'Mất kết nối kho.', 0))
      .mockResolvedValueOnce(result);
    renderPage();
    expect(await screen.findByRole('alert')).toHaveTextContent('Mất kết nối kho.');
    await userEvent.click(screen.getByRole('button', { name: 'Tải lại tồn kho' }));
    expect(await screen.findByRole('row', { name: stock.sku })).toBeVisible();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('keeps cached quantities visible when a background refresh fails', async () => {
    vi.spyOn(client, 'request').mockResolvedValueOnce(result)
      .mockRejectedValueOnce(new client.ApiError('NETWORK_ERROR', 'Không cập nhật được kho.', 0));
    const cache = renderPage();
    await screen.findByRole('row', { name: stock.sku });
    await act(async () => { await cache.invalidateQueries({ queryKey: ['admin-inventory'] }); });
    expect(await screen.findByRole('alert')).toHaveTextContent('Không cập nhật được kho.');
    expect(screen.getByRole('row', { name: stock.sku })).toBeVisible();
  });

  it.each(['abc', '0', '-1', '1.5', '100001'])('does not request invalid page %s', async (page) => {
    const request = vi.spyOn(client, 'request').mockResolvedValue(result);
    renderPage(`/admin/inventory?page=${page}`);
    expect(await screen.findByRole('alert')).toHaveTextContent('Số trang không hợp lệ.');
    expect(request).not.toHaveBeenCalled();
    await userEvent.click(screen.getByRole('button', { name: 'Về trang đầu' }));
    expect(await screen.findByRole('row', { name: stock.sku })).toBeVisible();
  });

  it('rejects an overlong URL search without sending it to the API', async () => {
    const request = vi.spyOn(client, 'request').mockResolvedValue(result);
    renderPage(`/admin/inventory?q=${'x'.repeat(81)}`);
    expect(await screen.findByRole('alert')).toHaveTextContent('Từ khóa tối đa 80 ký tự.');
    expect(request).not.toHaveBeenCalled();
    await userEvent.click(screen.getByRole('button', { name: 'Xóa tìm kiếm' }));
    expect(await screen.findByRole('row', { name: stock.sku })).toBeVisible();
  });

  it('links inventory from the admin dashboard', async () => {
    vi.spyOn(client, 'request').mockResolvedValue({
      range: '7d', generatedAt: '2026-12-15T10:00:00.000Z',
      summary: { deliveredRevenueVnd: 0, deliveredOrdersCount: 0, inProgressValueVnd: 0, inProgressOrdersCount: 0, cancelledOrdersCount: 0, totalOrdersCount: 0 },
      attention: { pendingOrdersCount: 0, packingOrdersCount: 0, pendingCancellationRequestsCount: 0, lowStockVariantsCount: 0, outOfStockVariantsCount: 0 },
      catalog: { publishedProductsCount: 0, draftProductsCount: 0, activeCategoriesCount: 0 },
      revenueSeries: [{ date: '2026-12-15', deliveredRevenueVnd: 0, orderValueVnd: 0, ordersCount: 0 }],
      recentOrders: [], lowStockItems: [],
    });
    renderPage('/admin');
    expect(await screen.findByRole('link', { name: 'Tồn kho' })).toHaveAttribute('href', '/admin/inventory');
  });

  it.each([null, { ...admin, role: 'CUSTOMER' } satisfies User])('protects inventory for guests and customers', async (user) => {
    const request = vi.spyOn(client, 'request');
    renderPage('/admin/inventory', user);
    expect(await screen.findByRole('heading', { name: user ? 'Tài khoản của bạn' : 'Chào bạn trở lại' })).toBeVisible();
    expect(request).not.toHaveBeenCalled();
  });
});

describe('inventory variant filter and adjustment flow', () => {
  const adjusted = { variantId: variantIdFixture, onHand: 17, reserved: 2, available: 15, version: 4 };

  it('filters the list to the variantId on the URL and keeps the filter while searching', async () => {
    const request = vi.spyOn(client, 'request').mockResolvedValue(result);
    renderPage(`/admin/inventory?variantId=${variantIdFixture}`);
    await screen.findByRole('row', { name: stock.sku });
    expect(request).toHaveBeenCalledWith(`/admin/inventory?variantId=${variantIdFixture}&page=1&pageSize=24`);
    await userEvent.type(await screen.findByLabelText('Tìm theo SKU hoặc tên sản phẩm'), 'Áo');
    await userEvent.keyboard('{Enter}');
    await waitFor(() => expect(request).toHaveBeenLastCalledWith(`/admin/inventory?variantId=${variantIdFixture}&q=%C3%81o&page=1&pageSize=24`));
    expect(screen.getByTestId('url')).toHaveTextContent(`variantId=${variantIdFixture}`);
    expect(screen.getByTestId('url')).toHaveTextContent('page=1');
  });

  it('recovers from an invalid variantId without calling the API', async () => {
    const request = vi.spyOn(client, 'request').mockResolvedValue(result);
    renderPage('/admin/inventory?variantId=not-an-id');
    expect(await screen.findByRole('alert')).toHaveTextContent('Lọc biến thể không hợp lệ.');
    expect(request).not.toHaveBeenCalled();
    await userEvent.click(screen.getByRole('button', { name: 'Xóa lọc sản phẩm' }));
    expect(await screen.findByRole('row', { name: stock.sku })).toBeVisible();
    expect(request).toHaveBeenCalledWith('/admin/inventory?page=1&pageSize=24');
    expect(screen.getByTestId('url')).not.toHaveTextContent('variantId');
  });

  it('shows variant filter banner and clears variantId via Xem tất cả tồn kho', async () => {
    const request = vi.spyOn(client, 'request').mockResolvedValue(result);
    renderPage(`/admin/inventory?variantId=${variantIdFixture}&page=2`);
    expect(await screen.findByText('Đang lọc theo 1 biến thể cụ thể.')).toBeVisible();
    await userEvent.click(screen.getByRole('button', { name: 'Xem tất cả tồn kho' }));
    await waitFor(() => expect(request).toHaveBeenLastCalledWith('/admin/inventory?page=1&pageSize=24'));
    expect(screen.getByTestId('url')).not.toHaveTextContent('variantId');
    expect(screen.queryByText('Đang lọc theo 1 biến thể cụ thể.')).not.toBeInTheDocument();
  });

  it('filters by stockState via segmented buttons, resets page and rejects invalid stockState URL param', async () => {
    const request = vi.spyOn(client, 'request').mockResolvedValue(result);
    renderPage('/admin/inventory?page=2');
    await screen.findByRole('row', { name: stock.sku });
    const group = screen.getByRole('group', { name: 'Lọc trạng thái tồn kho' });
    await userEvent.click(within(group).getByRole('button', { name: 'Hết hàng' }));
    await waitFor(() => expect(request).toHaveBeenLastCalledWith('/admin/inventory?stockState=out&page=1&pageSize=24'));
    expect(screen.getByTestId('url')).toHaveTextContent('stockState=out');
    expect(screen.getByTestId('url')).toHaveTextContent('page=1');

    await userEvent.click(within(group).getByRole('button', { name: 'Tất cả' }));
    await waitFor(() => expect(request).toHaveBeenLastCalledWith('/admin/inventory?page=1&pageSize=24'));
    expect(screen.getByTestId('url')).not.toHaveTextContent('stockState');
  });

  it('rejects an invalid stockState URL param without calling the API and recovers', async () => {
    const request = vi.spyOn(client, 'request').mockResolvedValue(result);
    renderPage('/admin/inventory?stockState=invalid');
    expect(await screen.findByRole('alert')).toHaveTextContent('Trạng thái lọc tồn kho không hợp lệ.');
    expect(request).not.toHaveBeenCalled();
    await userEvent.click(screen.getByRole('button', { name: 'Xem tất cả tồn kho' }));
    expect(await screen.findByRole('row', { name: stock.sku })).toBeVisible();
    expect(request).toHaveBeenCalledWith('/admin/inventory?page=1&pageSize=24');
  });

  it('links productName to product editor when productId is present and marks inactive variants', async () => {
    vi.spyOn(client, 'request').mockResolvedValue({
      ...result,
      items: [{ ...stock, productId: 'prod-123', variantActive: false }],
    });
    renderPage();
    const row = await screen.findByRole('row', { name: stock.sku });
    expect(within(row).getByRole('link', { name: stock.productName })).toHaveAttribute('href', '/admin/products/prod-123');
    expect(within(row).getByText('(Biến thể đang tắt)')).toBeVisible();
  });

  it('opens the row dialog, sends the frozen version and applies the saved row in cache', async () => {
    const request = vi.spyOn(client, 'request').mockImplementation((path, options) => {
      if (path === '/admin/inventory/adjustments') return Promise.resolve(adjusted);
      return Promise.resolve(result);
    });
    renderPage(`/admin/inventory?variantId=${variantIdFixture}`);
    await userEvent.click(await screen.findByRole('button', { name: `Điều chỉnh ${stock.sku}` }));
    const targetField = await screen.findByLabelText('Tồn thực có mới');
    await userEvent.clear(targetField);
    await userEvent.type(targetField, '17');
    await userEvent.type(await screen.findByLabelText('Lý do điều chỉnh'), 'Nhập hàng thử');
    await userEvent.click(screen.getByRole('button', { name: 'Lưu điều chỉnh' }));
    expect(await screen.findByText('Khả dụng: 15', { exact: true })).toBeVisible();
    expect(request).toHaveBeenCalledWith('/admin/inventory/adjustments',
      expect.objectContaining({ method: 'POST', body: { variantId: variantIdFixture, delta: 5, reason: 'Nhập hàng thử', expectedVersion: 3 },
        idempotencyKey: expect.stringMatching(/^[A-Za-z0-9_-]{16,120}$/) }));
    expect(request).toHaveBeenCalledTimes(2);
    await userEvent.click(screen.getByRole('button', { name: 'Đóng' }));
    const row = screen.getByRole('row', { name: stock.sku });
    expect(within(row).getByText('17', { exact: true })).toBeVisible();
    expect(within(row).getByText('15', { exact: true })).toBeVisible();
  });

  it('close-and-refresh after a lost response refetches the list with a dialog that locked', async () => {
    const request = vi.spyOn(client, 'request').mockImplementation((path, options) => {
      if (path === '/admin/inventory/adjustments') {
        return Promise.reject(new client.ApiError('NETWORK_ERROR', 'Không thể kết nối. Vui lòng kiểm tra mạng và thử lại.', 0));
      }
      return Promise.resolve(result);
    });
    renderPage(`/admin/inventory?variantId=${variantIdFixture}`);
    await userEvent.click(await screen.findByRole('button', { name: `Điều chỉnh ${stock.sku}` }));
    const targetField = await screen.findByLabelText('Tồn thực có mới');
    await userEvent.clear(targetField);
    await userEvent.type(targetField, '17');
    await userEvent.type(await screen.findByLabelText('Lý do điều chỉnh'), 'Nhập hàng thử');
    await userEvent.click(screen.getByRole('button', { name: 'Lưu điều chỉnh' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Không thể kết nối.');
    expect(screen.getByLabelText('Tồn thực có mới')).toBeDisabled();
    await userEvent.click(screen.getByRole('button', { name: 'Đóng và tải lại tồn' }));
    expect(await screen.findByRole('row', { name: stock.sku })).toBeVisible();
    expect(request.mock.calls.map(([path]) => path)).toEqual(
      [`/admin/inventory?variantId=${variantIdFixture}&page=1&pageSize=24`, '/admin/inventory/adjustments',
        `/admin/inventory?variantId=${variantIdFixture}&page=1&pageSize=24`]);
    expect(screen.queryByLabelText('Tồn thực có mới')).not.toBeInTheDocument();
  });
});

describe('inventory movement history', () => {
  const historyRow = { id: 'h1', variantId: variantIdFixture, delta: 5, reason: 'Nhập kho e2e', before: 12, after: 17,
    reserved: 2, version: 4, createdAt: '2026-10-29T02:00:00.000Z', actorType: 'ADMIN', source: 'ADMIN_ADJUSTMENT',
    effectKey: null, actor: { name: 'Admin thử' }, variant: { sku: 'AO-M-DEN' } };
  const historyPage = { items: [historyRow], total: 1, page: 1, pageSize: 10 };

  it('opens the SKU history from a row and closes it after reading', async () => {
    const request = vi.spyOn(client, 'request').mockImplementation((path) =>
      String(path).startsWith('/admin/inventory/movements') ? Promise.resolve(historyPage) : Promise.resolve(result));
    renderPage();
    await userEvent.click(await screen.findByRole('button', { name: `Lịch sử ${stock.sku}` }));
    const dialog = await screen.findByRole('dialog', { name: `Lịch sử ${stock.sku}` });
    expect(within(dialog).getByText('+5')).toBeVisible();
    await userEvent.click(screen.getByRole('button', { name: 'Đóng' }));
    expect(screen.queryByRole('dialog', { name: `Lịch sử ${stock.sku}` })).not.toBeInTheDocument();
    expect(request).toHaveBeenCalledWith(`/admin/inventory/movements?variantId=${variantIdFixture}&page=1&pageSize=10`);
  });

  it('pages the history dialog with its own page query', async () => {
    const rows = Array.from({ length: 10 }, (_, index) => ({
      ...historyRow, id: `h1-${index}`, reason: `Đợt trang 1 #${index}`,
    }));
    const request = vi.spyOn(client, 'request').mockImplementation((path) => {
      const url = String(path);
      if (url.startsWith('/admin/inventory/movements')) {
        return Promise.resolve(url.includes('page=2')
          ? { items: [{ ...historyRow, id: 'h2', reason: 'Đợt trang 2' }], total: 12, page: 2, pageSize: 10 }
          : { items: rows, total: 12, page: 1, pageSize: 10 });
      }
      return Promise.resolve(result);
    });
    renderPage(`/admin/inventory?variantId=${variantIdFixture}`);
    await userEvent.click(await screen.findByRole('button', { name: `Lịch sử ${stock.sku}` }));
    await screen.findByText('Lý do: Đợt trang 1 #0');
    await userEvent.click(screen.getByRole('button', { name: 'Trang 2' }));
    expect(await screen.findByText('Lý do: Đợt trang 2')).toBeVisible();
    expect(request).toHaveBeenLastCalledWith(`/admin/inventory/movements?variantId=${variantIdFixture}&page=2&pageSize=10`);
    expect(screen.getByTestId('url')).not.toHaveTextContent('movements');
  });

  it('shows the history empty state for a variant without movements', async () => {
    vi.spyOn(client, 'request').mockImplementation((path) =>
      String(path).startsWith('/admin/inventory/movements')
        ? Promise.resolve({ items: [], total: 0, page: 1, pageSize: 10 })
        : Promise.resolve(result));
    renderPage();
    await userEvent.click(await screen.findByRole('button', { name: `Lịch sử ${stock.sku}` }));
    expect(await screen.findByText('Chưa có giao dịch cho SKU này.')).toBeVisible();
  });
});
