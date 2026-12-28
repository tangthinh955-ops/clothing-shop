import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { App } from '../../../../app/App';
import * as client from '../../../../shared/api/client';
import { authApi, type User } from '../../../auth/api/auth.api';
import { catalogApi } from '../../../catalog/api/catalog.api';
import { inventoryKey } from '../../inventory/api/inventory.api';

const admin: User = { id: 'admin-product', email: 'product@example.test', name: 'Admin thử', role: 'ADMIN', emailVerified: true };
const category = { id: 'category-test', name: 'Áo', slug: 'ao', active: true, version: 0 };
const product = {
  id: 'product-test',
  name: 'Áo cotton',
  slug: 'ao-cotton',
  description: 'Cotton mềm',
  categoryId: category.id,
  category,
  priceFrom: 250000,
  status: 'DRAFT',
  version: 0,
  images: [],
  variants: [{ id: 'variant-test', sku: 'COTTON-M', size: 'M', color: 'đen', price: 250000, active: true, available: 0 }],
};
afterEach(() => vi.restoreAllMocks());

function stubApi() {
  const stubs: Record<string, unknown> = {
    categories: [category],
    create: product,
    detail: product,
    list: { items: [product], total: 1, page: 1, pageSize: 24 },
  };
  const spy = vi.spyOn(client, 'request').mockImplementation(async (path: string, options?: client.RequestOptions) => {
    const respond = (value: unknown) => {
      if (value instanceof Error) throw value;
      return value;
    };
    if (path === '/admin/categories') return respond(stubs.categories);
    if (path === '/admin/products' && options?.method === 'POST') return respond(stubs.create);
    if (path === `/admin/products/${product.id}`) return respond(stubs.detail);
    if (path.startsWith('/admin/products?page=')) return respond(stubs.list);
    throw new Error(`Unexpected request ${options?.method ?? 'GET'} ${path}`);
  });
  return { spy, stubs };
}

function renderPage(user: User | null = admin) {
  // The store header loads category links on every page; these tests are not about them.
  vi.spyOn(catalogApi, 'categories').mockResolvedValue([]);
  vi.spyOn(authApi, 'me').mockResolvedValue(user);
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter initialEntries={['/admin/products/new']}><App /></MemoryRouter>
    </QueryClientProvider>,
  );
  return queryClient;
}

async function fillForm() {
  await screen.findByLabelText('Tên sản phẩm');
  // Bulk input keeps these form-flow tests fast; browser typing/native validation is covered by E2E.
  for (const [label, value] of [
    ['Tên sản phẩm', product.name],
    ['Đường dẫn sản phẩm', product.slug],
    ['Mô tả', product.description],
    ['Giá bán (VND)', '250000'],
    ['Màu 1', 'Đen'],
  ] as const) {
    fireEvent.change(screen.getByLabelText(label), { target: { value } });
  }
  await userEvent.click(screen.getByRole('button', { name: 'Xem / sửa mã SKU (1 size)' }));
  fireEvent.change(screen.getByLabelText('SKU Đen - M'), { target: { value: 'cotton-m' } });
}

