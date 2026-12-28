import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, useLocation } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { App } from '../../../../app/App';
import * as client from '../../../../shared/api/client';
import { authApi, type User } from '../../../auth/api/auth.api';
import { catalogApi } from '../../../catalog/api/catalog.api';

const admin: User = { id: 'list-admin', name: 'Admin', email: 'list@example.test', role: 'ADMIN', emailVerified: true };
const activeCategory = { id: '11111111-1111-4111-8111-111111111111', name: 'Áo', slug: 'ao', active: true, version: 1 };
const inactiveCategory = { id: '22222222-2222-4222-8222-222222222222', name: 'Quần cũ', slug: 'quan-cu', active: false, version: 1 };

const product = {
  id: 'list-product',
  name: 'Áo danh sách',
  slug: 'ao-danh-sach',
  description: '',
  categoryId: activeCategory.id,
  category: { id: activeCategory.id, name: activeCategory.name, slug: activeCategory.slug },
  priceFrom: 250000,
  status: 'DRAFT',
  version: 0,
  images: [],
  variants: [{ id: 'var', sku: 'LIST-M', size: 'M', color: 'đen', price: 250000, active: true, available: 0 }],
};

const originalMatchMedia = window.matchMedia;
afterEach(() => {
  vi.restoreAllMocks();
  Object.defineProperty(window, 'matchMedia', { writable: true, configurable: true, value: originalMatchMedia });
});

function CurrentUrl() {
  return <output data-testid="url">{useLocation().search}</output>;
}

function stubRequests({
  categories = [activeCategory, inactiveCategory] as unknown,
  products = { items: [], total: 0, page: 1, pageSize: 24 } as unknown,
}: {
  categories?: unknown;
  products?: unknown;
} = {}) {
  return vi.spyOn(client, 'request').mockImplementation(async (path: string) => {
    if (path === '/admin/categories') {
      if (categories instanceof Error) throw categories;
      return categories;
    }
    if (path.startsWith('/admin/products')) {
      if (products instanceof Error) throw products;
      return products;
    }
    throw new Error(`Unexpected request: ${path}`);
  });
}

