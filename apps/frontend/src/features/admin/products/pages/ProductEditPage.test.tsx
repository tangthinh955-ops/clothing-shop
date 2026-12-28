import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { App } from '../../../../app/App';
import { authApi, type User } from '../../../auth/api/auth.api';
import { inventoryKey } from '../../inventory/api/inventory.api';
import * as client from '../../../../shared/api/client';

const admin: User = { id: 'admin-product', email: 'product@example.test', name: 'Admin thử', role: 'ADMIN', emailVerified: true };
const category = { id: 'category-test', name: 'Áo', slug: 'ao', active: true, version: 1 };
// Response mock keeps admin-only extras (inventory/available) to prove they are never sent back in the PATCH body.
const detail = { id: 'product-test', name: 'Áo cotton', slug: 'ao-cotton', description: 'Cotton mềm', categoryId: category.id,
  category: { id: category.id, name: 'Áo', slug: 'ao' }, priceFrom: 250000, status: 'DRAFT', version: 3, images: [],
  variants: [{ id: 'variant-test', sku: 'COTTON-M', size: 'M', color: 'đen', price: 250000, active: true, available: 0,
    inventory: { onHand: 0, reserved: 0 } }] };
const expectedPatchBody = { name: 'Áo cotton đã sửa', slug: 'ao-cotton', description: 'Mô tả mới', categoryId: category.id, expectedVersion: 3,
  variants: [{ id: 'variant-test', sku: 'COTTON-M', size: 'M', color: 'đen', price: 250000, active: true }] };

const withImage = { ...detail, images: [{ id: 'asset-1', url: '/api/v1/admin/uploads/images/asset-1' }] };

afterEach(() => vi.restoreAllMocks());

function stubApi() {
  const stubs: Record<string, unknown> = { categories: [category], detail, patch: { ...detail, version: 4 },
    list: { items: [], page: 1, pageSize: 24, total: 0 },
    upload: { id: 'asset-new', width: 300, height: 400, url: '/api/v1/admin/uploads/images/asset-new' },
    images: { ...detail, version: 4, images: [{ id: 'asset-new', url: '/api/v1/admin/uploads/images/asset-new' }] },
    publish: { ...withImage, status: 'PUBLISHED', version: 4 }, hide: { ...withImage, status: 'HIDDEN', version: 5 } };
  const spy = vi.spyOn(client, 'request').mockImplementation(async (path: string, options?: client.RequestOptions) => {
    const respond = (value: unknown) => { if (value instanceof Error) throw value; return value; };
    if (path === '/admin/categories') return respond(stubs.categories);
    if (path === '/admin/uploads/images' && options?.method === 'POST') return respond(stubs.upload);
    if (path === '/admin/products/product-test/images' && options?.method === 'PUT') return respond(stubs.images);
    if (path === '/admin/products/product-test/publish' && options?.method === 'POST') return respond(stubs.publish);
    if (path === '/admin/products/product-test/hide' && options?.method === 'POST') return respond(stubs.hide);
    if (path === '/admin/products/product-test' && options?.method === 'PATCH') return respond(stubs.patch);
    if (path === '/admin/products/product-test') return respond(stubs.detail);
    if (path.startsWith('/admin/products?page=')) return respond(stubs.list);
    throw new Error(`Unexpected request ${options?.method ?? 'GET'} ${path}`);
  });
  return { spy, stubs };
}

function renderPage(user: User | null = admin) {
  vi.spyOn(authApi, 'me').mockResolvedValue(user);
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(<QueryClientProvider client={queryClient}>
    <MemoryRouter initialEntries={['/admin/products/product-test']}><App /></MemoryRouter>
  </QueryClientProvider>);
  return queryClient;
}

