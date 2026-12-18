import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import * as client from '../../shared/api/client';
import { AdminPage } from './AdminPage';
import type { AdminDashboardData } from './dashboard/api/dashboard.api';

afterEach(() => vi.restoreAllMocks());

const sampleDashboard: AdminDashboardData = {
  range: '7d',
  generatedAt: '2026-12-15T10:00:00.000Z',
  summary: {
    deliveredRevenueVnd: 1450000,
    deliveredOrdersCount: 3,
    inProgressValueVnd: 890000,
    inProgressOrdersCount: 2,
    cancelledOrdersCount: 1,
    totalOrdersCount: 6,
  },
  attention: {
    pendingOrdersCount: 1,
    packingOrdersCount: 1,
    pendingCancellationRequestsCount: 1,
    lowStockVariantsCount: 2,
    outOfStockVariantsCount: 1,
  },
  catalog: {
    publishedProductsCount: 12,
    draftProductsCount: 2,
    activeCategoriesCount: 4,
  },
  revenueSeries: [
    { date: '2026-12-09', deliveredRevenueVnd: 0, orderValueVnd: 0, ordersCount: 0 },
    { date: '2026-12-10', deliveredRevenueVnd: 450000, orderValueVnd: 450000, ordersCount: 1 },
    { date: '2026-12-11', deliveredRevenueVnd: 0, orderValueVnd: 320000, ordersCount: 1 },
    { date: '2026-12-12', deliveredRevenueVnd: 500000, orderValueVnd: 500000, ordersCount: 1 },
    { date: '2026-12-13', deliveredRevenueVnd: 0, orderValueVnd: 0, ordersCount: 0 },
    { date: '2026-12-14', deliveredRevenueVnd: 500000, orderValueVnd: 500000, ordersCount: 1 },
    { date: '2026-12-15', deliveredRevenueVnd: 0, orderValueVnd: 570000, ordersCount: 2 },
  ],
  recentOrders: [
    {
      id: 'order-1',
      code: 'ADECY-001',
      status: 'PACKING',
      recipientName: 'Nguyễn Minh',
      totalVnd: 570000,
      itemCount: 2,
      hasPendingCancellationRequest: true,
      createdAt: '2026-12-15T08:00:00.000Z',
    },
  ],
  lowStockItems: [
    {
      variantId: 'variant-low-1',
      productId: 'product-1',
      productName: 'Áo thun cổ tròn',
      sku: 'ADECY-TEE-M',
      size: 'M',
      color: 'đen',
      onHand: 1,
      reserved: 1,
      available: 0,
    },
  ],
};

function renderDashboard() {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(<QueryClientProvider client={queryClient}>
    <MemoryRouter><AdminPage /></MemoryRouter>
  </QueryClientProvider>);
}

describe('AdminPage dashboard (AD.2)', () => {
  it('renders KPI cards, urgent cancellation notice, revenue chart, recent orders and low-stock items', async () => {
    vi.spyOn(client, 'request').mockResolvedValue(sampleDashboard);
    renderDashboard();

    expect(await screen.findByRole('heading', { name: 'Tổng quan', level: 1 })).toBeVisible();
    expect(await screen.findByText(/1\.450\.000/)).toBeVisible();
    expect(screen.getByText(/890\.000/)).toBeVisible();
    expect(screen.getByText(/Có 1 yêu cầu hủy đơn đang chờ phản hồi/)).toBeVisible();

    const ordersSection = screen.getByRole('region', { name: 'Đơn hàng cần chú ý' });
    expect(within(ordersSection).getByRole('link', { name: 'ADECY-001' })).toHaveAttribute('href', '/admin/orders/order-1');
    expect(within(ordersSection).getByText('Khách xin hủy')).toBeVisible();

    const stockSection = screen.getByRole('region', { name: 'Sản phẩm sắp hết hàng' });
    expect(within(stockSection).getByText('Áo thun cổ tròn')).toBeVisible();
    expect(within(stockSection).getByRole('link', { name: 'Nhập kho' })).toHaveAttribute('href', '/admin/inventory?variantId=variant-low-1');
  });

  it('switches the time range between 7 days, 30 days and all time', async () => {
    const user = userEvent.setup();
    const request = vi.spyOn(client, 'request')
      .mockResolvedValueOnce(sampleDashboard)
      .mockResolvedValueOnce({ ...sampleDashboard, range: '30d', summary: { ...sampleDashboard.summary, deliveredRevenueVnd: 5200000 } });
    renderDashboard();

    await screen.findByText(/1\.450\.000/);
    await user.click(screen.getByRole('button', { name: '30 ngày' }));
    expect(await screen.findByText(/5\.200\.000/)).toBeVisible();
    expect(request).toHaveBeenCalledWith('/admin/dashboard?range=30d');
  });

  it('shows a clear error message and allows retry when loading fails', async () => {
    const user = userEvent.setup();
    vi.spyOn(client, 'request')
      .mockRejectedValueOnce(new client.ApiError('NETWORK_ERROR', 'Không thể kết nối máy chủ.', 0))
      .mockResolvedValueOnce(sampleDashboard);
    renderDashboard();

    expect(await screen.findByText('Không thể kết nối máy chủ.')).toBeVisible();
    await user.click(screen.getByRole('button', { name: 'Tải lại tổng quan' }));
    expect(await screen.findByText(/1\.450\.000/)).toBeVisible();
  });

  it('shows calm empty states when there are no orders or low-stock items', async () => {
    vi.spyOn(client, 'request').mockResolvedValue({
      ...sampleDashboard,
      summary: { deliveredRevenueVnd: 0, deliveredOrdersCount: 0, inProgressValueVnd: 0, inProgressOrdersCount: 0, cancelledOrdersCount: 0, totalOrdersCount: 0 },
      attention: { pendingOrdersCount: 0, packingOrdersCount: 0, pendingCancellationRequestsCount: 0, lowStockVariantsCount: 0, outOfStockVariantsCount: 0 },
      recentOrders: [],
      lowStockItems: [],
    });
    renderDashboard();

    expect(await screen.findByText('Chưa có đơn hàng nào.')).toBeVisible();
    expect(screen.getByText(/Tồn kho ổn định/)).toBeVisible();
  });
});