function renderPage(path = '/admin/products', user: User | null = admin) {
  // The store header loads category links on every page; these tests are not about them.
  vi.spyOn(catalogApi, 'categories').mockResolvedValue([]);
  vi.spyOn(authApi, 'me').mockResolvedValue(user);
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter initialEntries={[path]}>
        <CurrentUrl />
        <App />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

function mockMobileViewport(matches: boolean) {
  Object.defineProperty(window, 'matchMedia', {
    writable: true,
    configurable: true,
    value: vi.fn((query: string) => ({
      matches,
      media: query,
      onchange: null,
      addListener: () => undefined,
      removeListener: () => undefined,
      addEventListener: () => undefined,
      removeEventListener: () => undefined,
      dispatchEvent: () => false,
    })),
  });
}

describe('admin product list (AD.4)', () => {
  it('shows empty state and a working creation link', async () => {
    stubRequests({ products: { items: [], total: 0, page: 1, pageSize: 24 } });
    renderPage();
    expect(await screen.findByText('Chưa có sản phẩm nào. Hãy tạo sản phẩm nháp đầu tiên.')).toBeVisible();
    expect(screen.getByRole('link', { name: 'Thêm sản phẩm' })).toHaveAttribute('href', '/admin/products/new');
  });

  it('renders desktop table rows with cover thumbnail, SKU, price, stock, variants, and status chip', async () => {
    const published = {
      ...product,
      id: 'published-product',
      name: 'Áo khoác gió',
      status: 'PUBLISHED',
      priceFrom: 350000,
      images: [{ id: 'img-1', url: '/api/v1/admin/uploads/images/img-1' }],
      variants: [
        { id: 'v1', sku: 'JACKET-M', size: 'M', color: 'xanh', price: 350000, active: true, available: 5 },
        { id: 'v2', sku: 'JACKET-L', size: 'L', color: 'xanh', price: 390000, active: false, available: 2 },
      ],
    };
    const hidden = { ...product, id: 'hidden-product', name: 'Áo đã ẩn', status: 'HIDDEN' };
    stubRequests({ products: { items: [product, published, hidden], total: 3, page: 1, pageSize: 24 } });
    renderPage();

    const table = await screen.findByRole('table', { name: 'Bảng sản phẩm' });
    const draftRow = within(table).getByRole('row', { name: new RegExp(product.name) });
    expect(within(draftRow).queryByRole('img')).not.toBeInTheDocument();
    expect(within(draftRow).getByText('LIST-M')).toBeVisible();
    expect(within(draftRow).getByText('Áo')).toBeVisible();
    expect(within(draftRow).getByText(/250\.000\s*₫/)).toBeVisible();
    expect(within(draftRow).getByText('1 size')).toBeVisible();
    expect(within(draftRow).getByText('Nháp')).toBeVisible();
    expect(within(draftRow).getByRole('link', { name: `Sửa ${product.name}` })).toHaveAttribute('href', '/admin/products/list-product');

    const pubRow = within(table).getByRole('row', { name: new RegExp(published.name) });
    expect(within(pubRow).getByRole('img', { name: `Ảnh bìa ${published.name}` }))
      .toHaveAttribute('src', '/api/v1/admin/uploads/images/img-1');
    expect(within(pubRow).getByText('JACKET-M, JACKET-L')).toBeVisible();
    expect(within(pubRow).getByText(/^350\.000\s*₫$/)).toBeVisible();
    expect(within(pubRow).queryByText(/^Từ /)).not.toBeInTheDocument();
    expect(within(pubRow).getByText('5')).toBeVisible();
    expect(within(pubRow).getByText('2 size')).toBeVisible();
    expect(within(pubRow).getByText('1 đang tắt')).toBeVisible();
    expect(within(pubRow).getByText('Đang bán')).toBeVisible();
    expect(within(pubRow).getByRole('link', { name: `Quản lý ${published.name}` })).toHaveAttribute('href', '/admin/products/published-product');

    const hiddenRow = within(table).getByRole('row', { name: new RegExp(hidden.name) });
    expect(within(hiddenRow).getByText('Đã ẩn')).toBeVisible();
    expect(within(hiddenRow).getByRole('link', { name: `Quản lý ${hidden.name}` })).toHaveAttribute('href', '/admin/products/hidden-product');
  });

  it('excludes inactive variants when summing sellable stock', async () => {
    const withInactiveStock = {
      ...product,
      id: 'inactive-stock-product',
      name: 'Áo có biến thể tắt',
      variants: [
        { id: 'v-on', sku: 'ON-M', size: 'M', color: 'đen', price: 250000, active: true, available: 4 },
        { id: 'v-off', sku: 'OFF-L', size: 'L', color: 'đen', price: 250000, active: false, available: 99 },
      ],
    };
    stubRequests({ products: { items: [withInactiveStock], total: 1, page: 1, pageSize: 24 } });
    renderPage();

    const table = await screen.findByRole('table', { name: 'Bảng sản phẩm' });
    const row = within(table).getByRole('row', { name: new RegExp(withInactiveStock.name) });
    expect(within(row).getByText('4')).toBeVisible();
    expect(within(row).queryByText('103')).not.toBeInTheDocument();
  });

  it('renders mobile listitem cards with exact action aria-labels on narrow screens', async () => {
    mockMobileViewport(true);
    const published = { ...product, id: 'published-mobile', name: 'Áo mobile', status: 'PUBLISHED' };
    stubRequests({ products: { items: [product, published], total: 2, page: 1, pageSize: 24 } });
    renderPage();

    const list = await screen.findByRole('list', { name: 'Danh sách sản phẩm' });
    const items = within(list).getAllByRole('listitem');
    expect(items).toHaveLength(2);
    expect(screen.queryByRole('table')).not.toBeInTheDocument();
    expect(within(items[0]!).getByRole('link', { name: `Sửa ${product.name}` })).toHaveAttribute('href', '/admin/products/list-product');
    expect(within(items[1]!).getByRole('link', { name: `Quản lý ${published.name}` })).toHaveAttribute('href', '/admin/products/published-mobile');
  });

  it('reads pagination and filters from URL and preserves active filters across pages', async () => {
    const request = stubRequests({ products: { items: [product], total: 49, page: 2, pageSize: 24 } });
    renderPage('/admin/products?status=DRAFT&page=2');
    expect(await screen.findByRole('heading', { name: product.name })).toBeVisible();
    expect(request).toHaveBeenCalledWith('/admin/products?page=2&pageSize=24&status=DRAFT');
    expect(screen.getByRole('button', { name: 'Nháp' })).toHaveAttribute('aria-pressed', 'true');
    await userEvent.click(screen.getByRole('button', { name: 'Trang 3' }));
    expect(screen.getByTestId('url')).toHaveTextContent('?status=DRAFT&page=3');
    await waitFor(() => expect(request).toHaveBeenCalledWith('/admin/products?page=3&pageSize=24&status=DRAFT'));
  });

  it('searches by name or SKU, filters by status, category, and sort, and clears filters', async () => {
    const request = stubRequests({ products: { items: [product], total: 1, page: 1, pageSize: 24 } });
    renderPage('/admin/products?page=2');
    await screen.findByRole('heading', { name: product.name });

    const searchInput = screen.getByLabelText('Tìm theo tên hoặc SKU');
    await userEvent.type(searchInput, 'LIST-M');
    await userEvent.click(screen.getByRole('button', { name: 'Tìm' }));
    await waitFor(() => expect(request).toHaveBeenCalledWith('/admin/products?page=1&pageSize=24&q=LIST-M'));
    expect(screen.getByTestId('url')).toHaveTextContent('q=LIST-M');

    const statusGroup = screen.getByRole('group', { name: 'Lọc trạng thái sản phẩm' });
    await userEvent.click(within(statusGroup).getByRole('button', { name: 'Đang bán' }));
    await waitFor(() => expect(request).toHaveBeenCalledWith('/admin/products?page=1&pageSize=24&q=LIST-M&status=PUBLISHED'));

    const categorySelect = screen.getByLabelText('Danh mục');
    expect(within(categorySelect).getByRole('option', { name: 'Quần cũ (Đang tắt)' })).toBeInTheDocument();
    await userEvent.selectOptions(categorySelect, inactiveCategory.id);
    await waitFor(() =>
      expect(request).toHaveBeenCalledWith(`/admin/products?page=1&pageSize=24&q=LIST-M&categoryId=${inactiveCategory.id}&status=PUBLISHED`),
    );

    const sortSelect = screen.getByLabelText('Sắp xếp');
    await userEvent.selectOptions(sortSelect, 'price-desc');
    await waitFor(() =>
      expect(request).toHaveBeenCalledWith(
        `/admin/products?page=1&pageSize=24&q=LIST-M&categoryId=${inactiveCategory.id}&status=PUBLISHED&sort=price-desc`,
      ),
    );

    await userEvent.selectOptions(sortSelect, 'newest');
    await waitFor(() =>
      expect(request).toHaveBeenLastCalledWith(`/admin/products?page=1&pageSize=24&q=LIST-M&categoryId=${inactiveCategory.id}&status=PUBLISHED`),
    );

    await userEvent.click(screen.getByRole('button', { name: 'Xóa bộ lọc' }));
    await waitFor(() => expect(screen.getByTestId('url')).toHaveTextContent(''));
    expect(screen.getByLabelText('Tìm theo tên hoặc SKU')).toHaveValue('');
    expect(screen.getByLabelText('Danh mục')).toHaveValue('');
    expect(screen.getByLabelText('Sắp xếp')).toHaveValue('newest');
    expect(within(statusGroup).getByRole('button', { name: 'Tất cả' })).toHaveAttribute('aria-pressed', 'true');
  });

  it('shows empty filter state and keeps product table working even if category fetch fails', async () => {
    stubRequests({
      categories: new client.ApiError('NETWORK_ERROR', 'Lỗi danh mục', 0),
      products: { items: [], total: 0, page: 1, pageSize: 24 },
    });
    renderPage('/admin/products?q=khongco');
    expect(await screen.findByText('Không tìm thấy sản phẩm phù hợp bộ lọc hiện tại.')).toBeVisible();
    expect(screen.getByText('Không tải được danh mục. Danh sách sản phẩm vẫn dùng được.')).toBeVisible();
    const clearButtons = screen.getAllByRole('button', { name: 'Xóa bộ lọc' });
    expect(clearButtons).toHaveLength(2);
    await userEvent.click(clearButtons[1]!);
    expect(await screen.findByText('Chưa có sản phẩm nào. Hãy tạo sản phẩm nháp đầu tiên.')).toBeVisible();
  });

  it('offers retry after a failed list request', async () => {
    const request = vi.spyOn(client, 'request').mockImplementation(async (path: string) => {
      if (path === '/admin/categories') return [activeCategory];
      if (path.startsWith('/admin/products')) throw new client.ApiError('NETWORK_ERROR', 'Chưa tải được sản phẩm.', 0);
      throw new Error(`Unexpected request: ${path}`);
    });
    renderPage();
    expect(await screen.findByText('Chưa tải được sản phẩm.')).toBeVisible();
    request.mockImplementation(async (path: string) => {
      if (path === '/admin/categories') return [activeCategory];
      if (path.startsWith('/admin/products')) return { items: [product], total: 1, page: 1, pageSize: 24 };
      throw new Error(`Unexpected request: ${path}`);
    });
    await userEvent.click(screen.getByRole('button', { name: 'Tải lại sản phẩm' }));
    expect(await screen.findByRole('heading', { name: product.name })).toBeVisible();
  });

  it('rejects malformed page parameters without querying products or categories', async () => {
    const request = stubRequests();
    renderPage('/admin/products?page=abc');
    expect(await screen.findByText('Số trang không hợp lệ.')).toBeVisible();
    expect(request).not.toHaveBeenCalled();
    await userEvent.click(screen.getByRole('button', { name: 'Về trang đầu' }));
    await screen.findByText('Chưa có sản phẩm nào. Hãy tạo sản phẩm nháp đầu tiên.');
  });

  it.each([
    '/admin/products?status=BOGUS',
    '/admin/products?categoryId=not-a-uuid',
    '/admin/products?sort=oldest',
    `/admin/products?q=${'a'.repeat(81)}`,
  ])('rejects invalid filter URL %s without making API calls and recovers on clear', async (badPath) => {
    const request = stubRequests();
    renderPage(badPath);
    expect(await screen.findByText('Bộ lọc không hợp lệ.')).toBeVisible();
    expect(request).not.toHaveBeenCalled();
    await userEvent.click(screen.getByRole('button', { name: 'Xóa bộ lọc' }));
    await screen.findByText('Chưa có sản phẩm nào. Hãy tạo sản phẩm nháp đầu tiên.');
    expect(request).toHaveBeenCalledWith('/admin/products?page=1&pageSize=24');
  });

  it.each([null, { ...admin, role: 'CUSTOMER' } satisfies User])('protects product listing for a guest/customer', async (user) => {
    const request = vi.spyOn(client, 'request');
    renderPage('/admin/products', user);
    expect(await screen.findByRole('heading', { name: user ? 'Tài khoản của bạn' : 'Chào bạn trở lại' })).toBeVisible();
    expect(request).not.toHaveBeenCalled();
  });
});
