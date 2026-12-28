import { request } from '../../../../shared/api/client';
import type { OrderStatus } from '../../../orders/api/orders.api';

export type DashboardRange = '7d' | '30d' | 'all';

export interface DashboardRevenueDay {
  date: string;
  deliveredRevenueVnd: number;
  orderValueVnd: number;
  ordersCount: number;
}

export interface DashboardRecentOrder {
  id: string;
  code: string;
  status: OrderStatus;
  recipientName: string;
  totalVnd: number;
  itemCount: number;
  hasPendingCancellationRequest: boolean;
  createdAt: string;
}

export interface DashboardLowStockItem {
  variantId: string;
  productId: string;
  productName: string;
  sku: string;
  size: string;
  color: string;
  onHand: number;
  reserved: number;
  available: number;
}

export interface AdminDashboardData {
  range: DashboardRange;
  generatedAt: string;
  summary: {
    deliveredRevenueVnd: number;
    deliveredGoodsRevenueVnd?: number;
    deliveredShippingFeeVnd?: number;
    deliveredOrdersCount: number;
    inProgressValueVnd: number;
    inProgressOrdersCount: number;
    cancelledOrdersCount: number;
    totalOrdersCount: number;
  };
  attention: {
    pendingOrdersCount: number;
    packingOrdersCount: number;
    pendingCancellationRequestsCount: number;
    lowStockVariantsCount: number;
    outOfStockVariantsCount: number;
    failedEmailDeliveriesCount?: number;
    openRefundObligationsCount?: number;
  };
  catalog: {
    publishedProductsCount: number;
    draftProductsCount: number;
    activeCategoriesCount: number;
  };
  revenueSeries: DashboardRevenueDay[];
  recentOrders: DashboardRecentOrder[];
  lowStockItems: DashboardLowStockItem[];
}

export const dashboardKey = ['admin-dashboard'] as const;

export const dashboardApi = {
  overview: (range: DashboardRange) => request<AdminDashboardData>(`/admin/dashboard?range=${range}`),
};