describe('create a draft product', () => {
  it('loads categories, submits a variant with unified price, and navigates to the edit page', async () => {
    const { spy } = stubApi();
    renderPage();
    await fillForm();
    await userEvent.click(screen.getByRole('button', { name: 'Lưu sản phẩm' }));
    expect(
      await screen.findByText('Đã tạo sản phẩm nháp “Áo cotton”. Bạn có thể tải ảnh và xuất bản ngay tại đây.'),
    ).toBeVisible();
    expect(await screen.findByRole('heading', { name: 'Sửa sản phẩm nháp' })).toBeVisible();
    expect(spy).toHaveBeenCalledWith('/admin/products', {
      method: 'POST',
      body: {
        name: product.name,
        slug: product.slug,
        description: product.description,
        categoryId: category.id,
        variants: [{ sku: 'cotton-m', size: 'M', color: 'Đen', price: 250000, active: true }],
      },
    });
  });

  it('auto-fills slug and SKU from product name, color and size while stopping auto-slug after manual edit', async () => {
    stubApi();
    renderPage();
    await screen.findByLabelText('Tên sản phẩm');
    fireEvent.change(screen.getByLabelText('Tên sản phẩm'), { target: { value: 'Áo sơ mi lụa' } });
    expect(screen.getByLabelText('Đường dẫn sản phẩm')).toHaveValue('ao-so-mi-lua');

    await userEvent.click(screen.getByRole('button', { name: 'Xem / sửa mã SKU (1 size)' }));
    expect(screen.getByLabelText('SKU màu 1 - M')).toHaveValue('AO-SO-MI-LUA-M');

    fireEvent.change(screen.getByLabelText('Màu 1'), { target: { value: 'Trắng' } });
    expect(screen.getByLabelText('SKU Trắng - M')).toHaveValue('AO-SO-MI-LUA-TRANG-M');

    const sizeGroup = screen.getByRole('group', { name: 'Chọn size cho màu 1' });
    await userEvent.click(within(sizeGroup).getByRole('button', { name: 'S' }));
    await userEvent.click(within(sizeGroup).getByRole('button', { name: 'M' }));
    expect(screen.getByLabelText('SKU Trắng - S')).toHaveValue('AO-SO-MI-LUA-TRANG-S');

    fireEvent.change(screen.getByLabelText('Đường dẫn sản phẩm'), { target: { value: 'so-mi-lua' } });
    expect(screen.getByLabelText('SKU Trắng - S')).toHaveValue('SO-MI-LUA-TRANG-S');

    fireEvent.change(screen.getByLabelText('Tên sản phẩm'), { target: { value: 'Áo sơ mi mới' } });
    expect(screen.getByLabelText('Đường dẫn sản phẩm')).toHaveValue('so-mi-lua');
  });

  it('creates multiple colors and sizes with one unified price, preserves manual SKUs, and removes added colors cleanly', async () => {
    const multiProduct = {
      ...product,
      name: 'Áo thun mới',
      slug: 'ao-thun-moi',
      priceFrom: 199000,
      variants: [
        { id: 'v-1', sku: 'CUSTOM-M-01', size: 'M', color: 'đen', price: 199000, active: true, available: 0 },
        { id: 'v-2', sku: 'AO-THUN-MOI-DEN-L', size: 'L', color: 'đen', price: 199000, active: true, available: 0 },
        { id: 'v-3', sku: 'AO-THUN-MOI-TRANG-M', size: 'M', color: 'trắng', price: 199000, active: true, available: 0 },
      ],
    };
    const { spy, stubs } = stubApi();
    stubs.create = multiProduct;
    stubs.list = { items: [multiProduct], total: 1, page: 1, pageSize: 24 };
    renderPage();
    await screen.findByLabelText('Tên sản phẩm');
    expect(screen.queryByRole('button', { name: /Xóa màu/ })).not.toBeInTheDocument();

    fireEvent.change(screen.getByLabelText('Tên sản phẩm'), { target: { value: 'Áo thun trơn' } });
    fireEvent.change(screen.getByLabelText('Giá bán (VND)'), { target: { value: '199000' } });
    fireEvent.change(screen.getByLabelText('Màu 1'), { target: { value: 'Đen' } });

    const group1 = screen.getByRole('region', { name: 'Nhóm màu 1' });
    const group1Sizes = within(group1).getByRole('group', { name: 'Chọn size cho màu 1' });
    await userEvent.click(within(group1Sizes).getByRole('button', { name: 'S' }));
    await userEvent.click(within(group1Sizes).getByRole('button', { name: 'L' }));
    await userEvent.click(within(group1).getByRole('button', { name: 'Xem / sửa mã SKU (3 size)' }));
    expect(within(group1).getByLabelText('SKU Đen - S')).toHaveValue('AO-THUN-TRON-DEN-S');
    expect(within(group1).getByLabelText('SKU Đen - M')).toHaveValue('AO-THUN-TRON-DEN-M');
    expect(within(group1).getByLabelText('SKU Đen - L')).toHaveValue('AO-THUN-TRON-DEN-L');

    fireEvent.change(within(group1).getByLabelText('SKU Đen - M'), { target: { value: 'CUSTOM-M-01' } });
    // Toggle unsaved size S off -> removed immediately.
    await userEvent.click(within(group1Sizes).getByRole('button', { name: 'S' }));
    expect(within(group1).queryByLabelText('SKU Đen - S')).not.toBeInTheDocument();

    // Add a second color group -> inherits active sizes (M, L) from group 1.
    await userEvent.click(screen.getByRole('button', { name: 'Thêm màu khác' }));
    const group2 = screen.getByRole('region', { name: 'Nhóm màu 2' });
    fireEvent.change(within(group2).getByLabelText('Màu 2'), { target: { value: 'Trắng' } });
    await userEvent.click(within(group2).getByRole('button', { name: 'L' }));

    // Add a third color group and delete it.
    await userEvent.click(screen.getByRole('button', { name: 'Thêm màu khác' }));
    await userEvent.click(screen.getByRole('button', { name: 'Xóa màu 3' }));
    expect(screen.queryByRole('region', { name: 'Nhóm màu 3' })).not.toBeInTheDocument();

    // Changing name updates untouched SKUs across all groups while preserving manual SKU.
    fireEvent.change(screen.getByLabelText('Tên sản phẩm'), { target: { value: 'Áo thun mới' } });
    expect(within(group1).getByLabelText('SKU Đen - M')).toHaveValue('CUSTOM-M-01');
    expect(within(group1).getByLabelText('SKU Đen - L')).toHaveValue('AO-THUN-MOI-DEN-L');
    await userEvent.click(within(group2).getByRole('button', { name: 'Xem / sửa mã SKU (1 size)' }));
    expect(within(group2).getByLabelText('SKU Trắng - M')).toHaveValue('AO-THUN-MOI-TRANG-M');

    await userEvent.click(screen.getByRole('button', { name: 'Lưu sản phẩm' }));
    expect(
      await screen.findByText('Đã tạo sản phẩm nháp “Áo thun mới”. Bạn có thể tải ảnh và xuất bản ngay tại đây.'),
    ).toBeVisible();
    expect(spy).toHaveBeenCalledWith('/admin/products', {
      method: 'POST',
      body: {
        name: 'Áo thun mới',
        slug: 'ao-thun-moi',
        description: '',
        categoryId: category.id,
        variants: [
          { sku: 'CUSTOM-M-01', size: 'M', color: 'Đen', price: 199000, active: true },
          { sku: 'AO-THUN-MOI-DEN-L', size: 'L', color: 'Đen', price: 199000, active: true },
          { sku: 'AO-THUN-MOI-TRANG-M', size: 'M', color: 'Trắng', price: 199000, active: true },
        ],
      },
    });
  });

  it('shows category loading and a link to create a category when none exist', async () => {
    const { stubs } = stubApi();
    let finish: (value: unknown) => void = () => { throw new Error('Query not started'); };
    stubs.categories = new Promise((resolve) => { finish = resolve; });
    renderPage();
    expect(await screen.findByText('Đang tải danh mục…')).toBeVisible();
    await act(async () => { finish([]); });
    expect(await screen.findByText('Cần có danh mục trước khi tạo sản phẩm.')).toBeVisible();
    expect(screen.getByRole('link', { name: 'Quản lý danh mục' })).toHaveAttribute('href', '/admin/categories');
    expect(screen.queryByRole('button', { name: 'Lưu sản phẩm' })).not.toBeInTheDocument();
  });

  it('offers retry if loading categories fails', async () => {
    const { stubs } = stubApi();
    stubs.categories = new client.ApiError('NETWORK_ERROR', 'Không thể tải danh mục.', 0);
    renderPage();
    expect(await screen.findByText('Không thể tải danh mục.')).toBeVisible();
    stubs.categories = [category];
    await userEvent.click(screen.getByRole('button', { name: 'Tải lại danh mục' }));
    expect(await screen.findByLabelText('Tên sản phẩm')).toBeVisible();
  });

  it('preserves the draft when a background category refetch fails and recovers', async () => {
    const { stubs } = stubApi();
    const queryClient = renderPage();
    await fillForm();
    stubs.categories = new client.ApiError('NETWORK_ERROR', 'Danh mục tạm thời mất kết nối.', 0);
    await act(async () => { await queryClient.invalidateQueries({ queryKey: ['admin-categories'] }); });
    expect(await screen.findByText('Danh mục tạm thời mất kết nối.')).toBeVisible();
    expect(screen.getByLabelText('Tên sản phẩm')).toHaveValue(product.name);
    expect(screen.getByLabelText('SKU Đen - M')).toHaveValue('cotton-m');
    stubs.categories = [category];
    await userEvent.click(screen.getByRole('button', { name: 'Tải lại danh mục' }));
    await waitFor(() => expect(screen.queryByText('Danh mục tạm thời mất kết nối.')).not.toBeInTheDocument());
    expect(screen.getByLabelText('Tên sản phẩm')).toHaveValue(product.name);
  });

  it('retains all entered values after a conflict and auto-expands SKU panel on nested validation error', async () => {
    const { stubs } = stubApi();
    renderPage();
    await fillForm();
    stubs.create = new client.ApiError('CONFLICT', 'SKU hoặc đường dẫn đã được sử dụng.', 409);
    await userEvent.click(screen.getByRole('button', { name: 'Lưu sản phẩm' }));
    expect(await screen.findByText('SKU hoặc đường dẫn đã được sử dụng.')).toBeVisible();
    expect(screen.getByLabelText('Tên sản phẩm')).toHaveValue(product.name);
    expect(screen.getByLabelText('SKU Đen - M')).toHaveValue('cotton-m');

    // Collapse SKU panel, then trigger a server 400 SKU error to prove it auto-expands.
    await userEvent.click(screen.getByRole('button', { name: 'Xem / sửa mã SKU (1 size)' }));
    expect(screen.queryByLabelText('SKU Đen - M')).not.toBeInTheDocument();

    stubs.create = new client.ApiError('VALIDATION_ERROR', 'Thông tin chưa hợp lệ.', 400, [
      { field: 'variants.0.sku', message: 'SKU không hợp lệ.' },
    ]);
    await userEvent.click(screen.getByRole('button', { name: 'Lưu sản phẩm' }));
    expect(await screen.findByText('SKU không hợp lệ.')).toBeVisible();
    expect(screen.getByLabelText('SKU Đen - M')).toHaveAttribute('aria-invalid', 'true');
  });

  it('rejects non-integer VND values before making a create request', async () => {
    const { spy } = stubApi();
    renderPage();
    await fillForm();
    fireEvent.change(screen.getByLabelText('Giá bán (VND)'), { target: { value: '1.5' } });
    fireEvent.submit(screen.getByRole('form', { name: 'Tạo sản phẩm nháp' }));
    expect(await screen.findByText('Giá phải là số nguyên từ 1 đến 100.000.000 VND.')).toBeVisible();
    expect(spy.mock.calls.filter(([, options]) => options?.method === 'POST')).toHaveLength(0);
  });

  it('blocks same-tick duplicate submits and preserves input after a network error', async () => {
    const { spy, stubs } = stubApi();
    let fail: (error: Error) => void = () => { throw new Error('Request not started'); };
    stubs.create = new Promise((_resolve, reject) => { fail = reject; });
    renderPage();
    await fillForm();
    const form = screen.getByRole('form', { name: 'Tạo sản phẩm nháp' });
    fireEvent.submit(form);
    fireEvent.submit(form);
    expect(screen.getByRole('button', { name: 'Đang lưu…' })).toBeDisabled();
    expect(screen.getByLabelText('Giá bán (VND)')).toBeDisabled();
    expect(screen.getByLabelText('SL Đen - M')).toBeDisabled();
    expect(screen.getByLabelText('SKU Đen - M')).toBeDisabled();
    await waitFor(() => expect(spy.mock.calls.filter(([, options]) => options?.method === 'POST')).toHaveLength(1));
    await act(async () => { fail(new client.ApiError('NETWORK_ERROR', 'Không thể kết nối.', 0)); });
    expect(await screen.findByText('Không thể kết nối.')).toBeVisible();
    expect(screen.getByLabelText('Tên sản phẩm')).toHaveValue(product.name);
    expect(screen.getByRole('button', { name: 'Lưu sản phẩm' })).toBeEnabled();
  });

  it('submits initialStock only for sizes > 0 and invalidates the inventory cache after creating', async () => {
    const { spy } = stubApi();
    const queryClient = renderPage();
    queryClient.setQueryData([...inventoryKey, '', '', 1], { items: [], total: 0, page: 1, pageSize: 24 });
    await screen.findByLabelText('Tên sản phẩm');

    fireEvent.change(screen.getByLabelText('Tên sản phẩm'), { target: { value: product.name } });
    fireEvent.change(screen.getByLabelText('Giá bán (VND)'), { target: { value: '250000' } });
    fireEvent.change(screen.getByLabelText('Màu 1'), { target: { value: 'Đen' } });

    const sizeGroup = screen.getByRole('group', { name: 'Chọn size cho màu 1' });
    await userEvent.click(within(sizeGroup).getByRole('button', { name: 'S' }));

    expect(screen.getByLabelText('SL Đen - S')).toHaveValue('0');
    expect(screen.getByLabelText('SL Đen - M')).toHaveValue('0');
    fireEvent.change(screen.getByLabelText('SL Đen - M'), { target: { value: '15' } });

    await userEvent.click(screen.getByRole('button', { name: 'Lưu sản phẩm' }));
    expect(
      await screen.findByText('Đã tạo sản phẩm nháp “Áo cotton”. Bạn có thể tải ảnh và xuất bản ngay tại đây.'),
    ).toBeVisible();

    expect(spy).toHaveBeenCalledWith('/admin/products', {
      method: 'POST',
      body: {
        name: product.name,
        slug: product.slug,
        description: '',
        categoryId: category.id,
        variants: [
          { sku: 'AO-COTTON-DEN-S', size: 'S', color: 'Đen', price: 250000, active: true },
          { sku: 'AO-COTTON-DEN-M', size: 'M', color: 'Đen', price: 250000, active: true, initialStock: 15 },
        ],
      },
    });
    expect(queryClient.getQueryState([...inventoryKey, '', '', 1])?.isInvalidated).toBe(true);
  });

  it('rejects invalid initialStock before creating and maps server initialStock field errors', async () => {
    const { spy, stubs } = stubApi();
    renderPage();
    await fillForm();

    fireEvent.change(screen.getByLabelText('SL Đen - M'), { target: { value: '1.5' } });
    fireEvent.submit(screen.getByRole('form', { name: 'Tạo sản phẩm nháp' }));
    expect(await screen.findByText('Số lượng phải là số nguyên từ 0 đến 1.000.000.')).toBeVisible();
    expect(screen.getByLabelText('SL Đen - M')).toHaveAttribute('aria-invalid', 'true');
    expect(spy.mock.calls.filter(([, options]) => options?.method === 'POST')).toHaveLength(0);

    fireEvent.change(screen.getByLabelText('SL Đen - M'), { target: { value: '12' } });
    stubs.create = new client.ApiError('VALIDATION_ERROR', 'Thông tin chưa hợp lệ.', 400, [
      { field: 'variants.0.initialStock', message: 'Tồn ban đầu không hợp lệ.' },
    ]);
    await userEvent.click(screen.getByRole('button', { name: 'Lưu sản phẩm' }));
    expect(await screen.findByText('Tồn ban đầu không hợp lệ.')).toBeVisible();
    expect(screen.getByLabelText('SL Đen - M')).toHaveAttribute('aria-invalid', 'true');
  });

  it.each([null, { ...admin, role: 'CUSTOMER' } satisfies User])('does not expose creation to a guest/customer', async (user) => {
    const request = vi.spyOn(client, 'request');
    renderPage(user);
    expect(await screen.findByRole('heading', { name: user ? 'Tài khoản của bạn' : 'Chào bạn trở lại' })).toBeVisible();
    expect(request).not.toHaveBeenCalledWith('/admin/categories');
  });
});
