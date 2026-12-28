import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { App } from '../../../../app/App';
import * as client from '../../../../shared/api/client';
import { authApi, type User } from '../../../auth/api/auth.api';
import { catalogApi } from '../../../catalog/api/catalog.api';

const admin: User = { id: 'ig-admin', name: 'Admin', email: 'ig-admin@example.test', role: 'ADMIN', emailVerified: true };

const productsFixture = [
  {
    id: 'prod-1',
    name: 'Áo thun Instagram',
    slug: 'ao-thun-instagram',
    description: '',
    categoryId: 'cat-1',
    category: { id: 'cat-1', name: 'Áo', slug: 'ao' },
    priceFrom: 250000,
    status: 'PUBLISHED',
    version: 1,
    images: [],
    variants: [
      { id: 'var-1', sku: 'IG-M-DEN', size: 'M', color: 'Đen', price: 250000, active: true, available: 3 },
      { id: 'var-2', sku: 'IG-L-TRANG', size: 'L', color: 'Trắng', price: 260000, active: true, available: 0 },
      { id: 'var-3', sku: 'IG-S-XANH', size: 'S', color: 'Xanh', price: 240000, active: false, available: 5 },
    ],
  },
];

const settingsFixture = {
  shippingFeeVnd: 30000,
  bankDeadlineMinutes: 120,
  bankName: null,
  bankBin: null,
  bankAccountNumber: null,
  bankAccountName: null,
  version: 1,
};

afterEach(() => {
  vi.restoreAllMocks();
});

type Answer = (url: string, options?: client.RequestOptions) => Promise<unknown>;

function renderCreatePage(answer: Answer) {
  vi.spyOn(catalogApi, 'categories').mockResolvedValue([]);
  vi.spyOn(authApi, 'me').mockResolvedValue(admin);
  const request = vi.spyOn(client, 'request').mockImplementation((url: string, options?: client.RequestOptions) => {
    if (url === '/admin/access') return Promise.resolve({ allowed: true });
    if (url.startsWith('/admin/products?')) return Promise.resolve({ items: productsFixture, page: 1, pageSize: 24, total: 1 });
    if (url === '/admin/settings') return Promise.resolve(settingsFixture);
    return answer(url, options);
  });

  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter initialEntries={['/admin/orders/new']}>
        <App />
      </MemoryRouter>
    </QueryClientProvider>,
  );

  return request;
}

async function fillValidCustomerForm(user: ReturnType<typeof userEvent.setup>) {
  await user.type(screen.getByLabelText(/Họ tên người nhận/), 'Trần Instagram');
  await user.type(screen.getByLabelText(/Số điện thoại/), '0909111222');
  await user.type(screen.getByLabelText(/Tỉnh \/ Thành phố/), 'TP. Hồ Chí Minh');
  await user.type(screen.getByLabelText(/Phường \/ Xã/), 'Phường Bến Nghé');
  await user.type(screen.getByLabelText(/Địa chỉ chi tiết/), '123 Lê Lợi');
}