describe('edit a draft product', () => {
  it('pre-fills saved data and variants, and sends only the update DTO with the captured version', async () => {
    const { spy, stubs } = stubApi();
    stubs.patch = { ...detail, name: 'Áo cotton đã sửa', version: 4 };
    stubs.list = { items: [stubs.patch], page: 1, pageSize: 24, total: 1 };
    renderPage();
    expect(await screen.findByLabelText('Tên sản phẩm')).toHaveValue('Áo cotton');
    expect(screen.getByLabelText('Đường dẫn sản phẩm')).toHaveValue('ao-cotton');
    expect(screen.getByLabelText('Danh mục')).toHaveValue(category.id);
    expect(screen.getByLabelText('Mô tả')).toHaveValue('Cotton mềm');
    expect(screen.getByLabelText('Giá bán (VND)')).toHaveValue('250000');
    expect(screen.getByLabelText('Màu 1')).toHaveValue('đen');
    expect(
      within(screen.getByRole('group', { name: 'Chọn size cho màu 1' })).getByRole('button', { name: 'M' }),
    ).toHaveAttribute('aria-pressed', 'true');
    await userEvent.click(screen.getByRole('button', { name: 'Xem / sửa mã SKU (1 size)' }));
    expect(screen.getByLabelText('SKU đen - M')).toHaveValue('COTTON-M');
    fireEvent.change(screen.getByLabelText('Tên sản phẩm'), { target: { value: expectedPatchBody.name } });
    fireEvent.change(screen.getByLabelText('Mô tả'), { target: { value: expectedPatchBody.description } });
    await userEvent.click(screen.getByRole('button', { name: 'Lưu thay đổi' }));
    expect(await screen.findByText('Đã cập nhật sản phẩm “Áo cotton đã sửa”.')).toBeVisible();
    expect(await screen.findByRole('heading', { name: 'Áo cotton đã sửa' })).toBeVisible();
    const patch = spy.mock.calls.find(([, options]) => options?.method === 'PATCH');
    expect(patch?.[0]).toBe('/admin/products/product-test');
    expect(patch?.[1]?.body).toEqual(expectedPatchBody);
  });

  it('keeps input on conflict and network errors and never blames the slug alone', async () => {
    const { stubs } = stubApi();
    renderPage();
    const name = await screen.findByLabelText('Tên sản phẩm');
    fireEvent.change(name, { target: { value: 'Tên đang nhập' } });
    stubs.patch = new client.ApiError('CONFLICT', 'Trùng đường dẫn sản phẩm.', 409);
    await userEvent.click(screen.getByRole('button', { name: 'Lưu thay đổi' }));
    expect(await screen.findByText('Sản phẩm đã thay đổi, hoặc đường dẫn, SKU hoặc tổ hợp size/màu bị trùng. Hãy tải dữ liệu mới, kiểm tra lại rồi thử lại.'))
      .toBeVisible();
    expect(screen.getByLabelText('Tên sản phẩm')).toHaveValue('Tên đang nhập');
    expect(screen.getByLabelText('Đường dẫn sản phẩm')).not.toHaveAttribute('aria-invalid', 'true');
    stubs.patch = new client.ApiError('NETWORK_ERROR', 'Không thể kết nối. Vui lòng kiểm tra mạng và thử lại.', 0);
    await userEvent.click(screen.getByRole('button', { name: 'Lưu thay đổi' }));
    expect(await screen.findByText('Không thể kết nối. Vui lòng kiểm tra mạng và thử lại.')).toBeVisible();
    expect(screen.getByLabelText('Tên sản phẩm')).toHaveValue('Tên đang nhập');
  });

  it('blocks duplicate submits in the same tick and re-enables the form after failure', async () => {
    const { spy, stubs } = stubApi();
    renderPage();
    await screen.findByLabelText('Tên sản phẩm');
    let fail: (error: Error) => void = () => { throw new Error('Request not started'); };
    stubs.patch = new Promise((_resolve, reject) => { fail = reject; });
    const form = screen.getByRole('form', { name: 'Sửa sản phẩm nháp' });
    fireEvent.submit(form);
    fireEvent.submit(form);
    expect(screen.getByRole('button', { name: 'Đang lưu…' })).toBeDisabled();
    expect(screen.getByLabelText('Tên sản phẩm')).toBeDisabled();
    expect(screen.getByLabelText('Giá bán (VND)')).toBeDisabled();
    expect(screen.getByLabelText('Màu 1')).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Thêm màu khác' })).toBeDisabled();
    await waitFor(() => expect(spy.mock.calls.filter(([, options]) => options?.method === 'PATCH')).toHaveLength(1));
    await act(async () => { fail(new client.ApiError('NETWORK_ERROR', 'Không thể kết nối.', 0)); });
    expect(await screen.findByText('Không thể kết nối.')).toBeVisible();
    expect(screen.getByRole('button', { name: 'Lưu thay đổi' })).toBeEnabled();
    expect(screen.getByLabelText('Tên sản phẩm')).toHaveValue('Áo cotton');
  });

  it('locks saving and input until an explicit reload completes, then uses the reloaded version', async () => {
    const { spy, stubs } = stubApi();
    renderPage();
    fireEvent.change(await screen.findByLabelText('Tên sản phẩm'), { target: { value: 'Bản chưa lưu' } });
    let finishReload: (value: unknown) => void = () => { throw new Error('Reload not started'); };
    stubs.detail = new Promise((resolve) => { finishReload = resolve; });
    await userEvent.click(screen.getByRole('button', { name: 'Tải dữ liệu mới' }));
    expect(screen.getByLabelText('Tên sản phẩm')).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Lưu thay đổi' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Tải dữ liệu mới' })).toBeDisabled();
    await act(async () => { fireEvent.submit(screen.getByRole('form', { name: 'Sửa sản phẩm nháp' })); });
    expect(spy.mock.calls.filter(([, options]) => options?.method === 'PATCH')).toHaveLength(0);
    await act(async () => { finishReload({ ...detail, name: 'Bản tải mới', version: 9 }); });
    await waitFor(() => expect(screen.getByLabelText('Tên sản phẩm')).toHaveValue('Bản tải mới'));
    expect(screen.getByRole('button', { name: 'Lưu thay đổi' })).toBeEnabled();
    await userEvent.click(screen.getByRole('button', { name: 'Lưu thay đổi' }));
    await waitFor(() => {
      const patch = spy.mock.calls.find(([, options]) => options?.method === 'PATCH');
      expect(patch?.[1]?.body).toMatchObject({ name: 'Bản tải mới', expectedVersion: 9 });
    });
  });

  it('keeps reload and input locked through a pending save, even if cached detail updates', async () => {
    const { spy, stubs } = stubApi();
    const queryClient = renderPage();
    fireEvent.change(await screen.findByLabelText('Tên sản phẩm'), { target: { value: 'Bản đang lưu' } });
    let failSave: (error: Error) => void = () => { throw new Error('Save not started'); };
    stubs.patch = new Promise((_resolve, reject) => { failSave = reject; });
    await act(async () => { fireEvent.submit(screen.getByRole('form', { name: 'Sửa sản phẩm nháp' })); });
    await waitFor(() => expect(spy.mock.calls.filter(([, options]) => options?.method === 'PATCH')).toHaveLength(1));
    expect(screen.getByRole('button', { name: 'Tải dữ liệu mới' })).toBeDisabled();
    const reads = spy.mock.calls.filter(([path, options]) => path === '/admin/products/product-test' && !options?.method).length;
    fireEvent.click(screen.getByRole('button', { name: 'Tải dữ liệu mới' }));
    await act(async () => { queryClient.setQueryData(['admin-products', 'detail', 'product-test'], { ...detail, name: 'Dữ liệu nền', version: 9 }); });
    expect(spy.mock.calls.filter(([path, options]) => path === '/admin/products/product-test' && !options?.method)).toHaveLength(reads);
    expect(screen.getByLabelText('Tên sản phẩm')).toHaveValue('Bản đang lưu');
    expect(screen.getByLabelText('Tên sản phẩm')).toBeDisabled();
    await act(async () => { failSave(new client.ApiError('NETWORK_ERROR', 'Lưu thất bại, hãy thử lại.', 0)); });
    expect(await screen.findByText('Lưu thất bại, hãy thử lại.')).toBeVisible();
    expect(screen.getByLabelText('Tên sản phẩm')).toHaveValue('Bản đang lưu');
    expect(screen.getByRole('button', { name: 'Lưu thay đổi' })).toBeEnabled();
    expect(screen.getByRole('button', { name: 'Tải dữ liệu mới' })).toBeEnabled();
  });

  it('does not rebase the captured version when a background refetch returns newer data', async () => {
    const { spy, stubs } = stubApi();
    const queryClient = renderPage();
    fireEvent.change(await screen.findByLabelText('Tên sản phẩm'), { target: { value: 'Bản đang nhập' } });
    stubs.detail = { ...detail, name: 'Bản mới trên server', version: 9 };
    await act(async () => { await queryClient.invalidateQueries({ queryKey: ['admin-products'] }); });
    expect(screen.getByLabelText('Tên sản phẩm')).toHaveValue('Bản đang nhập');
    expect(screen.queryByText('Bản mới trên server')).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Lưu thay đổi' }));
    await waitFor(() => {
      const patch = spy.mock.calls.find(([, options]) => options?.method === 'PATCH');
      expect((patch?.[1]?.body as Record<string, unknown>)?.['expectedVersion']).toBe(3);
      expect((patch?.[1]?.body as Record<string, unknown>)?.['name']).toBe('Bản đang nhập');
    });
  });

  it('attaches an image with the captured version, then saves info with the version returned by that image save', async () => {
    const { spy, stubs } = stubApi();
    renderPage();
    fireEvent.change(await screen.findByLabelText('Tên sản phẩm'), { target: { value: 'Bản đang nhập' } });
    await userEvent.upload(screen.getByLabelText('Tải ảnh sản phẩm'), new File(['png'], 'ao.png', { type: 'image/png' }));
    let finishImages: (value: unknown) => void = () => { throw new Error('Image save not started'); };
    stubs.images = new Promise((resolve) => { finishImages = resolve; });
    await userEvent.click(await screen.findByRole('button', { name: 'Lưu thứ tự ảnh' }));
    const put = spy.mock.calls.find(([, options]) => options?.method === 'PUT');
    expect(put?.[0]).toBe('/admin/products/product-test/images');
    expect(put?.[1]?.body).toEqual({ assetIds: ['asset-new'], expectedVersion: 3 });
    expect(screen.getByRole('button', { name: 'Lưu thay đổi' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Tải dữ liệu mới' })).toBeDisabled();
    await act(async () => {
      finishImages({ ...detail, version: 4, images: [{ id: 'asset-new', url: '/api/v1/admin/uploads/images/asset-new' }] });
    });
    expect(await screen.findByText('Đã lưu ảnh sản phẩm.')).toBeVisible();
    expect(screen.getByRole('img', { name: 'Ảnh 1 của Áo cotton' })).toBeVisible();
    expect(screen.getByLabelText('Tên sản phẩm')).toHaveValue('Bản đang nhập');
    await userEvent.click(screen.getByRole('button', { name: 'Lưu thay đổi' }));
    await waitFor(() => {
      const patch = spy.mock.calls.find(([, options]) => options?.method === 'PATCH');
      expect(patch?.[1]?.body).toMatchObject({ name: 'Bản đang nhập', expectedVersion: 4 });
    });
  });

  it('publishes and hides with the captured version and keeps editing, saving with the version those changes returned', async () => {
    const { spy, stubs } = stubApi();
    stubs.detail = withImage;
    renderPage();
    await screen.findByLabelText('Tên sản phẩm');
    await userEvent.click(await screen.findByRole('button', { name: 'Xuất bản' }));
    expect(await screen.findByText('Đã xuất bản sản phẩm.')).toBeVisible();
    const publish = spy.mock.calls.find(([path]) => path === '/admin/products/product-test/publish');
    expect(publish?.[1]).toMatchObject({ method: 'POST', body: { expectedVersion: 3 } });
    expect(screen.getByRole('heading', { name: 'Sửa sản phẩm đang bán', level: 1 })).toBeVisible();
    expect(screen.getByLabelText('Tên sản phẩm')).toBeVisible();
    await userEvent.click(screen.getByRole('button', { name: 'Ẩn sản phẩm' }));
    expect(await screen.findByText('Đã ẩn sản phẩm.')).toBeVisible();
    const hide = spy.mock.calls.find(([path]) => path === '/admin/products/product-test/hide');
    expect(hide?.[1]).toMatchObject({ method: 'POST', body: { expectedVersion: 4 } });
    expect(screen.getByRole('heading', { name: 'Sửa sản phẩm đã ẩn', level: 1 })).toBeVisible();
    fireEvent.change(screen.getByLabelText('Tên sản phẩm'), { target: { value: 'Áo cotton sửa sau khi ẩn' } });
    await userEvent.click(screen.getByRole('button', { name: 'Lưu thay đổi' }));
    await waitFor(() => {
      const patch = spy.mock.calls.find(([, options]) => options?.method === 'PATCH');
      expect((patch?.[1]?.body as Record<string, unknown>)?.['expectedVersion']).toBe(5);
    });
  });

  it('locks Xuất bản while product info is unsaved and unlocks when the edit is reverted', async () => {
    const { stubs } = stubApi();
    stubs.detail = withImage;
    renderPage();
    const name = await screen.findByLabelText('Tên sản phẩm');
    expect(await screen.findByRole('button', { name: 'Xuất bản' })).toBeEnabled();
    fireEvent.change(name, { target: { value: 'Tên chưa lưu' } });
    expect(screen.getByRole('button', { name: 'Xuất bản' })).toBeDisabled();
    expect(screen.getByText('Lưu hoặc hủy các thay đổi đang nhập trước khi xuất bản.')).toBeVisible();
    fireEvent.change(name, { target: { value: 'Áo cotton' } });
    expect(screen.getByRole('button', { name: 'Xuất bản' })).toBeEnabled();
  });

  it('locks Xuất bản while the image list has unsaved changes', async () => {
    const { stubs } = stubApi();
    stubs.detail = withImage;
    renderPage();
    await userEvent.click(await screen.findByRole('button', { name: 'Gỡ ảnh 1' }));
    expect(screen.getByRole('button', { name: 'Xuất bản' })).toBeDisabled();
    await userEvent.click(screen.getByRole('button', { name: 'Hủy thay đổi ảnh' }));
    expect(screen.getByRole('button', { name: 'Xuất bản' })).toBeEnabled();
  });

  it('keeps the draft when a background category refetch fails and recovers', async () => {
    const { stubs } = stubApi();
    const queryClient = renderPage();
    await screen.findByLabelText('Tên sản phẩm');
    fireEvent.change(screen.getByLabelText('Tên sản phẩm'), { target: { value: 'Bản đang nhập' } });
    stubs.categories = new client.ApiError('NETWORK_ERROR', 'Danh mục tạm thời mất kết nối.', 0);
    await act(async () => { await queryClient.invalidateQueries({ queryKey: ['admin-categories'] }); });
    expect(await screen.findByText('Danh mục tạm thời mất kết nối.')).toBeVisible();
    expect(screen.getByLabelText('Tên sản phẩm')).toHaveValue('Bản đang nhập');
    stubs.categories = [category];
    await userEvent.click(screen.getByRole('button', { name: 'Tải lại danh mục' }));
    await waitFor(() => expect(screen.queryByText('Danh mục tạm thời mất kết nối.')).not.toBeInTheDocument());
    expect(screen.getByLabelText('Tên sản phẩm')).toHaveValue('Bản đang nhập');
  });

  it('replaces the draft with the latest data only through Tải dữ liệu mới and saves with the new version', async () => {
    const { spy, stubs } = stubApi();
    renderPage();
    const name = await screen.findByLabelText('Tên sản phẩm');
    fireEvent.change(name, { target: { value: 'Chưa lưu' } });
    expect(spy.mock.calls.filter(([path, options]) => path === '/admin/products/product-test' && !options?.method)).toHaveLength(1);
    stubs.detail = { ...detail, name: 'Áo cotton bản mới', version: 9 };
    await userEvent.click(screen.getByRole('button', { name: 'Tải dữ liệu mới' }));
    await waitFor(() => expect(screen.getByLabelText('Tên sản phẩm')).toHaveValue('Áo cotton bản mới'));
    stubs.patch = { ...detail, version: 10 };
    await userEvent.click(screen.getByRole('button', { name: 'Lưu thay đổi' }));
    await waitFor(() => {
      const patch = spy.mock.calls.find(([, options]) => options?.method === 'PATCH');
      expect((patch?.[1]?.body as Record<string, unknown>)?.['expectedVersion']).toBe(9);
    });
  });

  it('keeps the draft when reloading the latest data fails', async () => {
    const { stubs } = stubApi();
    renderPage();
    const name = await screen.findByLabelText('Tên sản phẩm');
    fireEvent.change(name, { target: { value: 'Chưa lưu' } });
    stubs.detail = new client.ApiError('NETWORK_ERROR', 'Không thể kết nối.', 0);
    await userEvent.click(screen.getByRole('button', { name: 'Tải dữ liệu mới' }));
    expect(await screen.findByText('Không thể kết nối.')).toBeVisible();
    expect(screen.getByLabelText('Tên sản phẩm')).toHaveValue('Chưa lưu');
  });

  it('keeps editing with the live warning when the explicit reload finds the product published', async () => {
    const { stubs } = stubApi();
    renderPage();
    await screen.findByLabelText('Tên sản phẩm');
    stubs.detail = { ...withImage, name: 'Áo cotton đang bán', status: 'PUBLISHED', version: 7 };
    await userEvent.click(screen.getByRole('button', { name: 'Tải dữ liệu mới' }));
    expect(await screen.findByRole('heading', { name: 'Sửa sản phẩm đang bán', level: 1 })).toBeVisible();
    expect(screen.getByText(/Khách đang xem sản phẩm này: thay đổi hiển thị ngay khi lưu/)).toBeVisible();
    expect(screen.getByLabelText('Tên sản phẩm')).toHaveValue('Áo cotton đang bán');
  });

  it('edits a published product: live warning, images and form, saving with the captured version', async () => {
    const { spy, stubs } = stubApi();
    stubs.detail = { ...withImage, status: 'PUBLISHED' };
    stubs.patch = { ...withImage, status: 'PUBLISHED', name: 'Áo cotton đã sửa', version: 4 };
    renderPage();
    expect(await screen.findByRole('heading', { name: 'Sửa sản phẩm đang bán', level: 1 })).toBeVisible();
    expect(screen.getByText(/Đổi đường dẫn sẽ làm link cũ đã chia sẻ/)).toBeVisible();
    expect(screen.getByRole('button', { name: 'Gỡ ảnh 1' })).toBeVisible();
    fireEvent.change(screen.getByLabelText('Tên sản phẩm'), { target: { value: 'Áo cotton đã sửa' } });
    await userEvent.click(screen.getByRole('button', { name: 'Lưu thay đổi' }));
    expect(await screen.findByText('Đã cập nhật sản phẩm “Áo cotton đã sửa”.')).toBeVisible();
    const patch = spy.mock.calls.find(([, options]) => options?.method === 'PATCH');
    expect((patch?.[1]?.body as Record<string, unknown>)?.['expectedVersion']).toBe(3);
  });

  it('shows the publish-rule reason as is when saving a published product breaks it', async () => {
    const { stubs } = stubApi();
    stubs.detail = { ...withImage, status: 'PUBLISHED' };
    stubs.patch = new client.ApiError('PUBLISH_RULE', 'Sản phẩm đang xuất bản cần danh mục và biến thể đang bật.', 409);
    renderPage();
    await screen.findByLabelText('Tên sản phẩm');
    await userEvent.click(screen.getByRole('button', { name: 'Lưu thay đổi' }));
    expect(await screen.findByText('Sản phẩm đang xuất bản cần danh mục và biến thể đang bật.')).toBeVisible();
    expect(screen.queryByText(/Sản phẩm đã thay đổi, hoặc đường dẫn/)).not.toBeInTheDocument();
  });

  it('notes that a hidden product stays off the shop until it is published again', async () => {
    const { stubs } = stubApi();
    stubs.detail = { ...withImage, status: 'HIDDEN' };
    renderPage();
    expect(await screen.findByRole('heading', { name: 'Sửa sản phẩm đã ẩn', level: 1 })).toBeVisible();
    expect(screen.getByText(/Sản phẩm đang ẩn: khách chưa thấy thay đổi cho tới khi xuất bản lại/)).toBeVisible();
    expect(screen.getByLabelText('Tên sản phẩm')).toBeVisible();
  });

  it('offers retry when the product cannot be loaded', async () => {
    const { stubs } = stubApi();
    stubs.detail = new client.ApiError('NOT_FOUND', 'Không tìm thấy sản phẩm.', 404);
    renderPage();
    expect(await screen.findByText('Không tìm thấy sản phẩm.')).toBeVisible();
    stubs.detail = detail;
    await userEvent.click(screen.getByRole('button', { name: 'Tải lại sản phẩm' }));
    expect(await screen.findByLabelText('Tên sản phẩm')).toHaveValue('Áo cotton');
  });

  it('shows saved stock with Inventory link, tracks dirty when adding a size with initialStock, and invalidates inventory cache on save', async () => {
    const { spy, stubs } = stubApi();
    stubs.detail = {
      ...withImage,
      variants: [
        {
          id: 'variant-test',
          sku: 'COTTON-M',
          size: 'M',
          color: 'đen',
          price: 250000,
          active: true,
          available: 4,
          inventory: { onHand: 5, reserved: 1, version: 2 },
        },
      ],
    };
    const queryClient = renderPage();
    queryClient.setQueryData([...inventoryKey, '', '', 1], { items: [], total: 0, page: 1, pageSize: 24 });

    expect(await screen.findByText('Còn bán: 4')).toBeVisible();
    expect(screen.getByText('(Thực có 5 · Đang giữ 1)')).toBeVisible();
    expect(screen.getByRole('link', { name: 'Điều chỉnh kho COTTON-M' })).toHaveAttribute(
      'href',
      '/admin/inventory?variantId=variant-test',
    );
    expect(screen.getByRole('button', { name: 'Xuất bản' })).toBeEnabled();

    const sizeGroup = screen.getByRole('group', { name: 'Chọn size cho màu 1' });
    await userEvent.click(within(sizeGroup).getByRole('button', { name: 'L' }));
    fireEvent.change(screen.getByLabelText('SL đen - L'), { target: { value: '8' } });
    expect(screen.getByRole('button', { name: 'Xuất bản' })).toBeDisabled();

    await userEvent.click(screen.getByRole('button', { name: 'Lưu thay đổi' }));
    expect(await screen.findByText('Đã cập nhật sản phẩm “Áo cotton”.')).toBeVisible();
    const patch = spy.mock.calls.find(([, options]) => options?.method === 'PATCH');
    expect(patch?.[1]?.body).toEqual({
      name: 'Áo cotton',
      slug: 'ao-cotton',
      description: 'Cotton mềm',
      categoryId: category.id,
      expectedVersion: 3,
      variants: [
        { id: 'variant-test', sku: 'COTTON-M', size: 'M', color: 'đen', price: 250000, active: true },
        { sku: 'AO-COTTON-DEN-L', size: 'L', color: 'đen', price: 250000, active: true, initialStock: 8 },
      ],
    });
    expect(queryClient.getQueryState([...inventoryKey, '', '', 1])?.isInvalidated).toBe(true);
  });

  it.each([null, { ...admin, role: 'CUSTOMER' } satisfies User])('does not expose editing to a guest/customer', async (user) => {
    const spy = vi.spyOn(client, 'request');
    renderPage(user);
    expect(await screen.findByRole('heading', { name: user ? 'Tài khoản của bạn' : 'Chào bạn trở lại' })).toBeVisible();
    expect(spy.mock.calls.filter(([path]) => path === '/admin/products/product-test')).toHaveLength(0);
  });
});
