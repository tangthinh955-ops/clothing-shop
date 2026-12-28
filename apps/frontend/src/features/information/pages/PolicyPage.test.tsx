import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { App } from '../../../app/App';
import * as client from '../../../shared/api/client';
import { authApi } from '../../auth/api/auth.api';

afterEach(() => vi.restoreAllMocks());

function renderPolicy(path: string) {
  vi.spyOn(authApi, 'me').mockResolvedValue(null);
  render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
    <MemoryRouter initialEntries={[path]}><App /></MemoryRouter>
  </QueryClientProvider>);
}

describe('real shop policies', () => {
  it.each([
    { path: '/shipping', title: 'Giao hàng', facts: [/30\.000đ/, /TP\. Hồ Chí Minh.*1–2 ngày/, /kiểm hàng/] },
    { path: '/returns-policy', title: 'Đổi & trả', facts: [/7 ngày/, /còn tag/, /khách trả phí vận chuyển hai chiều/, /shop chịu phí/] },
    { path: '/payment', title: 'Thanh toán', facts: [/COD/, /kiểm hàng/, /thẻ/] },
    { path: '/size-guide', title: 'Hướng dẫn chọn size', facts: [/Instagram/, /chiều cao/, /cân nặng/] },
    { path: '/privacy', title: 'Chính sách bảo mật', facts: [/số điện thoại/, /đơn vị vận chuyển/, /không bán/, /xem hoặc xóa/] },
  ])('$path states the agreed policy', async ({ path, title, facts }) => {
    renderPolicy(path);
    expect(await screen.findByRole('heading', { name: title, level: 1 })).toBeVisible();
    const main = screen.getByRole('main');
    for (const fact of facts) expect(main.textContent).toMatch(fact);
    expect(main.textContent).not.toMatch(/demo|giả định|chưa được shop duyệt/i);
  });

  it('describes only the payment method the shop offers today', async () => {
    renderPolicy('/payment');
    await screen.findByRole('heading', { name: 'Thanh toán', level: 1 });
    expect(screen.getByRole('main').textContent).not.toMatch(/VietQR|chuyển khoản|2 giờ/);
  });

  it('does not send shoppers looking for a size chart that does not exist yet', async () => {
    renderPolicy('/size-guide');
    await screen.findByRole('heading', { name: 'Hướng dẫn chọn size', level: 1 });
    expect(screen.getByRole('main').textContent).not.toMatch(/bảng size/i);
  });

  it('lists the seller on the contact page and only shows contact channels that exist', async () => {
    renderPolicy('/contact');
    expect(await screen.findByRole('heading', { name: 'Liên hệ', level: 1 })).toBeVisible();
    const main = screen.getByRole('main');
    expect(main.textContent).toMatch(/ADECY/);
    expect(main.textContent).toMatch(/Cá nhân kinh doanh/);
    expect(main.textContent).toMatch(/TP\. Hồ Chí Minh/);
    expect(screen.getAllByRole('link', { name: 'Instagram @adecy.co' }).length).toBeGreaterThan(0);
    expect(main.textContent).not.toMatch(/sẽ được bổ sung|đang cập nhật/i);
  });

  it('displays live shippingFeeVnd from /shop-settings/public on /shipping instead of stale 30.000đ', async () => {
    vi.spyOn(client, 'request').mockImplementation(async (path: string) => {
      if (path === '/shop-settings/public') {
        return { shippingFeeVnd: 45000, bankDeadlineMinutes: 120 };
      }
      throw new Error(`Unexpected request: ${path}`);
    });
    renderPolicy('/shipping');

    expect(await screen.findByText(/45\.000\s*₫/)).toBeVisible();
    expect(screen.getByRole('main').textContent).not.toMatch(/30\.000đ/);
  });
});