describe('AdminInstagramOrderCreatePage', () => {
  it('searches published products, shows only active in-stock variants, and manages selected quantity', async () => {
    const user = userEvent.setup();
    const request = renderCreatePage(() => Promise.resolve({}));

    expect(await screen.findByRole('heading', { name: 'Tạo đơn Instagram', level: 1 })).toBeVisible();
    const pickerList = await screen.findByRole('list', { name: 'Danh sách biến thể còn hàng' });
    expect(within(pickerList).getByText(/IG-M-DEN/)).toBeVisible();
    expect(within(pickerList).queryByText(/IG-L-TRANG/)).not.toBeInTheDocument();
    expect(within(pickerList).queryByText(/IG-S-XANH/)).not.toBeInTheDocument();

    await user.type(screen.getByLabelText('Tìm sản phẩm theo tên hoặc SKU'), 'IG-M');
    await waitFor(() => {
      expect(request).toHaveBeenCalledWith(expect.stringContaining('q=IG-M'));
    });

    await user.click(screen.getByRole('button', { name: 'Thêm IG-M-DEN' }));
    const selectedList = screen.getByRole('list', { name: 'Sản phẩm đã chọn' });
    expect(within(selectedList).getByText('Áo thun Instagram')).toBeVisible();
    expect(screen.getByLabelText('Số lượng IG-M-DEN')).toHaveValue('1');

    await user.click(screen.getByRole('button', { name: 'Tăng số lượng IG-M-DEN' }));
    expect(screen.getByLabelText('Số lượng IG-M-DEN')).toHaveValue('2');

    await user.click(screen.getByRole('button', { name: 'Giảm số lượng IG-M-DEN' }));
    expect(screen.getByLabelText('Số lượng IG-M-DEN')).toHaveValue('1');
  });

  it('validates required fields without submitting', async () => {
    const user = userEvent.setup();
    const request = renderCreatePage(() => Promise.resolve({}));

    await screen.findByRole('button', { name: 'Thêm IG-M-DEN' });
    await user.click(screen.getByRole('button', { name: 'Tạo đơn Instagram' }));

    expect(screen.getByText('Chọn ít nhất một sản phẩm còn hàng.')).toBeVisible();
    expect(screen.getByText('Nhập họ tên người nhận (ít nhất 2 ký tự).')).toBeVisible();
    expect(screen.getByText('Số điện thoại Việt Nam chưa hợp lệ.')).toBeVisible();
    expect(screen.getByText('Nhập tỉnh / thành phố (ít nhất 2 ký tự).')).toBeVisible();
    expect(screen.getByText('Nhập phường / xã (ít nhất 2 ký tự).')).toBeVisible();
    expect(screen.getByText('Nhập địa chỉ chi tiết (ít nhất 2 ký tự).')).toBeVisible();
    expect(request.mock.calls.filter(([url]) => url === '/admin/orders/instagram')).toHaveLength(0);
  });

  it('submits POST /admin/orders/instagram with Idempotency-Key and shows lookupToken copy banner on detail', async () => {
    const user = userEvent.setup();
    const writeText = vi.fn().mockResolvedValue(undefined);
    vi.stubGlobal('navigator', { ...navigator, clipboard: { writeText } });

    const createdDetail = {
      id: 'order-ig-1',
      code: 'IGORDER12345',
      status: 'PENDING',
      source: 'INSTAGRAM',
      method: 'COD',
      currency: 'VND',
      version: 0,
      createdAt: '2026-12-01T03:00:00.000Z',
      bankDeadlineAt: null,
      trackingNumber: null,
      deliveredAt: null,
      cancelledAt: null,
      cancelReason: null,
      recipient: { name: 'Trần Instagram', phone: '0909111222', email: null },
      address: { province: 'TP. Hồ Chí Minh', district: '', ward: 'Phường Bến Nghé', addressLine: '123 Lê Lợi' },
      customerNote: null,
      subtotalVnd: 250000,
      shippingFeeVnd: 30000,
      totalVnd: 280000,
      items: [],
      history: [],
      notes: [],
      cancellationRequests: [],
    };

    const request = renderCreatePage((url) => {
      if (url === '/admin/orders/instagram') {
        return Promise.resolve({
          id: 'order-ig-1',
          code: 'IGORDER12345',
          status: 'PENDING',
          source: 'INSTAGRAM',
          method: 'COD',
          subtotalVnd: 250000,
          shippingFeeVnd: 30000,
          totalVnd: 280000,
          lookupToken: 'tok-secret-123',
        });
      }
      if (url === '/admin/orders/order-ig-1') return Promise.resolve(createdDetail);
      return Promise.resolve({});
    });

    await user.click(await screen.findByRole('button', { name: 'Thêm IG-M-DEN' }));
    await fillValidCustomerForm(user);
    await user.type(screen.getByLabelText(/Ghi chú nội bộ/), '@khach_ig');
    await user.click(screen.getByRole('button', { name: 'Tạo đơn Instagram' }));

    expect(await screen.findByRole('heading', { name: 'IGORDER12345', level: 1 })).toBeVisible();
    expect(screen.getByText('Đã tạo đơn Instagram IGORDER12345.')).toBeVisible();

    const postCall = request.mock.calls.find(([url]) => url === '/admin/orders/instagram');
    expect(postCall?.[1]?.method).toBe('POST');
    expect(postCall?.[1]?.idempotencyKey).toMatch(/^[0-9a-f-]{36}$/i);
    expect(postCall?.[1]?.body).toEqual({
      method: 'COD',
      items: [{ variantId: 'var-1', quantity: 1 }],
      contact: { name: 'Trần Instagram', phone: '0909111222' },
      address: { province: 'TP. Hồ Chí Minh', ward: 'Phường Bến Nghé', addressLine: '123 Lê Lợi' },
      internalNote: '@khach_ig',
    });

    await user.click(screen.getByRole('button', { name: 'Sao chép link gửi khách' }));
    expect(writeText).toHaveBeenCalledWith(`${window.location.origin}/orders/IGORDER12345#t=tok-secret-123`);
  });

  it('locks form on network error and retries with the exact same Idempotency-Key', async () => {
    const user = userEvent.setup();
    let attempt = 0;
    const request = renderCreatePage((url) => {
      if (url === '/admin/orders/instagram') {
        attempt += 1;
        if (attempt === 1) return Promise.reject(new client.ApiError('NETWORK_ERROR', 'Mất kết nối', 0));
        return Promise.resolve({
          id: 'order-ig-2',
          code: 'IGRETRY12345',
          status: 'PENDING',
          source: 'INSTAGRAM',
          method: 'COD',
          subtotalVnd: 250000,
          shippingFeeVnd: 30000,
          totalVnd: 280000,
        });
      }
      if (url === '/admin/orders/order-ig-2') {
        return Promise.resolve({
          id: 'order-ig-2',
          code: 'IGRETRY12345',
          status: 'PENDING',
          source: 'INSTAGRAM',
          method: 'COD',
          currency: 'VND',
          version: 0,
          createdAt: '2026-12-01T03:00:00.000Z',
          bankDeadlineAt: null,
          trackingNumber: null,
          deliveredAt: null,
          cancelledAt: null,
          cancelReason: null,
          recipient: { name: 'Trần Instagram', phone: '0909111222', email: null },
          address: { province: 'TP. Hồ Chí Minh', district: '', ward: 'Phường Bến Nghé', addressLine: '123 Lê Lợi' },
          customerNote: null,
          subtotalVnd: 250000,
          shippingFeeVnd: 30000,
          totalVnd: 280000,
          items: [],
          history: [],
          notes: [],
          cancellationRequests: [],
        });
      }
      return Promise.resolve({});
    });

    await user.click(await screen.findByRole('button', { name: 'Thêm IG-M-DEN' }));
    await fillValidCustomerForm(user);
    await user.click(screen.getByRole('button', { name: 'Tạo đơn Instagram' }));

    expect(await screen.findByRole('alert')).toHaveTextContent('Mất kết nối');
    expect(screen.getByLabelText(/Họ tên người nhận/)).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Gửi lại' })).toBeVisible();
    expect(screen.getByRole('button', { name: 'Tạo đơn mới' })).toBeVisible();

    await user.click(screen.getByRole('button', { name: 'Gửi lại' }));
    expect(await screen.findByRole('heading', { name: 'IGRETRY12345', level: 1 })).toBeVisible();

    const postCalls = request.mock.calls.filter(([url]) => url === '/admin/orders/instagram');
    expect(postCalls).toHaveLength(2);
    expect(postCalls[0]?.[1]?.idempotencyKey).toBe(postCalls[1]?.[1]?.idempotencyKey);
    expect(postCalls[0]?.[1]?.body).toEqual(postCalls[1]?.[1]?.body);
  });

  it('keeps form editable on 409 conflict and rotates Idempotency-Key after editing', async () => {
    const user = userEvent.setup();
    let attempt = 0;
    const request = renderCreatePage((url) => {
      if (url === '/admin/orders/instagram') {
        attempt += 1;
        if (attempt === 1) return Promise.reject(new client.ApiError('OUT_OF_STOCK', 'Kho không đủ hàng.', 409));
        return Promise.resolve({
          id: 'order-ig-3',
          code: 'IGCONFLICT99',
          status: 'PENDING',
          source: 'INSTAGRAM',
          method: 'COD',
          subtotalVnd: 250000,
          shippingFeeVnd: 30000,
          totalVnd: 280000,
        });
      }
      if (url === '/admin/orders/order-ig-3') {
        return Promise.resolve({
          id: 'order-ig-3',
          code: 'IGCONFLICT99',
          status: 'PENDING',
          source: 'INSTAGRAM',
          method: 'COD',
          currency: 'VND',
          version: 0,
          createdAt: '2026-12-01T03:00:00.000Z',
          bankDeadlineAt: null,
          trackingNumber: null,
          deliveredAt: null,
          cancelledAt: null,
          cancelReason: null,
          recipient: { name: 'Trần Instagram', phone: '0909111222', email: null },
          address: { province: 'TP. Hồ Chí Minh', district: '', ward: 'Phường Bến Nghé', addressLine: '123 Lê Lợi' },
          customerNote: null,
          subtotalVnd: 250000,
          shippingFeeVnd: 30000,
          totalVnd: 280000,
          items: [],
          history: [],
          notes: [],
          cancellationRequests: [],
        });
      }
      return Promise.resolve({});
    });

    await user.click(await screen.findByRole('button', { name: 'Thêm IG-M-DEN' }));
    await fillValidCustomerForm(user);
    await user.click(screen.getByRole('button', { name: 'Tạo đơn Instagram' }));

    expect(await screen.findByRole('alert')).toHaveTextContent('Kho không đủ hàng.');
    expect(screen.getByLabelText(/Họ tên người nhận/)).toBeEnabled();

    await user.type(screen.getByLabelText(/Ghi chú nội bộ/), 'đã chỉnh lại');
    await user.click(screen.getByRole('button', { name: 'Tạo đơn Instagram' }));
    expect(await screen.findByRole('heading', { name: 'IGCONFLICT99', level: 1 })).toBeVisible();

    const postCalls = request.mock.calls.filter(([url]) => url === '/admin/orders/instagram');
    expect(postCalls).toHaveLength(2);
    expect(postCalls[0]?.[1]?.idempotencyKey).not.toBe(postCalls[1]?.[1]?.idempotencyKey);
  });
});
